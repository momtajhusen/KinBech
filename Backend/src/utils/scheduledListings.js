const Listing = require('../models/Listing');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { sendUserPush } = require('./callPush');
const { scheduleJob } = require('./jobLock');
const { statusChange } = require('./listing');
const { modeAllowsListing } = require('./sellerMode');
const { queueListingAlerts, firstPhoto } = require('./interestAlerts');
const { completeReferralSoon } = require('./referral');
const listingQueryCache = require('./listingQueryCache');

const MINUTE = 60 * 1000;
/** Small grace so a time picked "15 minutes from now" still passes after a slow upload. */
const MIN_LEAD_MS = 2 * MINUTE;
const MAX_AHEAD_MS = 30 * 24 * 60 * MINUTE;
const BATCH = 100;

/**
 * Reads `scheduledAt` from a request body.
 * Returns { ok, date } where date is null for "publish now", or { ok: false, message }.
 */
function parseScheduledAt(value, now = new Date()) {
  if (value === undefined || value === null || value === '' || value === false) return { ok: true, date: null };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { ok: false, message: 'Pick a valid date and time to publish' };
  if (date.getTime() < now.getTime() + MIN_LEAD_MS) {
    return { ok: false, message: 'Pick a publish time at least a few minutes from now' };
  }
  if (date.getTime() > now.getTime() + MAX_AHEAD_MS) {
    return { ok: false, message: 'You can schedule a listing up to 30 days ahead' };
  }
  return { ok: true, date };
}

/**
 * Side effects of a listing going live from the schedule (job, "publish now", or a late admin approval):
 * fresh position in "newest", interest alerts to nearby buyers, and the referral milestone.
 */
async function onScheduledPublish(listing, now = new Date()) {
  await Listing.collection.updateOne({ _id: listing._id }, { $set: { createdAt: now } });
  listing.createdAt = now;
  queueListingAlerts(listing);
  completeReferralSoon(listing.seller, 'listing');
  listingQueryCache.invalidateAll();
}

async function notifySellerLive(listing) {
  try {
    const note = await Notification.create({
      user: listing.seller,
      type: 'listing',
      title: 'Your listing is live',
      body: `"${listing.title}" is now visible to buyers.`,
      icon: 'rocket-outline',
      route: 'ItemDetail',
      params: { listingId: String(listing._id) },
      relatedListing: listing._id,
    });
    sendUserPush({
      userId: listing.seller,
      title: note.title,
      body: note.body,
      image: firstPhoto(listing) || undefined,
      tag: `listing-live-${listing._id}`,
      data: {
        type: 'listing_live',
        notificationId: String(note._id),
        route: 'ItemDetail',
        listingId: String(listing._id),
      },
    }).catch(() => {});
  } catch {
    /* best effort */
  }
}

function sellerCanPublish(seller, listing, now) {
  if (!seller) return false;
  if (seller.suspendedUntil && new Date(seller.suspendedUntil) > now) return false;
  return modeAllowsListing(seller, listing.sellerType || 'individual');
}

/** Publishes every scheduled listing whose time has come. Returns how many went live. */
async function publishDueListings(now = new Date()) {
  const due = await Listing.find({ status: 'scheduled', scheduledAt: { $lte: now } })
    .sort({ scheduledAt: 1 })
    .limit(BATCH);
  if (!due.length) return { published: 0, waiting: 0 };

  const sellerIds = [...new Set(due.map((listing) => String(listing.seller)))];
  const sellers = new Map(
    (await User.find({ _id: { $in: sellerIds } }).select('suspendedUntil sellerTypePreference role').lean())
      .map((user) => [String(user._id), user])
  );

  let published = 0;
  let waiting = 0;
  for (const listing of due) {
    // Suspended or paused sellers keep the listing scheduled; it goes out once they can post again.
    if (!sellerCanPublish(sellers.get(String(listing.seller)), listing, now)) {
      waiting += 1;
      continue;
    }
    const result = await Listing.updateOne(
      { _id: listing._id, status: 'scheduled' },
      {
        $set: {
          status: 'active',
          scheduledAt: null,
          availabilityConfirmedAt: now,
          statusChange: statusChange('active', 'seller', 'scheduled'),
        },
      }
    );
    if (!result.modifiedCount) continue;
    listing.status = 'active';
    listing.scheduledAt = null;
    await onScheduledPublish(listing, now);
    notifySellerLive(listing);
    published += 1;
  }
  return { published, waiting };
}

function startScheduledListingJob() {
  scheduleJob('scheduled-listings', MINUTE, publishDueListings, { delayMs: 20 * 1000 });
}

module.exports = {
  parseScheduledAt,
  publishDueListings,
  onScheduledPublish,
  startScheduledListingJob,
};
