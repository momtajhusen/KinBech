const mongoose = require('mongoose');
const InterestAlert = require('../models/InterestAlert');
const Listing = require('../models/Listing');
const Notification = require('../models/Notification');
const PlatformSettings = require('../models/PlatformSettings');
const User = require('../models/User');
const UserInterest = require('../models/UserInterest');
const { haversineDistanceKm } = require('./listing');
const { sendUserPush } = require('./callPush');
const { scheduleJob } = require('./jobLock');
const { interestScore, listingTerms, loadInterestProfile, safeKey } = require('./userInterest');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const NEPAL_OFFSET_MS = (5 * 60 + 45) * MINUTE;
const VIDEO_RE = /\.(mp4|mov|m4v|webm|3gp)(\?|$)/i;
const MAX_CANDIDATES = 5000;
const PROFILE_FRESH_DAYS = 45;

/** Admin can change these on Admin → Push Notifications → Interest alerts. */
const DEFAULTS = {
  enabled: true,
  maxPerHour: 5,
  maxPerDay: 12,
  minScore: 0.45,
  defaultRadiusKm: 15,
  maxRadiusKm: 50,
  batchWindowMin: 5,
  expireHours: 12,
  quietStartHour: 22,
  quietEndHour: 7,
};

const LIMITS = {
  maxPerHour: [1, 30],
  maxPerDay: [1, 100],
  minScore: [0.1, 1.2],
  defaultRadiusKm: [1, 200],
  maxRadiusKm: [1, 500],
  batchWindowMin: [0, 120],
  expireHours: [1, 72],
  quietStartHour: [0, 23],
  quietEndHour: [0, 23],
};

const PUBLIC_API = String(
  process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL || 'https://kinbechapi.codersalpha.com'
).replace(/\/+$/, '');

function presentSettings(raw) {
  const out = { ...DEFAULTS };
  Object.entries(raw || {}).forEach(([key, value]) => {
    if (key === 'enabled') out.enabled = value !== false;
    else if (LIMITS[key] && Number.isFinite(Number(value))) out[key] = Number(value);
  });
  return out;
}

async function getInterestAlertSettings() {
  const doc = await PlatformSettings.findOne({ key: 'platform' }).select('interestAlerts').lean();
  return presentSettings(doc?.interestAlerts);
}

async function saveInterestAlertSettings(input = {}) {
  const current = await getInterestAlertSettings();
  const next = { ...current };
  if (input.enabled !== undefined) next.enabled = Boolean(input.enabled);
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    if (input[key] === undefined) continue;
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max) {
      const error = new Error(`${key} must be between ${min} and ${max}`);
      error.status = 400;
      throw error;
    }
    next[key] = key === 'minScore' ? Math.round(value * 100) / 100 : Math.round(value);
  }
  if (next.maxPerDay < next.maxPerHour) next.maxPerDay = next.maxPerHour;
  await PlatformSettings.updateOne({ key: 'platform' }, { $set: { interestAlerts: next } }, { upsert: true });
  return next;
}

function mediaUrl(path) {
  const value = String(path || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `${PUBLIC_API}${value.startsWith('/') ? '' : '/'}${value}`;
}

function firstPhoto(listing) {
  return mediaUrl((listing?.photos || []).find((p) => p && !VIDEO_RE.test(p)) || '');
}

function rs(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? `Rs ${n.toLocaleString('en-IN')}` : '';
}

function cityOf(text) {
  return String(text || '').split(',').map((part) => part.trim().toLowerCase()).filter(Boolean);
}

function pointOf(interest, user) {
  const lat = interest?.location?.lat ?? user?.coordinates?.latitude;
  const lng = interest?.location?.lng ?? user?.coordinates?.longitude;
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) ? { lat, lng } : null;
}

function nepalHour(now = new Date()) {
  return new Date(now.getTime() + NEPAL_OFFSET_MS).getUTCHours();
}

