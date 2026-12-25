const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Listing = require('../models/Listing');
const Notification = require('../models/Notification');
const PlatformSettings = require('../models/PlatformSettings');
const Referral = require('../models/Referral');
const Session = require('../models/Session');
const { sendUserPush } = require('./callPush');
const { scheduleJob } = require('./jobLock');
const { presentReferral } = require('./platformSettings');

const FEATURED_DURATION_MS = 24 * 60 * 60 * 1000;
const REFERRAL_FEATURED_CREDITS = 1;

const BOOST_BLOCKED = {
  pending: 'You can boost this listing once it is approved.',
  hidden: 'Confirm the listing is still available before boosting it.',
  removed: 'Rejected listings cannot be boosted. Edit it and send it for review again.',
  sold: 'Sold listings cannot be boosted.',
};

function generateReferralCode(seed = '') {
  const raw = crypto
    .randomBytes(4)
    .toString('hex')
    .toUpperCase()
    .slice(0, 6);
  const prefix = String(seed || 'KB')
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 2);
  return `${prefix || 'KB'}${raw}`;
}

async function ensureReferralCode(user) {
  if (!user) return null;
  if (user.referralCode) return user.referralCode;

  for (let i = 0; i < 5; i += 1) {
    const code = generateReferralCode(user.name || user.phone || 'KB');
    try {
      user.referralCode = code;
      await user.save();
      return code;
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
  return null;
}

function isListingFeatured(listing) {
  if (!listing?.featuredUntil) return false;
  return new Date(listing.featuredUntil).getTime() > Date.now();
}

function featuredTrustBoost(listing) {
  return isListingFeatured(listing) ? 40 : 0;
}

/** maxPerIp counts friends joining one referrer from the same network within this window. */
const IP_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** milestone: listing = first live listing, purchase = first completed deal as buyer, either = whichever is first. */
async function getReferralSettings() {
  const doc = await PlatformSettings.findOne({ key: 'platform' }).select('referral').lean();
  return presentReferral(doc?.referral || {});
}

function storefrontBase() {
  return String(process.env.STOREFRONT_BASE_URL || 'https://kinbech.codersalpha.com')
    .replace(/kinbech\.app/i, 'kinbech.codersalpha.com')
    .replace(/\/+$/, '');
}

function buildReferralLink(code) {
  return code ? `${storefrontBase()}/ref/${encodeURIComponent(code)}` : '';
}

function startOfMonth(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * Links the invitee to the referrer as a pending referral. Nothing is rewarded yet; that waits for
 * the milestone (see completeReferralMilestone). `context` carries the request's install id and IP.
 */
async function applyReferralCode(invitee, rawCode, context = {}) {
  const code = String(rawCode || '')
    .trim()
    .toUpperCase();
  if (!invitee || !code) {
    return { ok: false, message: 'Referral code is required' };
  }
  if (invitee.referredBy || (await Referral.exists({ invitee: invitee._id }))) {
    return { ok: false, message: 'You already used a referral code' };
  }

  const referrer = await User.findOne({ referralCode: code });
  if (!referrer) {
    return { ok: false, message: 'Invalid referral code' };
  }
  if (String(referrer._id) === String(invitee._id)) {
    return { ok: false, message: 'You cannot use your own referral code' };
  }

  const settings = await getReferralSettings();
  const ageDays = (Date.now() - new Date(invitee.createdAt || Date.now()).getTime()) / DAY_MS;
  if (settings.maxAccountAgeDays > 0 && ageDays > settings.maxAccountAgeDays) {
    return { ok: false, message: `Referral codes work only in your first ${settings.maxAccountAgeDays} days on KinBech` };
  }

  const installId = String(context.installId || '');
  const ip = String(context.ip || '');
  if (installId) {
    const [referrerUsedPhone, phoneAlreadyReferred] = await Promise.all([
      Session.exists({ user: referrer._id, installId }),
      Referral.exists({ installId }),
    ]);
    if (referrerUsedPhone || phoneAlreadyReferred) {
      return { ok: false, message: 'This phone was already used for a KinBech referral' };
    }
  }
  if (ip && settings.maxPerIp > 0) {
    const sameNetwork = await Referral.countDocuments({
      referrer: referrer._id,
      ip,
      createdAt: { $gte: new Date(Date.now() - IP_WINDOW_MS) },
    });
    if (sameNetwork >= settings.maxPerIp) {
      return { ok: false, message: 'Too many friends joined this code from the same network. Try again later.' };
    }
  }

  try {
    await Referral.create({ referrer: referrer._id, invitee: invitee._id, code, installId, ip });
  } catch (error) {
    if (error.code === 11000) return { ok: false, message: 'You already used a referral code' };
    throw error;
  }
  invitee.referredBy = referrer._id;
  await invitee.save();

  const wantsListing = settings.milestone !== 'purchase';
  const wantsPurchase = settings.milestone !== 'listing';
  if (wantsListing && (await Listing.exists({ seller: invitee._id, status: { $in: ['active', 'sold'] } }))) {
    completeReferralSoon(invitee._id, 'listing');
  } else if (wantsPurchase && Number(invitee.boughtCount) > 0) {
    completeReferralSoon(invitee._id, 'purchase');
  }

  const goal = settings.milestone === 'purchase'
    ? 'complete your first purchase'
    : settings.milestone === 'either'
      ? 'post your first listing or complete your first purchase'
      : 'post your first listing';
  return {
    ok: true,
    message: `Referral applied. ${goal.charAt(0).toUpperCase()}${goal.slice(1)} and you both get a free boost.`,
    referrerId: String(referrer._id),
  };
}

async function rewardNotice(userId, title, body) {
  try {
    const note = await Notification.create({
      user: userId,
      type: 'system',
      title,
      body,
      icon: 'gift-outline',
      route: 'InviteFriends',
    });
    await sendUserPush({
      userId,
      title,
      body,
      data: { type: 'referral', route: 'InviteFriends', notificationId: String(note._id) },
    });
  } catch {
    /* the credit is already saved; the notice is best effort */
  }
}

/**
 * Call when a user reaches a milestone ('listing' or 'purchase'). Completes their pending referral
 * once, credits the friend and (within the monthly cap) the referrer, and tells both.
 */
async function completeReferralMilestone(userId, kind) {
  if (!userId || !['listing', 'purchase'].includes(kind)) return null;
  const pending = await Referral.findOne({ invitee: userId, status: 'pending' }).lean();
  if (!pending) return null;
  const settings = await getReferralSettings();
  if (settings.milestone !== 'either' && settings.milestone !== kind) return null;

  const completedThisMonth = await Referral.countDocuments({
    referrer: pending.referrer,
    status: 'completed',
    capped: false,
    completedAt: { $gte: startOfMonth() },
  });
  const capped = settings.monthlyCap > 0 && completedThisMonth >= settings.monthlyCap;
  const referrerCredits = capped ? 0 : settings.referrerCredits;
  const inviteeCredits = settings.inviteeCredits;

  // Only one caller can flip pending → completed, so credits are never granted twice.
  const done = await Referral.findOneAndUpdate(
    { _id: pending._id, status: 'pending' },
    { $set: { status: 'completed', milestone: kind, completedAt: new Date(), capped, referrerCredits, inviteeCredits } },
    { new: true }
  );
  if (!done) return null;

  const [invitee] = await Promise.all([
    User.findByIdAndUpdate(userId, { $inc: { featuredCredits: inviteeCredits }, $set: { referralRewardGranted: true } }, { new: true })
      .select('name')
      .lean(),
    referrerCredits > 0
      ? User.updateOne({ _id: pending.referrer }, { $inc: { featuredCredits: referrerCredits } })
      : null,
  ]);

  const friend = invitee?.name || 'Your friend';
  const action = kind === 'purchase' ? 'completed their first purchase' : 'posted their first listing';
  if (referrerCredits > 0) {
    rewardNotice(
      pending.referrer,
      'You earned a free boost!',
      `${friend} ${action}. You got ${referrerCredits} free boost ${referrerCredits === 1 ? 'credit' : 'credits'}.`
    );
  } else {
    rewardNotice(
      pending.referrer,
      'Referral completed',
      `${friend} ${action}. You reached this month's limit of ${settings.monthlyCap} rewarded referrals, so no credit this time.`
    );
  }
  if (inviteeCredits > 0) {
    rewardNotice(
      userId,
      'Welcome gift unlocked',
      `You got ${inviteeCredits} free boost ${inviteeCredits === 1 ? 'credit' : 'credits'} for joining with a friend's code. Use it in My Listings.`
    );
  }
  return done;
}

function completeReferralSoon(userId, kind) {
  completeReferralMilestone(userId, kind).catch((error) => {
    console.warn('[referral] milestone failed:', error.message || error);
  });
}

/** Public preview for the /ref/CODE web page: first name only, nothing private. */
async function referralInviter(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,20}$/.test(code)) return null;
  const [referrer, settings] = await Promise.all([
    User.findOne({ referralCode: code, status: { $ne: 'suspended' } }).select('name avatarUrl').lean(),
    getReferralSettings(),
  ]);
  if (!referrer) return null;
  return {
    code,
    firstName: String(referrer.name || '').trim().split(/\s+/)[0] || '',
    avatarUrl: referrer.avatarUrl || '',
    milestone: settings.milestone,
    inviteeCredits: settings.inviteeCredits,
  };
}

async function referralTotals(referrerId) {
  const [row] = await Referral.aggregate([
    { $match: { referrer: new mongoose.Types.ObjectId(String(referrerId)), status: 'completed' } },
    { $group: { _id: null, completed: { $sum: 1 }, credits: { $sum: '$referrerCredits' } } },
  ]);
  return { completedCount: row?.completed || 0, creditsEarned: row?.credits || 0 };
}

/** Friends this user invited, newest first, for the Invite Friends screen. */
async function referralHistory(referrerId, limit = 50) {
  const rows = await Referral.find({ referrer: referrerId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('invitee', 'name avatarUrl')
    .lean();
  return rows.map((row) => ({
    id: String(row._id),
    name: row.invitee?.name || 'KinBech user',
    avatarUrl: row.invitee?.avatarUrl || '',
    joinedAt: row.createdAt,
    status: row.status,
    milestone: row.milestone || '',
    completedAt: row.completedAt,
    creditsEarned: row.referrerCredits || 0,
    capped: Boolean(row.capped),
  }));
}

/**
 * Consume one featured credit and feature a listing for 24h.
 */
async function featureListingWithCredit(user, listing) {
  if (!user || !listing) {
    return { ok: false, httpStatus: 400, message: 'Invalid request' };
  }
  if (String(listing.seller) !== String(user._id)) {
    return { ok: false, httpStatus: 403, message: 'You can only feature your own listing' };
  }
  if (listing.status !== 'active') {
    return {
      ok: false,
      httpStatus: 400,
      code: 'NOT_ACTIVE',
      message: BOOST_BLOCKED[listing.status] || 'Only live listings can be boosted.',
    };
  }
  if (isListingFeatured(listing)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'ALREADY_FEATURED',
      message: 'This listing is already featured',
      featuredUntil: listing.featuredUntil,
    };
  }

  const charged = await User.findOneAndUpdate(
    { _id: user._id, featuredCredits: { $gte: 1 } },
    { $inc: { featuredCredits: -1 } },
    { new: true, projection: { featuredCredits: 1 } },
  );
  if (!charged) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'NO_FEATURED_CREDITS',
      message: 'No boost credits left. Invite a friend to earn 1 free boost.',
    };
  }

  // Conditional update so two quick taps cannot spend two credits on one listing.
  const now = new Date();
  const featuredUntil = new Date(now.getTime() + FEATURED_DURATION_MS);
  const claimed = await Listing.findOneAndUpdate(
    {
      _id: listing._id,
      seller: user._id,
      status: 'active',
      $or: [{ featuredUntil: null }, { featuredUntil: { $lte: now } }],
    },
    { $set: { featuredUntil, featuredSource: 'referral', boostPlan: '', autoRefreshHours: 0, nextRefreshAt: null } },
    { new: true, projection: { featuredUntil: 1, views: 1 } },
  );
  if (claimed) {
    await Listing.updateOne({ _id: claimed._id }, { $set: { featuredViewsAtStart: Number(claimed.views) || 0 } });
  }
  if (!claimed) {
    await User.updateOne({ _id: user._id }, { $inc: { featuredCredits: 1 } });
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_FEATURED',
      message: 'This listing is already featured',
    };
  }

  user.featuredCredits = charged.featuredCredits;
  listing.featuredUntil = featuredUntil;
  listing.featuredSource = 'referral';

  return {
    ok: true,
    featuredUntil,
    featuredCredits: charged.featuredCredits,
    message: 'Listing featured for 24 hours',
  };
}

