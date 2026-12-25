const mongoose = require('mongoose');
const FlashDeal = require('../models/FlashDeal');
const Listing = require('../models/Listing');
const Notification = require('../models/Notification');
const User = require('../models/User');
const callPush = require('./callPush');
const { scheduleJob } = require('./jobLock');
const listingQueryCache = require('./listingQueryCache');
const {
  findInterestedUsers,
  getInterestAlertSettings,
  isQuietHour,
  firstPhoto,
  languageOf,
  rs,
} = require('./interestAlerts');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const RULES = {
  minMinutes: 15,
  maxMinutes: 24 * 60,
  maxDaysAhead: 7,
  percent: [5, 90],
  maxScheduledPerListing: 10,
};
const MAX_INTEREST_ALERTS = 150;
const LISTING_FIELDS =
  'title price photos category location coordinates seller status searchWords stock soldAt hasVariants flashDeal groupBuy';
const EMPTY_BADGE = { id: null, status: '', dealPrice: null, originalPrice: null, discountPercent: 0, startsAt: null, endsAt: null };

function fail(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function percentOff(original, deal) {
  return original > 0 ? Math.round(((original - deal) / original) * 100) : 0;
}

const TEXT = {
  live: {
    en: (l, d) => ({ title: `⚡ Flash deal: ${l.title}`, body: `${rs(d.dealPrice)} (was ${rs(d.originalPrice)}) · ${d.discountPercent}% off for a short time near you` }),
    ne: (l, d) => ({ title: `⚡ फ्ल्यास डिल: ${l.title}`, body: `${rs(d.dealPrice)} (पहिले ${rs(d.originalPrice)}) · छोटो समयका लागि ${d.discountPercent}% छुट, तपाईंको नजिक` }),
    hi: (l, d) => ({ title: `⚡ फ्लैश डील: ${l.title}`, body: `${rs(d.dealPrice)} (पहले ${rs(d.originalPrice)}) · थोड़े समय के लिए ${d.discountPercent}% छूट, आपके पास` }),
  },
  sellerLive: {
    en: (l, d) => ({ title: 'Your flash deal is live', body: `"${l.title}" is now ${rs(d.dealPrice)} until ${timeLabel(d.endsAt)}.` }),
    ne: (l, d) => ({ title: 'तपाईंको फ्ल्यास डिल सुरु भयो', body: `"${l.title}" अब ${timeLabel(d.endsAt)} सम्म ${rs(d.dealPrice)} मा।` }),
    hi: (l, d) => ({ title: 'आपकी फ्लैश डील लाइव है', body: `"${l.title}" अब ${timeLabel(d.endsAt)} तक ${rs(d.dealPrice)} में।` }),
  },
  sellerEnded: {
    en: (l, d) => ({ title: 'Flash deal ended', body: `"${l.title}" is back to ${rs(d.originalPrice)}. Sold during the deal: ${d.unitsSold}.` }),
    ne: (l, d) => ({ title: 'फ्ल्यास डिल सकियो', body: `"${l.title}" फेरि ${rs(d.originalPrice)} मा। डिलमा बिक्री: ${d.unitsSold}।` }),
    hi: (l, d) => ({ title: 'फ्लैश डील खत्म', body: `"${l.title}" वापस ${rs(d.originalPrice)} पर। डील में बिक्री: ${d.unitsSold}।` }),
  },
  sellerSkipped: {
    en: (l) => ({ title: 'Flash deal did not start', body: `"${l.title}" changed (price, status or another deal), so the scheduled flash deal was skipped.` }),
    ne: (l) => ({ title: 'फ्ल्यास डिल सुरु भएन', body: `"${l.title}" मा परिवर्तन भएकाले (मूल्य, स्थिति वा अर्को डिल) तालिकाको फ्ल्यास डिल छोडियो।` }),
    hi: (l) => ({ title: 'फ्लैश डील शुरू नहीं हुई', body: `"${l.title}" में बदलाव (कीमत, स्थिति या दूसरी डील) के कारण शेड्यूल की गई फ्लैश डील छोड़ दी गई।` }),
  },
};

function timeLabel(date) {
  try {
    return new Date(date).toLocaleTimeString('en-NP', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kathmandu' });
  } catch {
    return '';
  }
}

async function notifyUsers(userIds, kind, listing, deal, { push = true, route = 'ItemDetail', icon = 'flash-outline' } = {}) {
  const ids = [...new Set(userIds.map(String))];
  if (!ids.length) return 0;
  const users = await User.find({ _id: { $in: ids } }).select('preferences').lean();
  const image = firstPhoto(listing);
  let sent = 0;
  for (const user of users) {
    const { title, body } = (TEXT[kind][languageOf(user)] || TEXT[kind].en)(listing, deal);
    const params = { listingId: String(listing._id), flashDealId: String(deal._id) };
    try {
      const note = await Notification.create({ user: user._id, type: 'listing', title, body, icon, route, params, relatedListing: listing._id });
      if (!push) continue;
      const ok = await callPush.sendUserPush({
        userId: user._id,
        title,
        body,
        image,
        tag: `flash-${listing._id}`,
        data: {
          type: 'flash_deal',
          route,
          ...params,
          dealPrice: String(deal.dealPrice),
          notificationId: String(note._id),
          ...(image ? { bigPicture: image } : {}),
        },
      }).catch(() => false);
      if (ok) sent += 1;
    } catch {
      /* best effort per user */
    }
  }
  return sent;
}

/** Validates price, timing and overlap; returns the fields for a new scheduled deal. */
async function buildDeal(user, input, now) {
  if (!mongoose.isValidObjectId(input.listingId)) throw fail(400, 'Choose a listing');
  const listing = await Listing.findById(input.listingId).select(LISTING_FIELDS).lean();
  if (!listing || String(listing.seller) !== String(user._id)) throw fail(404, 'Listing not found');
  if (listing.status !== 'active') throw fail(400, 'Only live listings can have a flash deal', 'NOT_ACTIVE');
  if (listing.hasVariants) throw fail(400, 'Flash deals work on single-price listings', 'HAS_VARIANTS');
  if (['forming', 'locked'].includes(listing.groupBuy?.status)) {
    throw fail(409, 'This item has a group buy. Finish or cancel it first.', 'GROUP_BUY');
  }
  const price = Number(listing.flashDeal?.status === 'active' ? listing.flashDeal.originalPrice : listing.price);
  if (!(price > 0)) throw fail(400, 'This listing has no price to discount');

  const startsAt = input.startsAt ? new Date(input.startsAt) : now;
  if (Number.isNaN(startsAt.getTime())) throw fail(400, 'Pick a valid start time');
  if (startsAt.getTime() < now.getTime() - MINUTE) throw fail(400, 'Start time is in the past');
  if (startsAt.getTime() > now.getTime() + RULES.maxDaysAhead * 24 * HOUR) {
    throw fail(400, `Schedule up to ${RULES.maxDaysAhead} days ahead`);
  }
  const minutes = Math.round(Number(input.durationMinutes));
  if (!(minutes >= RULES.minMinutes && minutes <= RULES.maxMinutes)) {
    throw fail(400, 'A flash deal runs 15 minutes to 24 hours');
  }
  const start = startsAt < now ? now : startsAt;
  const endsAt = new Date(start.getTime() + minutes * MINUTE);

  let discountType = 'percent';
  let discountPercent;
  let dealPrice;
  if (input.discountType === 'fixed') {
    dealPrice = Math.round(Number(input.dealPrice));
    if (!(dealPrice > 0) || dealPrice >= price) throw fail(400, 'Deal price must be above 0 and below the current price');
    discountType = 'fixed';
    discountPercent = percentOff(price, dealPrice);
    if (discountPercent < 1) throw fail(400, 'Deal price must be at least 1% lower');
  } else {
    discountPercent = Number(input.discountPercent);
    const [min, max] = RULES.percent;
    if (!Number.isInteger(discountPercent) || discountPercent < min || discountPercent > max) {
      throw fail(400, `Discount must be ${min}% to ${max}%`);
    }
    dealPrice = Math.max(1, Math.round(price * (1 - discountPercent / 100)));
  }

  const open = await FlashDeal.find({ listing: listing._id, status: { $in: ['scheduled', 'active'] } })
    .select('startsAt endsAt')
    .lean();
  if (open.length >= RULES.maxScheduledPerListing) throw fail(400, 'Too many flash deals scheduled on this item');
  if (open.some((d) => d.startsAt < endsAt && d.endsAt > start)) {
    throw fail(409, 'This time overlaps another flash deal on this item', 'OVERLAP');
  }

  return {
    listing,
    fields: {
      listing: listing._id,
      seller: listing.seller,
      originalPrice: price,
      dealPrice,
      discountType,
      discountPercent,
      startsAt: start,
      endsAt,
    },
  };
}

async function createFlashDeal(user, input = {}, now = new Date()) {
  const { fields } = await buildDeal(user, input, now);
  const deal = await FlashDeal.create(fields);
  // Two near-simultaneous requests can both pass the overlap check; the older one wins.
  const clash = await FlashDeal.findOne({
    _id: { $ne: deal._id },
    listing: deal.listing,
    status: { $in: ['scheduled', 'active'] },
    startsAt: { $lt: deal.endsAt },
    endsAt: { $gt: deal.startsAt },
    createdAt: { $lte: deal.createdAt },
  }).lean();
  if (clash) {
    await FlashDeal.deleteOne({ _id: deal._id });
    throw fail(409, 'This time overlaps another flash deal on this item', 'OVERLAP');
  }
  if (deal.startsAt <= now) return (await activateDeal(deal._id, now)) || FlashDeal.findById(deal._id);
  return deal;
}

async function alertInterestedUsers(deal, listing) {
  try {
    const settings = await getInterestAlertSettings();
    if (!settings.enabled) return 0;
    const { docs } = await findInterestedUsers(listing, settings);
    const picked = docs.sort((a, b) => b.score - a.score).slice(0, MAX_INTEREST_ALERTS).map((d) => d.user);
    if (!picked.length) return 0;
    await notifyUsers(picked, 'live', listing, deal, { push: !isQuietHour(settings) });
    await FlashDeal.updateOne({ _id: deal._id }, { $set: { alertedCount: picked.length } });
    return picked.length;
  } catch (error) {
    console.warn('[flash-deal] interest alert failed:', error.message || error);
    return 0;
  }
}

async function skipDeal(deal, reason, now, listing) {
  const skipped = await FlashDeal.findOneAndUpdate(
    { _id: deal._id, status: 'scheduled' },
    { $set: { status: 'expired', endedAt: now, endReason: reason } },
    { new: true }
  );
  if (skipped && listing && reason !== 'missed') {
    await notifyUsers([deal.seller], 'sellerSkipped', listing, skipped, { route: 'FlashDeal', icon: 'flash-off-outline' });
  }
  return null;
}

/** Starts a scheduled deal: price drops, badge goes on, nearby interested buyers are alerted. */
async function activateDeal(dealId, now = new Date(), { alert = true } = {}) {
  const deal = await FlashDeal.findById(dealId).lean();
  if (!deal || deal.status !== 'scheduled') return null;
  if (deal.endsAt <= now) return skipDeal(deal, 'missed', now);

  const listing = await Listing.findById(deal.listing).select(LISTING_FIELDS).lean();
  if (!listing || listing.status !== 'active') return skipDeal(deal, 'listing_inactive', now, listing);
  if (listing.flashDeal?.status === 'active' || ['forming', 'locked'].includes(listing.groupBuy?.status)) {
    return skipDeal(deal, 'blocked', now, listing);
  }
  const price = Number(listing.price);
  const dealPrice = deal.discountType === 'fixed' ? deal.dealPrice : Math.max(1, Math.round(price * (1 - deal.discountPercent / 100)));
  if (!(price > 0) || dealPrice >= price) return skipDeal(deal, 'price_changed', now, listing);

  let active;
  try {
    active = await FlashDeal.findOneAndUpdate(
      { _id: deal._id, status: 'scheduled' },
      {
        $set: {
          status: 'active',
          activatedAt: now,
          originalPrice: price,
          dealPrice,
          discountPercent: percentOff(price, dealPrice),
          stockAtStart: Number.isFinite(Number(listing.stock)) ? Number(listing.stock) : null,
        },
      },
      { new: true }
    );
  } catch (error) {
    if (error.code === 11000) return skipDeal(deal, 'blocked', now, listing);
    throw error;
  }
  if (!active) return null;

  const updated = await Listing.updateOne(
    { _id: listing._id, status: 'active', price, 'flashDeal.status': { $ne: 'active' } },
    {
      $set: {
        price: dealPrice,
        flashDeal: {
          id: active._id,
          status: 'active',
          dealPrice,
          originalPrice: price,
          discountPercent: active.discountPercent,
          startsAt: active.activatedAt,
          endsAt: active.endsAt,
        },
      },
    }
  );
  if (!updated.modifiedCount) {
    // The listing changed between the read and the write; undo the claim.
    await FlashDeal.updateOne({ _id: active._id }, { $set: { status: 'expired', endedAt: now, endReason: 'blocked' } });
    return null;
  }
  listingQueryCache.invalidateAll();

  const shown = { ...listing, price: dealPrice };
  await notifyUsers([deal.seller], 'sellerLive', shown, active, { route: 'FlashDeal' });
  if (alert) setImmediate(() => alertInterestedUsers(active, shown));
  return active;
}

/** Ends a live deal, puts the old price back (unless the seller changed it) and records results. */
async function endDeal(dealId, now, { reason = 'time', status = 'expired' } = {}) {
  const deal = await FlashDeal.findOneAndUpdate(
    { _id: dealId, status: 'active' },
    { $set: { status, endedAt: now, endReason: reason } },
    { new: true }
  );
  if (!deal) return null;

  const listing = await Listing.findById(deal.listing).select(LISTING_FIELDS).lean();
  let unitsSold = 0;
  if (listing) {
    const stockNow = Number(listing.stock);
    const stockDrop = deal.stockAtStart != null && Number.isFinite(stockNow) ? Math.max(0, deal.stockAtStart - stockNow) : 0;
    const soldInWindow =
      listing.status === 'sold' && listing.soldAt && listing.soldAt >= deal.activatedAt && listing.soldAt <= now;
    unitsSold = stockDrop > 0 ? stockDrop : soldInWindow ? 1 : 0;

    const restore = Number(listing.price) === Number(deal.dealPrice) ? { price: deal.originalPrice } : {};
    await Listing.updateOne(
      { _id: listing._id, 'flashDeal.id': deal._id },
      { $set: { ...restore, flashDeal: EMPTY_BADGE } }
    );
    listingQueryCache.invalidateAll();
  }
  deal.unitsSold = unitsSold;
  deal.revenue = unitsSold * deal.dealPrice;
  await FlashDeal.updateOne({ _id: deal._id }, { $set: { unitsSold, revenue: deal.revenue } });
  if (listing && reason !== 'cancelled') {
    await notifyUsers([deal.seller], 'sellerEnded', listing, deal, { route: 'FlashDeal', icon: 'flash-outline' });
  }
  return deal;
}

async function cancelFlashDeal(user, dealId, now = new Date()) {
  if (!mongoose.isValidObjectId(dealId)) throw fail(400, 'Invalid flash deal');
  const deal = await FlashDeal.findById(dealId).select('seller status').lean();
  if (!deal) throw fail(404, 'Flash deal not found');
  if (String(deal.seller) !== String(user._id)) throw fail(403, 'Only the seller can cancel a flash deal');
  if (deal.status === 'scheduled') {
    const done = await FlashDeal.findOneAndUpdate(
      { _id: dealId, status: 'scheduled' },
      { $set: { status: 'cancelled', endedAt: now, endReason: 'cancelled' } },
      { new: true }
    );
    if (done) return done;
  }
  const ended = await endDeal(dealId, now, { reason: 'cancelled', status: 'cancelled' });
  if (!ended) throw fail(409, 'This flash deal already ended', 'CLOSED');
  return ended;
}

/** Every minute: start deals whose time came, end deals whose time passed or whose item left the feed. */
async function flashDealSweep(now = new Date()) {
  let activated = 0;
  let ended = 0;

  const over = await FlashDeal.find({ status: 'active', endsAt: { $lte: now } }).select('_id').limit(500).lean();
  for (const { _id } of over) {
    if (await endDeal(_id, now, { reason: 'time' })) ended += 1;
  }

  const live = await FlashDeal.find({ status: 'active' }).select('_id listing').limit(1000).lean();
  if (live.length) {
    const gone = await Listing.find({ _id: { $in: live.map((d) => d.listing) }, status: { $ne: 'active' } }).select('_id').lean();
    const goneIds = new Set(gone.map((l) => String(l._id)));
    for (const deal of live.filter((d) => goneIds.has(String(d.listing)))) {
      if (await endDeal(deal._id, now, { reason: 'listing_inactive' })) ended += 1;
    }
  }

  const due = await FlashDeal.find({ status: 'scheduled', startsAt: { $lte: now } }).sort({ startsAt: 1 }).select('_id').limit(500).lean();
  for (const { _id } of due) {
    if (await activateDeal(_id, now)) activated += 1;
  }
  return { activated, ended };
}

async function sellerFlashDealStats(sellerId) {
  const rows = await FlashDeal.aggregate([
    { $match: { seller: new mongoose.Types.ObjectId(String(sellerId)) } },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        ran: { $sum: { $cond: [{ $ne: ['$activatedAt', null] }, 1, 0] } },
        units: { $sum: '$unitsSold' },
        revenue: { $sum: '$revenue' },
      },
    },
  ]);
  const by = Object.fromEntries(rows.map((r) => [r._id, r]));
  const sum = (key) => rows.reduce((total, r) => total + (r[key] || 0), 0);
  return {
    run: sum('ran'),
    active: by.active?.count || 0,
    scheduled: by.scheduled?.count || 0,
    cancelled: by.cancelled?.count || 0,
    unitsSold: sum('units'),
    revenue: sum('revenue'),
  };
}

function presentDeal(deal) {
  if (!deal) return null;
  return {
    id: String(deal._id),
    listingId: String(deal.listing?._id || deal.listing),
    status: deal.status,
    originalPrice: deal.originalPrice,
    dealPrice: deal.dealPrice,
    discountType: deal.discountType,
    discountPercent: deal.discountPercent,
    startsAt: deal.startsAt,
    endsAt: deal.endsAt,
    activatedAt: deal.activatedAt,
    endedAt: deal.endedAt,
    endReason: deal.endReason,
    unitsSold: deal.unitsSold || 0,
    revenue: deal.revenue || 0,
    alertedCount: deal.alertedCount || 0,
  };
}

function startFlashDealJobs() {
  scheduleJob('flash-deals', MINUTE, flashDealSweep, { delayMs: 30 * 1000 });
}

module.exports = {
  RULES,
  createFlashDeal,
  cancelFlashDeal,
  activateDeal,
  endDeal,
  flashDealSweep,
  sellerFlashDealStats,
  presentDeal,
  startFlashDealJobs,
};