function isQuietHour(settings, now = new Date()) {
  const { quietStartHour: start, quietEndHour: end } = settings;
  if (start === end) return false;
  const hour = nepalHour(now);
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

/** Usual price for this category is known and the listing is far outside it (over 4x either way). */
function outsidePriceRange(listing, profile) {
  const usual = profile?.prices?.[safeKey(listing.category)];
  const price = Number(listing.price);
  if (!(usual > 0) || !(price > 0)) return false;
  return price > usual * 4 || price < usual / 4;
}

/**
 * Finds users whose interest profile fits a newly active listing and queues one alert each.
 * Pushes go out later from the sweep, so they can be rate-limited and grouped.
 */
async function matchNewListing(listingId) {
  const settings = await getInterestAlertSettings();
  if (!settings.enabled) return { queued: 0, reason: 'disabled' };

  const listing = await Listing.findById(listingId)
    .select('title price category photos location coordinates seller status searchWords createdAt')
    .lean();
  if (!listing || listing.status !== 'active') return { queued: 0, reason: 'not_active' };

  const { docs, reason } = await findInterestedUsers(listing, settings);
  if (!docs.length) return { queued: 0, reason };
  let queued = docs.length;
  try {
    await InterestAlert.insertMany(docs, { ordered: false });
  } catch (error) {
    // Duplicate (user, listing) pairs are the dedupe working; keep the rest.
    queued = error.insertedDocs?.length ?? error.result?.insertedCount ?? 0;
    if (error.code !== 11000 && !error.writeErrors) throw error;
  }
  return { queued, matched: docs.length };
}

/**
 * Users whose interest profile (categories, keywords, location, radius) fits the listing.
 * `exclude` drops extra user ids (e.g. people already in a group buy).
 */
async function findInterestedUsers(listing, settings, { exclude = [] } = {}) {
  const categoryKey = safeKey(listing.category);
  const terms = listingTerms(listing).slice(0, 10);
  const or = [];
  if (categoryKey) or.push({ [`categories.${categoryKey}`]: { $gte: 1 } });
  terms.forEach((word) => or.push({ [`terms.${word}`]: { $gte: 1 } }));
  if (!or.length) return { docs: [], reason: 'no_keys' };

  const sellerId = String(listing.seller || '');
  const skip = new Set(exclude.map(String));
  const since = new Date(Date.now() - PROFILE_FRESH_DAYS * 24 * HOUR);
  const interests = await UserInterest.find({ $or: or, user: { $ne: listing.seller }, updatedAt: { $gte: since } })
    .select('user location radiusKm')
    .limit(MAX_CANDIDATES)
    .lean();
  if (!interests.length) return { docs: [], reason: 'no_candidates' };

  const users = await User.find({
    _id: { $in: interests.map((i) => i.user) },
    role: 'user',
    status: { $ne: 'suspended' },
    fcmToken: { $nin: [null, ''] },
    'preferences.notifications': { $ne: false },
  }).select('_id location coordinates').lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));

  const listingPoint = Number.isFinite(listing.coordinates?.lat) && Number.isFinite(listing.coordinates?.lng)
    && !(listing.coordinates.lat === 0 && listing.coordinates.lng === 0)
    ? listing.coordinates
    : null;
  const listingCities = cityOf(listing.location);

  const docs = [];
  for (const interest of interests) {
    const user = userById.get(String(interest.user));
    if (!user || String(user._id) === sellerId || skip.has(String(user._id))) continue;

    const profile = await loadInterestProfile(user._id);
    if (!profile) continue;
    const score = interestScore(listing, profile);
    if (score < settings.minScore || outsidePriceRange(listing, profile)) continue;

    const radius = Math.min(settings.maxRadiusKm, interest.radiusKm || settings.defaultRadiusKm);
    const userPoint = pointOf(interest, user);
    let distanceKm = null;
    if (listingPoint && userPoint) {
      distanceKm = haversineDistanceKm(userPoint.lat, userPoint.lng, listingPoint.lat, listingPoint.lng);
      if (!(distanceKm <= radius)) continue;
    } else {
      // No coordinates on one side: only a shared place name counts as "near".
      const userCities = cityOf(user.location);
      if (!userCities.length || !listingCities.some((c) => userCities.includes(c))) continue;
    }

    docs.push({
      user: user._id,
      listing: listing._id,
      category: listing.category || '',
      score: Math.round(score * 100) / 100,
      distanceKm: distanceKm == null ? null : Math.round(distanceKm * 10) / 10,
    });
  }

  return { docs, reason: docs.length ? '' : 'no_match' };
}

function queueListingAlerts(listingOrId) {
  const id = listingOrId?._id || listingOrId;
  if (!id) return;
  setImmediate(() => {
    matchNewListing(id).catch((error) => console.warn('[interest-alerts] match failed:', error.message || error));
  });
}

function languageOf(user) {
  const lang = user?.preferences?.language;
  if (lang === 'Nepali') return 'ne';
  if (lang === 'Hindi') return 'hi';
  return 'en';
}

