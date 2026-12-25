const Listing = require('../models/Listing');
const Notification = require('../models/Notification');
const PriceDropAlert = require('../models/PriceDropAlert');
const User = require('../models/User');
const Wishlist = require('../models/Wishlist');
const { sendUserPush } = require('./callPush');
const { firstPhoto, languageOf, rs } = require('./interestAlerts');

const DAY_MS = 24 * 60 * 60 * 1000;

function dropText(lang, listing, oldPrice, newPrice) {
  const amount = oldPrice - newPrice;
  const pct = Math.round((amount / oldPrice) * 100);
  const prices = `${rs(oldPrice)} → ${rs(newPrice)}`;
  if (lang === 'ne') {
    return { title: `मूल्य घट्यो ${pct}%: ${listing.title}`, body: `${prices} (${rs(amount)} सस्तो)` };
  }
  if (lang === 'hi') {
    return { title: `कीमत ${pct}% घटी: ${listing.title}`, body: `${prices} (${rs(amount)} सस्ता)` };
  }
  return { title: `Price dropped ${pct}%: ${listing.title}`, body: `${prices} (${rs(amount)} off)` };
}

/**
 * Tells everyone who saved `listingId` that its price fell from `oldPrice`. Each user gets at most
 * one price-drop push per listing per 24 hours; the seller never gets one for their own listing.
 */
async function notifyPriceDrop(listingId, oldPrice, now = new Date()) {
  const listing = await Listing.findById(listingId).select('title price photos status seller').lean();
  const previous = Number(oldPrice);
  const current = Number(listing?.price);
  if (!listing || listing.status !== 'active') return { sent: 0, reason: 'not_active' };
  if (!(previous > 0) || !(current >= 0) || current >= previous) return { sent: 0, reason: 'no_drop' };

  const savers = await Wishlist.distinct('user', { listings: listing._id, user: { $ne: listing.seller } });
  if (!savers.length) return { sent: 0, reason: 'no_savers' };

  const [users, recent] = await Promise.all([
    User.find({
      _id: { $in: savers },
      status: { $ne: 'suspended' },
      'preferences.notifications': { $ne: false },
    }).select('_id preferences').lean(),
    PriceDropAlert.distinct('user', {
      listing: listing._id,
      user: { $in: savers },
      pushedAt: { $gte: new Date(now.getTime() - DAY_MS) },
    }),
  ]);
  const limited = new Set(recent.map(String));
  const image = firstPhoto(listing);
  let sent = 0;
  let skipped = 0;

  for (const user of users) {
    if (limited.has(String(user._id))) {
      skipped += 1;
      continue;
    }
    const { title, body } = dropText(languageOf(user), listing, previous, current);
    const note = await Notification.create({
      user: user._id,
      type: 'listing',
      title,
      body,
      message: body,
      icon: 'pricetag-outline',
      route: 'ItemDetail',
      params: { listingId: String(listing._id) },
      relatedListing: listing._id,
    });
    const ok = await sendUserPush({
      userId: user._id,
      title,
      body,
      image,
      tag: `price-drop-${listing._id}`,
      data: {
        type: 'price_drop',
        route: 'ItemDetail',
        listingId: String(listing._id),
        notificationId: String(note._id),
        oldPrice: String(previous),
        newPrice: String(current),
        ...(image ? { bigPicture: image } : {}),
      },
    }).catch(() => false);
    await PriceDropAlert.create({
      user: user._id,
      listing: listing._id,
      oldPrice: previous,
      newPrice: current,
      status: ok ? 'sent' : 'failed',
      pushedAt: now,
    });
    if (ok) sent += 1;
  }
  return { sent, skipped, savers: savers.length };
}

function queuePriceDrop(listingId, oldPrice) {
  setImmediate(() => {
    notifyPriceDrop(listingId, oldPrice).catch((error) => {
      console.warn('[price-drop] failed:', error.message || error);
    });
  });
}

module.exports = { notifyPriceDrop, queuePriceDrop };
