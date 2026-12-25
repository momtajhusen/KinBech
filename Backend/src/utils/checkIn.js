const crypto = require('crypto');
const mongoose = require('mongoose');
const CheckIn = require('../models/CheckIn');
const Shop = require('../models/Shop');
const User = require('../models/User');
const PlatformSettings = require('../models/PlatformSettings');
const { haversineDistanceKm } = require('./listing');
const { getStorefrontBaseUrl } = require('./storefront');

const DAY = 24 * 60 * 60 * 1000;
const WINDOW_MS = 7 * DAY;
/** Nepal is UTC+5:45; "today", "this week" (from Sunday) and "this month" follow local time. */
const NPT_OFFSET_MS = (5 * 60 + 45) * 60 * 1000;
/** A repeat rejection for the same buyer, shop and reason inside this window is not logged again. */
const REJECT_LOG_COOLDOWN_MS = 10 * 60 * 1000;

const CHECKIN_DEFAULTS = {
  enabled: true,
  rewardType: 'wallet',
  creditAmount: 25,
  boostCredits: 1,
  maxPerWeek: 1,
  radiusMeters: 200,
  dailyCapPerBuyer: 5,
};
const CHECKIN_LIMITS = {
  creditAmount: [1, 500],
  boostCredits: [1, 5],
  maxPerWeek: [1, 7],
  radiusMeters: [50, 2000],
  dailyCapPerBuyer: [0, 50],
};
const REWARD_TYPES = ['wallet', 'boost'];

function fail(status, message, code, extra = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.extra = extra;
  return error;
}

function presentCheckInSettings(raw = {}) {
  const out = { ...CHECKIN_DEFAULTS };
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
  if (REWARD_TYPES.includes(raw.rewardType)) out.rewardType = raw.rewardType;
  for (const [key, [min, max]] of Object.entries(CHECKIN_LIMITS)) {
    const value = Number(raw[key]);
    if (Number.isInteger(value) && value >= min && value <= max) out[key] = value;
  }
  return out;
}

async function getCheckInSettings() {
  const doc = await PlatformSettings.findOne({ key: 'platform' }).select('checkIn').lean();
  return presentCheckInSettings(doc?.checkIn || {});
}

/** Saves only the fields sent; anything out of range is a 400 instead of being silently clamped. */
async function saveCheckInSettings(input = {}) {
  const current = await getCheckInSettings();
  const next = { ...current };
  if (input.enabled !== undefined) next.enabled = Boolean(input.enabled);
  if (input.rewardType !== undefined) {
    if (!REWARD_TYPES.includes(input.rewardType)) throw fail(400, 'Reward must be wallet or boost');
    next.rewardType = input.rewardType;
  }
  for (const [key, [min, max]] of Object.entries(CHECKIN_LIMITS)) {
    if (input[key] === undefined) continue;
    const value = Number(input[key]);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw fail(400, `${key} must be a whole number from ${min} to ${max}`);
    }
    next[key] = value;
  }
  await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: { key: 'platform', checkIn: next } },
    { upsert: true, setDefaultsOnInsert: true }
  );
  return next;
}

function qrSecret() {
  return process.env.CHECKIN_SECRET || process.env.JWT_SECRET || 'kinbech-checkin';
}

/** Short signature so a shop's check-in QR cannot be made from its public id alone. */
function qrKey(shopId) {
  return crypto.createHmac('sha256', qrSecret()).update(`checkin:${String(shopId)}`).digest('base64url').slice(0, 12);
}

function checkInUrl(shopId) {
  return `${getStorefrontBaseUrl()}/checkin/${String(shopId)}?k=${qrKey(shopId)}`;
}