/** Word every listing in the group shares and the user searched for, e.g. "shirt". */
function sharedTerm(listings, profile) {
  const sets = listings.map((l) => new Set(listingTerms(l)));
  const common = [...sets[0]].filter((word) => sets.every((set) => set.has(word)) && word.length >= 3);
  common.sort((a, b) => (profile?.terms?.[b] || 0) - (profile?.terms?.[a] || 0));
  return common[0] || '';
}

function alertText(lang, listings, label, top) {
  const n = listings.length;
  const price = rs(top.price);
  const place = String(top.location || '').split(',')[0].trim();
  if (n === 1) {
    const body = [price, place].filter(Boolean).join(' · ');
    if (lang === 'ne') return { title: `तपाईंको नजिक नयाँ: ${top.title}`, body: body || 'KinBech मा हेर्नुहोस्' };
    if (lang === 'hi') return { title: `आपके पास नया: ${top.title}`, body: body || 'KinBech पर देखें' };
    return { title: `New near you: ${top.title}`, body: body || 'Take a look on KinBech' };
  }
  const titles = listings.slice(0, 2).map((l) => l.title).join(', ');
  if (lang === 'ne') return { title: `तपाईंको नजिक ${n} नयाँ ${label}`, body: `${titles}${n > 2 ? ' र अरू' : ''}` };
  if (lang === 'hi') return { title: `आपके पास ${n} नए ${label}`, body: `${titles}${n > 2 ? ' और भी' : ''}` };
  return { title: `${n} new ${label} near you`, body: `${titles}${n > 2 ? ' and more' : ''}` };
}

async function finish(ids, fields) {
  if (ids.length) await InterestAlert.updateMany({ _id: { $in: ids } }, { $set: fields });
}

async function sendForUser(userId, settings, now) {
  const queued = await InterestAlert.find({ user: userId, status: 'queued' }).sort({ score: -1 }).lean();
  if (!queued.length) return 0;

  const expiredBefore = now.getTime() - settings.expireHours * HOUR;
  const stale = queued.filter((a) => new Date(a.createdAt).getTime() < expiredBefore);
  await finish(stale.map((a) => a._id), { status: 'expired', reason: 'rate_limited_or_quiet' });
  const fresh = queued.filter((a) => new Date(a.createdAt).getTime() >= expiredBefore);
  if (!fresh.length || isQuietHour(settings, now)) return 0;

  const [lastHour, lastDay] = await Promise.all([
    InterestAlert.countDocuments({ user: userId, lead: true, pushedAt: { $gte: new Date(now - HOUR) } }),
    InterestAlert.countDocuments({ user: userId, lead: true, pushedAt: { $gte: new Date(now - 24 * HOUR) } }),
  ]);
  let budget = Math.min(settings.maxPerHour - lastHour, settings.maxPerDay - lastDay);
  if (budget <= 0) return 0;

  const listings = await Listing.find({ _id: { $in: fresh.map((a) => a.listing) } })
    .select('title price category photos location status searchWords')
    .lean();
  const byId = new Map(listings.map((l) => [String(l._id), l]));
  const gone = fresh.filter((a) => byId.get(String(a.listing))?.status !== 'active');
  await finish(gone.map((a) => a._id), { status: 'skipped', reason: 'listing_not_active' });
  const live = fresh.filter((a) => byId.get(String(a.listing))?.status === 'active');
  if (!live.length) return 0;

  const groups = new Map();
  live.forEach((alert) => {
    const key = safeKey(alert.category) || 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(alert);
  });
  const ordered = [...groups.values()].sort((a, b) => b[0].score - a[0].score);

  const user = await User.findById(userId).select('preferences').lean();
  const profile = await loadInterestProfile(userId);
  const lang = languageOf(user);
  let sent = 0;

  for (const group of ordered) {
    if (budget <= 0) break;
    const groupListings = group.map((a) => byId.get(String(a.listing)));
    const top = groupListings.find((l) => firstPhoto(l)) || groupListings[0];
    const label = groupListings.length > 1
      ? sharedTerm(groupListings, profile) || top.category || 'items'
      : '';
    const { title, body } = alertText(lang, groupListings, label, top);
    const image = firstPhoto(top);

    const note = await Notification.create({
      user: userId,
      type: 'listing',
      title,
      body,
      message: body,
      icon: 'sparkles-outline',
      route: 'ItemDetail',
      params: { listingId: String(top._id) },
    });
    const ok = await sendUserPush({
      userId,
      title,
      body,
      image,
      tag: `interest-${safeKey(top.category) || 'other'}`,
      data: {
        type: 'interest_alert',
        route: 'ItemDetail',
        listingId: String(top._id),
        notificationId: String(note._id),
        ...(image ? { bigPicture: image } : {}),
      },
    }).catch(() => false);

    const ids = group.map((a) => a._id);
    if (!ok) {
      await finish(ids, { status: 'skipped', reason: 'push_failed' });
      continue;
    }
    const leadAlert = group.find((a) => String(a.listing) === String(top._id)) || group[0];
    await finish(ids, { status: 'sent', pushedAt: now, groupSize: group.length });
    await InterestAlert.updateOne({ _id: leadAlert._id }, { $set: { lead: true } });
    budget -= 1;
    sent += 1;
  }
  return sent;
}