const BOOST_SWEEP_LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000;

/** Tells sellers once when a boost ends, with the views it brought and how to boost again. */
async function boostExpirySweep(now = new Date()) {
  const ended = await Listing.find({
    featuredUntil: { $lte: now, $gt: new Date(now.getTime() - BOOST_SWEEP_LOOKBACK_MS) },
    $expr: { $ne: ['$featuredEndNotifiedFor', '$featuredUntil'] },
  })
    .select('seller title status views featuredUntil featuredViewsAtStart')
    .limit(500)
    .lean();

  let notified = 0;
  for (const listing of ended) {
    const claim = await Listing.updateOne(
      { _id: listing._id, featuredUntil: listing.featuredUntil, featuredEndNotifiedFor: { $ne: listing.featuredUntil } },
      { $set: { featuredEndNotifiedFor: listing.featuredUntil } },
    );
    if (!claim.modifiedCount || listing.status !== 'active') continue;

    const seller = await User.findById(listing.seller).select('featuredCredits status').lean();
    if (!seller || seller.status === 'suspended') continue;
    const credits = Math.max(0, Number(seller.featuredCredits) || 0);
    const gained = listing.featuredViewsAtStart == null
      ? 0
      : Math.max(0, (Number(listing.views) || 0) - Number(listing.featuredViewsAtStart));

    const result = gained > 0
      ? `"${listing.title}" got ${gained} ${gained === 1 ? 'view' : 'views'} during its boost.`
      : `"${listing.title}" is no longer Featured.`;
    const next = credits > 0
      ? ` You have ${credits} boost ${credits === 1 ? 'credit' : 'credits'} left. Boost it again from My Listings.`
      : ' Invite a friend to earn another free boost.';

    try {
      const note = await Notification.create({
        user: listing.seller,
        type: 'listing',
        title: 'Boost ended',
        body: `${result}${next}`,
        icon: 'flash-outline',
        route: credits > 0 ? 'MyListings' : 'InviteFriends',
        params: credits > 0 ? { initialTab: 'active' } : undefined,
        relatedListing: listing._id,
      });
      sendUserPush({
        userId: listing.seller,
        title: note.title,
        body: note.body,
        data: { type: note.type, notificationId: String(note._id), route: note.route || '' },
      }).catch(() => {});
      notified += 1;
    } catch {
      /* best effort */
    }
  }
  return { checked: ended.length, notified };
}

function startBoostJobs() {
  scheduleJob('boost-expiry', 10 * 60 * 1000, boostExpirySweep, { delayMs: 90 * 1000 });
}

module.exports = {
  boostExpirySweep,
  startBoostJobs,
  generateReferralCode,
  ensureReferralCode,
  applyReferralCode,
  completeReferralMilestone,
  completeReferralSoon,
  referralHistory,
  referralTotals,
  referralInviter,
  getReferralSettings,
  buildReferralLink,
  featureListingWithCredit,
  isListingFeatured,
  featuredTrustBoost,
  FEATURED_DURATION_MS,
  REFERRAL_FEATURED_CREDITS,
};