/** Accepts the scanned text (full URL or kinbech://checkin/…) or explicit { shopId, key }. */
function parseCode(input = {}) {
  let shopId = input.shopId ? String(input.shopId) : '';
  let key = input.key ? String(input.key) : '';
  const code = String(input.code || '');
  const match = code.match(/checkin\/([a-f0-9]{24})(?:[/?#&][^]*?\bk=([\w-]+))?/i);
  if (match) {
    shopId = match[1];
    key = match[2] || key;
  }
  return { shopId, key };
}

function validKey(shopId, key) {
  const expected = Buffer.from(qrKey(shopId));
  const given = Buffer.from(String(key || ''));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function nptStartOfDay(now = new Date()) {
  return new Date(Math.floor((now.getTime() + NPT_OFFSET_MS) / DAY) * DAY - NPT_OFFSET_MS);
}

function periodStarts(now = new Date()) {
  const day = nptStartOfDay(now);
  const local = new Date(day.getTime() + NPT_OFFSET_MS);
  const week = new Date(day.getTime() - local.getUTCDay() * DAY);
  const month = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - NPT_OFFSET_MS);
  return { day, week, month };
}

function rewardOf(settings) {
  return settings.rewardType === 'boost'
    ? { rewardType: 'boost', creditGiven: 0, boostCredits: settings.boostCredits }
    : { rewardType: 'wallet', creditGiven: settings.creditAmount, boostCredits: 0 };
}

async function logRejection(base, reason, now) {
  const recent = await CheckIn.exists({
    shop: base.shop,
    buyer: base.buyer,
    status: 'rejected',
    reason,
    scannedAt: { $gt: new Date(now.getTime() - REJECT_LOG_COOLDOWN_MS) },
  });
  if (!recent) await CheckIn.create({ ...base, status: 'rejected', reason });
}

/** When the oldest credited scan that keeps this key at its limit leaves the 7-day window. */
async function nextEligibleAt(filter, max, now) {
  const rows = await CheckIn.find({ ...filter, status: 'credited', scannedAt: { $gt: new Date(now.getTime() - WINDOW_MS) } })
    .sort({ scannedAt: 1, _id: 1 })
    .select('scannedAt')
    .lean();
  if (rows.length < max) return null;
  return new Date(new Date(rows[rows.length - max].scannedAt).getTime() + WINDOW_MS);
}

/** Position of `id` among credited rows for `filter` inside the window (0-based, oldest first). */
async function rankInWindow(filter, id, now) {
  const rows = await CheckIn.find({ ...filter, status: 'credited', scannedAt: { $gt: new Date(now.getTime() - WINDOW_MS) } })
    .sort({ scannedAt: 1, _id: 1 })
    .select('_id')
    .lean();
  return rows.findIndex((row) => String(row._id) === String(id));
}

function presentCheckIn(row) {
  if (!row) return null;
  const shop = row.shop && row.shop._id ? row.shop : null;
  return {
    id: String(row._id),
    shopId: String(shop?._id || row.shop),
    shopName: shop?.name || '',
    shopLogo: shop?.logo || '',
    shopLocation: shop?.location || shop?.address || '',
    scannedAt: row.scannedAt,
    status: row.status,
    reason: row.reason || '',
    rewardType: row.rewardType || '',
    creditGiven: row.creditGiven || 0,
    boostCredits: row.boostCredits || 0,
    distanceMeters: row.distanceMeters,
  };
}

/**
 * Verifies the QR, the buyer's GPS against the shop pin, the per-buyer and per-device weekly limits
 * and the daily cap, then credits the reward. Concurrent scans are settled after insert by rank, so a
 * burst of requests can never credit more than the limit.
 */
async function performCheckIn(user, input = {}, { installId = '', now = new Date() } = {}) {
  const settings = await getCheckInSettings();
  if (!settings.enabled) throw fail(403, 'Check-in rewards are paused right now', 'DISABLED');

  const { shopId, key } = parseCode(input);
  if (!mongoose.isValidObjectId(shopId) || !validKey(shopId, key)) {
    throw fail(400, 'This is not a KinBech check-in QR', 'BAD_QR');
  }
  const shop = await Shop.findOne({ _id: shopId, status: 'active' }).select('name logo owner coordinates location address').lean();
  if (!shop) throw fail(404, 'This shop is not on KinBech any more', 'SHOP_NOT_FOUND');
  if (String(shop.owner) === String(user._id)) throw fail(400, 'You cannot check in at your own shop', 'OWN_SHOP');
  const pin = shop.coordinates || {};
  if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng) || (pin.lat === 0 && pin.lng === 0)) {
    throw fail(409, 'This shop has not set its location yet', 'NO_SHOP_LOCATION');
  }

  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw fail(400, 'Turn on location to check in', 'NO_GPS');
  }
  const accuracy = Number.isFinite(Number(input.accuracy)) ? Math.round(Number(input.accuracy)) : null;
  if (accuracy != null && accuracy > Math.max(150, settings.radiusMeters)) {
    throw fail(400, 'Your location is not accurate enough. Step outside or wait a moment and try again.', 'LOW_ACCURACY', { accuracy });
  }

  const distanceMeters = Math.round(haversineDistanceKm(lat, lng, pin.lat, pin.lng) * 1000);
  const base = {
    shop: shop._id,
    seller: shop.owner,
    buyer: user._id,
    installId: String(installId || '').slice(0, 80),
    scannedAt: now,
    location: { lat, lng, accuracy },
    distanceMeters,
  };

  if (input.mocked === true || input.mocked === 'true') {
    await logRejection(base, 'mocked', now);
    throw fail(403, 'Turn off mock location apps to check in', 'MOCKED');
  }
  if (distanceMeters > settings.radiusMeters) {
    await logRejection(base, 'too_far', now);
    throw fail(403, `You need to be at the shop to check in (you are ${distanceMeters} m away)`, 'TOO_FAR', {
      distanceMeters,
      radiusMeters: settings.radiusMeters,
    });
  }

  const buyerKey = { shop: shop._id, buyer: user._id };
  const deviceKey = base.installId ? { shop: shop._id, installId: base.installId } : null;
  const limitError = async (filter, reason, code, message) => {
    await logRejection(base, reason, now);
    return fail(429, message, code, { nextEligibleAt: await nextEligibleAt(filter, settings.maxPerWeek, now) });
  };
  const since = new Date(now.getTime() - WINDOW_MS);
  if ((await CheckIn.countDocuments({ ...buyerKey, status: 'credited', scannedAt: { $gt: since } })) >= settings.maxPerWeek) {
    throw await limitError(buyerKey, 'weekly_limit', 'WEEKLY_LIMIT', 'You already checked in here this week');
  }
  if (deviceKey && (await CheckIn.countDocuments({ ...deviceKey, status: 'credited', scannedAt: { $gt: since } })) >= settings.maxPerWeek) {
    throw await limitError(deviceKey, 'device_limit', 'DEVICE_LIMIT', 'This phone already checked in here this week');
  }
  const dayStart = nptStartOfDay(now);
  if (settings.dailyCapPerBuyer > 0) {
    const today = await CheckIn.countDocuments({ buyer: user._id, status: 'credited', scannedAt: { $gte: dayStart } });
    if (today >= settings.dailyCapPerBuyer) {
      await logRejection(base, 'daily_cap', now);
      throw fail(429, 'You reached today’s check-in limit. Come back tomorrow.', 'DAILY_CAP', {
        nextEligibleAt: new Date(dayStart.getTime() + DAY),
      });
    }
  }

  const reward = rewardOf(settings);
  const row = await CheckIn.create({ ...base, status: 'credited', ...reward });

  const lostRace = async (reason, code, message, filter) => {
    await CheckIn.updateOne({ _id: row._id }, { $set: { status: 'rejected', reason, rewardType: '', creditGiven: 0, boostCredits: 0 } });
    return fail(429, message, code, { nextEligibleAt: await nextEligibleAt(filter, settings.maxPerWeek, now) });
  };
  if ((await rankInWindow(buyerKey, row._id, now)) >= settings.maxPerWeek) {
    throw await lostRace('weekly_limit', 'WEEKLY_LIMIT', 'You already checked in here this week', buyerKey);
  }
  if (deviceKey && (await rankInWindow(deviceKey, row._id, now)) >= settings.maxPerWeek) {
    throw await lostRace('device_limit', 'DEVICE_LIMIT', 'This phone already checked in here this week', deviceKey);
  }
  if (settings.dailyCapPerBuyer > 0) {
    const todayRows = await CheckIn.find({ buyer: user._id, status: 'credited', scannedAt: { $gte: dayStart } })
      .sort({ scannedAt: 1, _id: 1 })
      .select('_id')
      .lean();
    if (todayRows.findIndex((r) => String(r._id) === String(row._id)) >= settings.dailyCapPerBuyer) {
      await CheckIn.updateOne({ _id: row._id }, { $set: { status: 'rejected', reason: 'daily_cap', rewardType: '', creditGiven: 0, boostCredits: 0 } });
      throw fail(429, 'You reached today’s check-in limit. Come back tomorrow.', 'DAILY_CAP', { nextEligibleAt: new Date(dayStart.getTime() + DAY) });
    }
  }

  const inc = reward.rewardType === 'boost' ? { featuredCredits: reward.boostCredits } : { walletCredit: reward.creditGiven };
  const updated = await User.findByIdAndUpdate(user._id, { $inc: inc }, { new: true }).select('walletCredit featuredCredits').lean();

  return {
    checkIn: presentCheckIn({ ...row.toObject(), shop }),
    reward: { type: reward.rewardType, amount: reward.rewardType === 'boost' ? reward.boostCredits : reward.creditGiven },
    balance: { walletCredit: updated?.walletCredit || 0, featuredCredits: updated?.featuredCredits || 0 },
    nextEligibleAt: new Date(now.getTime() + WINDOW_MS),
  };
}

