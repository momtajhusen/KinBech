const mongoose = require('mongoose');
const Listing = require('../models/Listing');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { sendUserPush } = require('./callPush');
const { scheduleJob } = require('./jobLock');
const { getPlatformSettings } = require('./platformSettings');
const listingQueryCache = require('./listingQueryCache');

const HOUR = 60 * 60 * 1000;
/** Auto-refresh choices offered with a paid boost; 0 = off. */
const REFRESH_CHOICES = [0, 6, 12];
const SWEEP_BATCH = 200;

async function boostTiers() {
  return (await getPlatformSettings()).boostPlans.tiers;
}

function tierLabel(tier) {
  return tier.hours % 24 === 0 && tier.hours > 24 ? `${tier.hours / 24} days` : `${tier.hours} hours`;
}

function clip(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Validates a boost order from a request body `{ boost: { listingId, tier, refreshHours } }`.
 * Returns { fields } ready for a SubscriptionRequest, or { status, message }.
 */
async function buildBoostOrder(user, input = {}) {
  const listingId = input.listingId;
  if (!mongoose.isValidObjectId(listingId)) return { status: 400, message: 'Choose a listing to boost' };
  const tier = (await boostTiers()).find((row) => row.id === input.tier && row.active);
  if (!tier) return { status: 400, message: 'Choose a boost plan' };
  const refreshHours = Number(input.refreshHours) || 0;
  if (!REFRESH_CHOICES.includes(refreshHours)) return { status: 400, message: 'Choose how often to refresh' };

  const listing = await Listing.findById(listingId).select('seller status title').lean();
  if (!listing || String(listing.seller) !== String(user._id)) {
    return { status: 404, message: 'Listing not found' };
  }
  if (listing.status !== 'active') return { status: 400, message: 'Only live listings can be boosted' };

  return {
    tier,
    fields: {
      kind: 'boost',
      planName: `Boost ${tierLabel(tier)}: ${clip(listing.title, 40)}`,
      price: tier.price,
      durationDays: Math.max(1, Math.ceil(tier.hours / 24)),
      boost: {
        listing: listing._id,
        listingTitle: listing.title,
        tier: tier.id,
        hours: tier.hours,
        refreshHours,
      },
    },
  };
}

/** Moves the listing to the top of "newest" by re-dating createdAt, keeping the first post time. */
async function bumpListing(listingId, now = new Date()) {
  await Listing.collection.updateOne(
    { _id: listingId, firstPostedAt: null },
    [{ $set: { firstPostedAt: '$createdAt' } }]
  );
  await Listing.collection.updateOne({ _id: listingId }, { $set: { createdAt: now } });
}

async function notifySeller(userId, listing, { title, body }) {
  try {
    const note = await Notification.create({
      user: userId,
      type: 'listing',
      title,
      body,
      icon: 'rocket-outline',
      route: 'MyListings',
      relatedListing: listing?._id || null,
    });
    sendUserPush({
      userId,
      title,
      body,
      data: { type: 'boost', route: 'MyListings', notificationId: String(note._id) },
    }).catch(() => {});
  } catch {
    /* best effort */
  }
}

/**
 * Applies a paid boost after the payment is confirmed. Adds the hours on top of any boost
 * still running and bumps the listing now. Returns { user, startsAt, endsAt } like activatePlan.
 */
async function activateBoost(row, now = new Date()) {
  const user = await User.findById(row.user);
  if (!user) return null;
  const listing = await Listing.findById(row.boost?.listing);
  if (!listing) {
    await notifySeller(user._id, null, {
      title: 'Boost could not start',
      body: `The listing for your ${row.planName} payment was deleted. Contact support and we will help.`,
    });
    row.startsAt = now;
    row.endsAt = now;
    await row.save();
    return { user, startsAt: now, endsAt: now };
  }

  const running = listing.featuredUntil && new Date(listing.featuredUntil) > now;
  const from = running ? new Date(listing.featuredUntil).getTime() : now.getTime();
  const featuredUntil = new Date(from + row.boost.hours * HOUR);
  const refreshHours = Number(row.boost.refreshHours) || 0;
  const next = refreshHours ? new Date(now.getTime() + refreshHours * HOUR) : null;

  await Listing.updateOne(
    { _id: listing._id },
    {
      $set: {
        featuredUntil,
        featuredSource: 'paid',
        boostPlan: row.boost.tier,
        boostPurchasedAt: now,
        autoRefreshHours: refreshHours,
        lastRefreshedAt: now,
        nextRefreshAt: next && next < featuredUntil ? next : null,
        ...(running ? {} : { featuredViewsAtStart: Number(listing.views) || 0 }),
      },
    }
  );
  if (listing.status === 'active') await bumpListing(listing._id, now);
  listingQueryCache.invalidateAll();

  row.startsAt = now;
  row.endsAt = featuredUntil;
  await row.save();

  await notifySeller(user._id, listing, {
    title: 'Boost is live',
    body: refreshHours
      ? `"${listing.title}" is boosted until ${featuredUntil.toDateString()} and moves back to the top every ${refreshHours} hours.`
      : `"${listing.title}" is boosted until ${featuredUntil.toDateString()}.`,
  });
  return { user, startsAt: now, endsAt: featuredUntil };
}

/** Re-bumps paid boosts whose refresh time has come. No credits are used. */
async function autoRefreshSweep(now = new Date()) {
  const due = await Listing.find({
    featuredSource: 'paid',
    featuredUntil: { $gt: now },
    autoRefreshHours: { $gt: 0 },
    nextRefreshAt: { $ne: null, $lte: now },
  })
    .select('status featuredUntil autoRefreshHours nextRefreshAt')
    .limit(SWEEP_BATCH)
    .lean();

  let bumped = 0;
  for (const listing of due) {
    const next = new Date(now.getTime() + listing.autoRefreshHours * HOUR);
    const claimed = await Listing.updateOne(
      { _id: listing._id, nextRefreshAt: listing.nextRefreshAt },
      { $set: { nextRefreshAt: next < new Date(listing.featuredUntil) ? next : null, lastRefreshedAt: now } }
    );
    if (!claimed.modifiedCount) continue;
    // A hidden or sold listing keeps its schedule but is not pushed up.
    if (listing.status !== 'active') continue;
    await bumpListing(listing._id, now);
    bumped += 1;
  }
  if (bumped) listingQueryCache.invalidateAll();
  return { bumped, due: due.length };
}

function startPaidBoostJobs() {
  scheduleJob('boost-auto-refresh', 5 * 60 * 1000, autoRefreshSweep, { delayMs: 45 * 1000 });
}

module.exports = {
  REFRESH_CHOICES,
  boostTiers,
  buildBoostOrder,
  activateBoost,
  autoRefreshSweep,
  bumpListing,
  startPaidBoostJobs,
};