/** Sends queued alerts that have waited the batch window, per user, within the hourly/daily caps. */
async function interestAlertSweep() {
  const settings = await getInterestAlertSettings();
  if (!settings.enabled) return { users: 0, sent: 0 };
  const now = new Date();
  const ready = new Date(now.getTime() - settings.batchWindowMin * MINUTE);
  const userIds = await InterestAlert.distinct('user', { status: 'queued', createdAt: { $lte: ready } });
  let sent = 0;
  for (const userId of userIds) {
    try {
      sent += await sendForUser(userId, settings, now);
    } catch (error) {
      console.warn(`[interest-alerts] send for ${userId} failed:`, error.message);
    }
  }
  return { users: userIds.length, sent };
}

async function interestAlertStats() {
  const now = Date.now();
  const day = new Date(now - 24 * HOUR);
  const week = new Date(now - 7 * 24 * HOUR);
  const countBy = async (since) => {
    const rows = await InterestAlert.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { status: '$status', reason: '$reason' }, n: { $sum: 1 } } },
    ]);
    const out = { matched: 0, queued: 0, sent: 0, skipped: 0, expired: 0, reasons: {} };
    rows.forEach(({ _id, n }) => {
      out.matched += n;
      out[_id.status] = (out[_id.status] || 0) + n;
      if (_id.reason) out.reasons[_id.reason] = (out.reasons[_id.reason] || 0) + n;
    });
    return out;
  };
  const pushesSince = (since) => InterestAlert.countDocuments({ lead: true, pushedAt: { $gte: since } });

  const [last24h, last7d, pushes24h, pushes7d, profiles, withLocation, topCategories, recent, settings] = await Promise.all([
    countBy(day),
    countBy(week),
    pushesSince(day),
    pushesSince(week),
    UserInterest.countDocuments({ updatedAt: { $gte: new Date(now - PROFILE_FRESH_DAYS * 24 * HOUR) } }),
    UserInterest.countDocuments({ 'location.lat': { $ne: null } }),
    InterestAlert.aggregate([
      { $match: { createdAt: { $gte: week }, status: 'sent' } },
      { $group: { _id: '$category', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 8 },
    ]),
    InterestAlert.find({ lead: true })
      .sort({ pushedAt: -1 })
      .limit(15)
      .populate('user', 'name phone')
      .populate('listing', 'title price photos')
      .lean(),
    getInterestAlertSettings(),
  ]);

  return {
    settings,
    profiles,
    withLocation,
    last24h: { ...last24h, pushes: pushes24h },
    last7d: { ...last7d, pushes: pushes7d },
    topCategories: topCategories.map((row) => ({ category: row._id || 'Other', alerts: row.n })),
    recent: recent.map((row) => ({
      id: String(row._id),
      user: row.user ? { name: row.user.name || '', phone: row.user.phone || '' } : null,
      listing: row.listing
        ? { id: String(row.listing._id), title: row.listing.title, price: row.listing.price, image: firstPhoto(row.listing) }
        : null,
      category: row.category,
      groupSize: row.groupSize || 1,
      score: row.score,
      distanceKm: row.distanceKm,
      pushedAt: row.pushedAt,
    })),
  };
}

function startInterestAlertJob() {
  scheduleJob('interest-alerts', 2 * MINUTE, interestAlertSweep, { delayMs: 90 * 1000 });
}

module.exports = {
  DEFAULTS,
  getInterestAlertSettings,
  saveInterestAlertSettings,
  matchNewListing,
  findInterestedUsers,
  isQuietHour,
  queueListingAlerts,
  interestAlertSweep,
  interestAlertStats,
  startInterestAlertJob,
  firstPhoto,
  languageOf,
  rs,
  isValidId: mongoose.isValidObjectId,
};