async function buyerHistory(userId, { limit = 50 } = {}) {
  const [rows, totals, user, settings] = await Promise.all([
    CheckIn.find({ buyer: userId, status: 'credited' })
      .sort({ scannedAt: -1 })
      .limit(Math.min(100, Math.max(1, limit)))
      .populate('shop', 'name logo location address')
      .lean(),
    CheckIn.aggregate([
      { $match: { buyer: new mongoose.Types.ObjectId(String(userId)), status: 'credited' } },
      { $group: { _id: null, count: { $sum: 1 }, wallet: { $sum: '$creditGiven' }, boost: { $sum: '$boostCredits' }, shops: { $addToSet: '$shop' } } },
    ]),
    User.findById(userId).select('walletCredit featuredCredits').lean(),
    getCheckInSettings(),
  ]);
  const t = totals[0] || {};
  return {
    checkIns: rows.map(presentCheckIn),
    totals: { count: t.count || 0, walletEarned: t.wallet || 0, boostEarned: t.boost || 0, shops: (t.shops || []).length },
    balance: { walletCredit: user?.walletCredit || 0, featuredCredits: user?.featuredCredits || 0 },
    config: publicConfig(settings),
  };
}

function publicConfig(settings) {
  return {
    enabled: settings.enabled,
    rewardType: settings.rewardType,
    creditAmount: settings.creditAmount,
    boostCredits: settings.boostCredits,
    maxPerWeek: settings.maxPerWeek,
    radiusMeters: settings.radiusMeters,
  };
}

async function shopCheckInStats(shopId, now = new Date()) {
  const { day, week, month } = periodStarts(now);
  const id = new mongoose.Types.ObjectId(String(shopId));
  const [agg] = await CheckIn.aggregate([
    { $match: { shop: id, status: 'credited' } },
    {
      $facet: {
        today: [{ $match: { scannedAt: { $gte: day } } }, { $count: 'n' }],
        week: [{ $match: { scannedAt: { $gte: week } } }, { $count: 'n' }],
        month: [{ $match: { scannedAt: { $gte: month } } }, { $count: 'n' }],
        uniqueMonth: [{ $match: { scannedAt: { $gte: month } } }, { $group: { _id: '$buyer' } }, { $count: 'n' }],
        uniqueAll: [{ $group: { _id: '$buyer' } }, { $count: 'n' }],
        total: [{ $count: 'n' }],
        repeat: [{ $group: { _id: '$buyer', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $count: 'n' }],
        daily: [
          { $match: { scannedAt: { $gte: new Date(day.getTime() - 13 * DAY) } } },
          { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$scannedAt', timezone: '+05:45' } }, n: { $sum: 1 } } },
        ],
      },
    },
  ]);
  const n = (key) => agg?.[key]?.[0]?.n || 0;
  const byDay = Object.fromEntries((agg?.daily || []).map((row) => [row._id, row.n]));
  const daily = Array.from({ length: 14 }, (_, i) => {
    const date = new Date(day.getTime() - (13 - i) * DAY + NPT_OFFSET_MS).toISOString().slice(0, 10);
    return { date, count: byDay[date] || 0 };
  });
  const recent = await CheckIn.find({ shop: id, status: 'credited' })
    .sort({ scannedAt: -1 })
    .limit(10)
    .populate('buyer', 'name avatarUrl')
    .lean();
  return {
    today: n('today'),
    week: n('week'),
    month: n('month'),
    uniqueVisitors: n('uniqueMonth'),
    uniqueAllTime: n('uniqueAll'),
    repeatVisitors: n('repeat'),
    total: n('total'),
    daily,
    recent: recent.map((row) => ({
      id: String(row._id),
      name: String(row.buyer?.name || '').trim().split(/\s+/)[0] || '',
      avatarUrl: row.buyer?.avatarUrl || '',
      scannedAt: row.scannedAt,
    })),
  };
}

async function adminOverview(now = new Date()) {
  const { day, week, month } = periodStarts(now);
  const last30 = new Date(now.getTime() - 30 * DAY);
  const [settings, [agg], rejected, topShops, recent] = await Promise.all([
    getCheckInSettings(),
    CheckIn.aggregate([
      { $match: { status: 'credited' } },
      {
        $facet: {
          total: [{ $count: 'n' }],
          today: [{ $match: { scannedAt: { $gte: day } } }, { $count: 'n' }],
          week: [{ $match: { scannedAt: { $gte: week } } }, { $count: 'n' }],
          month: [{ $match: { scannedAt: { $gte: month } } }, { $count: 'n' }],
          buyersMonth: [{ $match: { scannedAt: { $gte: month } } }, { $group: { _id: '$buyer' } }, { $count: 'n' }],
          shopsMonth: [{ $match: { scannedAt: { $gte: month } } }, { $group: { _id: '$shop' } }, { $count: 'n' }],
          rewards: [{ $group: { _id: null, wallet: { $sum: '$creditGiven' }, boost: { $sum: '$boostCredits' } } }],
          rewardsMonth: [{ $match: { scannedAt: { $gte: month } } }, { $group: { _id: null, wallet: { $sum: '$creditGiven' }, boost: { $sum: '$boostCredits' } } }],
        },
      },
    ]),
    CheckIn.aggregate([
      { $match: { status: 'rejected', scannedAt: { $gte: last30 } } },
      { $group: { _id: '$reason', n: { $sum: 1 } } },
    ]),
    CheckIn.aggregate([
      { $match: { status: 'credited', scannedAt: { $gte: month } } },
      { $group: { _id: '$shop', count: { $sum: 1 }, buyers: { $addToSet: '$buyer' }, wallet: { $sum: '$creditGiven' } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'shops', localField: '_id', foreignField: '_id', as: 'shop' } },
      { $project: { count: 1, wallet: 1, unique: { $size: '$buyers' }, name: { $arrayElemAt: ['$shop.name', 0] }, location: { $arrayElemAt: ['$shop.location', 0] } } },
    ]),
    CheckIn.find({})
      .sort({ scannedAt: -1 })
      .limit(25)
      .populate('shop', 'name')
      .populate('buyer', 'name phone')
      .lean(),
  ]);
  const n = (key) => agg?.[key]?.[0]?.n || 0;
  const rejectedBy = Object.fromEntries(rejected.map((row) => [row._id || 'other', row.n]));
  return {
    settings,
    limits: CHECKIN_LIMITS,
    stats: {
      total: n('total'),
      today: n('today'),
      week: n('week'),
      month: n('month'),
      uniqueBuyersMonth: n('buyersMonth'),
      activeShopsMonth: n('shopsMonth'),
      walletGiven: agg?.rewards?.[0]?.wallet || 0,
      boostGiven: agg?.rewards?.[0]?.boost || 0,
      walletGivenMonth: agg?.rewardsMonth?.[0]?.wallet || 0,
      boostGivenMonth: agg?.rewardsMonth?.[0]?.boost || 0,
      rejected30d: rejectedBy,
      rejectedTotal30d: rejected.reduce((sum, row) => sum + row.n, 0),
    },
    topShops: topShops.map((row) => ({
      shopId: String(row._id),
      name: row.name || 'Deleted shop',
      location: row.location || '',
      count: row.count,
      unique: row.unique,
      wallet: row.wallet,
    })),
    recent: recent.map((row) => ({
      id: String(row._id),
      shopId: String(row.shop?._id || row.shop),
      shopName: row.shop?.name || 'Deleted shop',
      buyerId: String(row.buyer?._id || row.buyer),
      buyerName: row.buyer?.name || row.buyer?.phone || 'User',
      scannedAt: row.scannedAt,
      status: row.status,
      reason: row.reason || '',
      distanceMeters: row.distanceMeters,
      creditGiven: row.creditGiven || 0,
      boostCredits: row.boostCredits || 0,
    })),
  };
}

module.exports = {
  CHECKIN_DEFAULTS,
  CHECKIN_LIMITS,
  WINDOW_MS,
  presentCheckInSettings,
  getCheckInSettings,
  saveCheckInSettings,
  qrKey,
  checkInUrl,
  parseCode,
  performCheckIn,
  buyerHistory,
  publicConfig,
  shopCheckInStats,
  adminOverview,
  periodStarts,
};
