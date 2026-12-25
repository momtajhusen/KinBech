const mongoose = require('mongoose');
const GroupBuy = require('../models/GroupBuy');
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

const HOUR = 60 * 60 * 1000;
const RULES = {
  hours: [6, 72],
  sellerTarget: [2, 100],
  buyerTarget: [2, 20],
  sellerPercent: [1, 90],
  buyerPercent: [5, 50],
  joinQty: [1, 5],
};
const BUYER_DEFAULT_PERCENT = 10;
const MAX_INTEREST_ALERTS = 100;
const LISTING_FIELDS = 'title price photos category location coordinates seller status searchWords groupBuy flashDeal originalPrice';

function fail(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function intIn(value, [min, max]) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function activeParticipants(gb) {
  return (gb.participants || []).filter((p) => !p.leftAt);
}

function participantIds(gb) {
  return activeParticipants(gb).map((p) => String(p.user?._id || p.user));
}

/** Short, language-aware text for each group buy event. */
const TEXT = {
  forming: {
    en: (l, gb) => ({ title: `Group buy forming: ${l.title}`, body: `Join others and pay ${rs(gb.groupPrice)} instead of ${rs(gb.originalPrice)}` }),
    ne: (l, gb) => ({ title: `समूह खरिद सुरु: ${l.title}`, body: `अरूसँग जोडिनुहोस् र ${rs(gb.originalPrice)} को सट्टा ${rs(gb.groupPrice)} तिर्नुहोस्` }),
    hi: (l, gb) => ({ title: `ग्रुप बाय शुरू: ${l.title}`, body: `दूसरों के साथ जुड़ें और ${rs(gb.originalPrice)} की जगह ${rs(gb.groupPrice)} दें` }),
  },
  buyerRequest: {
    en: (l, gb) => ({ title: 'A buyer started a group buy', body: `"${l.title}" at ${rs(gb.groupPrice)} once ${gb.targetQty} people join. You can cancel it anytime before it locks.` }),
    ne: (l, gb) => ({ title: 'एक खरिदकर्ताले समूह खरिद सुरु गर्नुभयो', body: `${gb.targetQty} जना जोडिएपछि "${l.title}" ${rs(gb.groupPrice)} मा। लक हुनुअघि जहिले पनि रद्द गर्न सक्नुहुन्छ।` }),
    hi: (l, gb) => ({ title: 'एक खरीदार ने ग्रुप बाय शुरू किया', body: `${gb.targetQty} लोग जुड़ने पर "${l.title}" ${rs(gb.groupPrice)} में। लॉक होने से पहले कभी भी रद्द कर सकते हैं।` }),
  },
  locked: {
    en: (l, gb) => ({ title: `Group buy locked: ${l.title}`, body: `Target reached! Your price is now ${rs(gb.groupPrice)}. Chat with the seller to arrange payment and pickup.` }),
    ne: (l, gb) => ({ title: `समूह खरिद लक भयो: ${l.title}`, body: `लक्ष्य पुग्यो! तपाईंको मूल्य अब ${rs(gb.groupPrice)}। भुक्तानी र भेटका लागि विक्रेतासँग च्याट गर्नुहोस्।` }),
    hi: (l, gb) => ({ title: `ग्रुप बाय लॉक: ${l.title}`, body: `टारगेट पूरा! आपकी कीमत अब ${rs(gb.groupPrice)} है। भुगतान और पिकअप के लिए सेलर से चैट करें।` }),
  },
  sellerLocked: {
    en: (l, gb) => ({ title: 'Your group buy locked', body: `${gb.joinedCount} units of "${l.title}" at ${rs(gb.groupPrice)}. Buyers will contact you to pay.` }),
    ne: (l, gb) => ({ title: 'तपाईंको समूह खरिद लक भयो', body: `"${l.title}" का ${gb.joinedCount} वटा ${rs(gb.groupPrice)} मा। खरिदकर्ताले भुक्तानीका लागि सम्पर्क गर्नेछन्।` }),
    hi: (l, gb) => ({ title: 'आपका ग्रुप बाय लॉक हुआ', body: `"${l.title}" के ${gb.joinedCount} यूनिट ${rs(gb.groupPrice)} में। खरीदार भुगतान के लिए संपर्क करेंगे।` }),
  },
  expired: {
    en: (l) => ({ title: `Group buy ended: ${l.title}`, body: 'Not enough people joined in time. Nothing was charged.' }),
    ne: (l) => ({ title: `समूह खरिद सकियो: ${l.title}`, body: 'समयमै पर्याप्त मान्छे जोडिएनन्। कुनै शुल्क लागेन।' }),
    hi: (l) => ({ title: `ग्रुप बाय खत्म: ${l.title}`, body: 'समय पर पर्याप्त लोग नहीं जुड़े। कोई शुल्क नहीं लगा।' }),
  },
  cancelled: {
    en: (l) => ({ title: `Group buy cancelled: ${l.title}`, body: 'The seller cancelled this group buy. Nothing was charged.' }),
    ne: (l) => ({ title: `समूह खरिद रद्द: ${l.title}`, body: 'विक्रेताले यो समूह खरिद रद्द गर्नुभयो। कुनै शुल्क लागेन।' }),
    hi: (l) => ({ title: `ग्रुप बाय रद्द: ${l.title}`, body: 'सेलर ने यह ग्रुप बाय रद्द कर दिया। कोई शुल्क नहीं लगा।' }),
  },
};

/** One in-app notification plus an FCM push (with the item photo) per user, in their language. */
async function notifyUsers(userIds, kind, listing, gb, { push = true } = {}) {
  const ids = [...new Set(userIds.map(String))];
  if (!ids.length) return 0;
  const users = await User.find({ _id: { $in: ids } }).select('preferences').lean();
  const image = firstPhoto(listing);
  let sent = 0;
  for (const user of users) {
    const lang = languageOf(user);
    const { title, body } = (TEXT[kind][lang] || TEXT[kind].en)(listing, gb);
    const params = { groupBuyId: String(gb._id), listingId: String(listing._id) };
    try {
      const note = await Notification.create({
        user: user._id,
        type: 'listing',
        title,
        body,
        icon: 'people-outline',
        route: 'GroupBuy',
        params,
        relatedListing: listing._id,
      });
      if (push) {
        const ok = await callPush.sendUserPush({
          userId: user._id,
          title,
          body,
          image,
          tag: `group-buy-${gb._id}`,
          data: {
            type: 'group_buy',
            route: 'GroupBuy',
            ...params,
            status: gb.status,
            groupPrice: String(gb.groupPrice),
            notificationId: String(note._id),
            ...(image ? { bigPicture: image } : {}),
          },
        }).catch(() => false);
        if (ok) sent += 1;
      }
    } catch {
      /* best effort per user */
    }
  }
  return sent;
}

async function setListingBadge(listingId, gb) {
  await Listing.updateOne(
    { _id: listingId },
    {
      $set: {
        groupBuy: {
          id: gb._id,
          status: gb.status,
          groupPrice: gb.groupPrice,
          originalPrice: gb.originalPrice,
          targetQty: gb.targetQty,
          joinedCount: gb.joinedCount,
          endsAt: gb.endsAt,
        },
      },
    }
  );
  listingQueryCache.invalidateAll();
}

async function clearListingBadge(listingId, groupBuyId) {
  await Listing.updateOne(
    { _id: listingId, 'groupBuy.id': groupBuyId },
    { $set: { groupBuy: { id: null, status: '', groupPrice: null, originalPrice: null, targetQty: 0, joinedCount: 0, endsAt: null } } }
  );
  listingQueryCache.invalidateAll();
}

/** Tells nearby users whose interests fit the item that a group buy is forming. */
async function alertInterestedUsers(gb, listing) {
  try {
    const settings = await getInterestAlertSettings();
    if (!settings.enabled) return 0;
    const { docs } = await findInterestedUsers(listing, settings, { exclude: participantIds(gb) });
    const picked = docs.sort((a, b) => b.score - a.score).slice(0, MAX_INTEREST_ALERTS).map((d) => d.user);
    if (!picked.length) return 0;
    await notifyUsers(picked, 'forming', listing, gb, { push: !isQuietHour(settings) });
    await GroupBuy.updateOne({ _id: gb._id }, { $set: { alertedCount: picked.length } });
    return picked.length;
  } catch (error) {
    console.warn('[group-buy] interest alert failed:', error.message || error);
    return 0;
  }
}

/**
 * Starts a group buy. Sellers set the target, discount and time limit; a buyer's request
 * proposes a discount and joins with one unit. The seller can cancel either before it locks.
 */
async function createGroupBuy(user, input = {}, now = new Date()) {
  if (!mongoose.isValidObjectId(input.listingId)) throw fail(400, 'Choose a listing');
  const listing = await Listing.findById(input.listingId).select(LISTING_FIELDS).lean();
  if (!listing) throw fail(404, 'Listing not found');
  if (listing.status !== 'active') throw fail(400, 'Only live listings can have a group buy', 'NOT_ACTIVE');
  const price = Number(listing.price);
  if (!(price > 0)) throw fail(400, 'This listing has no price to discount');
  if (listing.groupBuy?.status === 'locked') throw fail(409, 'A group buy on this item already locked', 'ALREADY_LOCKED');
  if (listing.flashDeal?.status === 'active') throw fail(409, 'This item has a live flash deal. Try again after it ends.', 'FLASH_DEAL');

  const isSeller = String(listing.seller) === String(user._id);
  const hours = intIn(input.hours ?? 24, RULES.hours);
  if (!hours) throw fail(400, `Time limit must be ${RULES.hours[0]} to ${RULES.hours[1]} hours`);
  const targetQty = intIn(input.targetQty, isSeller ? RULES.sellerTarget : RULES.buyerTarget);
  if (!targetQty) {
    const [min, max] = isSeller ? RULES.sellerTarget : RULES.buyerTarget;
    throw fail(400, `Target must be ${min} to ${max} units`);
  }

  let discountType = 'percent';
  let discountPercent;
  let groupPrice;
  if (isSeller && input.discountType === 'fixed') {
    groupPrice = Math.round(Number(input.groupPrice));
    if (!(groupPrice > 0) || groupPrice >= price) throw fail(400, 'Group price must be above 0 and below the current price');
    discountType = 'fixed';
    discountPercent = Math.round(((price - groupPrice) / price) * 100);
  } else {
    discountPercent = intIn(input.discountPercent ?? (isSeller ? null : BUYER_DEFAULT_PERCENT), isSeller ? RULES.sellerPercent : RULES.buyerPercent);
    if (!discountPercent) {
      const [min, max] = isSeller ? RULES.sellerPercent : RULES.buyerPercent;
      throw fail(400, `Discount must be ${min}% to ${max}%`);
    }
    groupPrice = Math.max(1, Math.round(price * (1 - discountPercent / 100)));
  }

  const participants = isSeller ? [] : [{ user: user._id, qty: 1, joinedAt: now }];
  let gb;
  try {
    gb = await GroupBuy.create({
      listing: listing._id,
      seller: listing.seller,
      startedBy: user._id,
      initiator: isSeller ? 'seller' : 'buyer',
      targetQty,
      joinedCount: participants.length,
      originalPrice: price,
      groupPrice,
      discountType,
      discountPercent,
      startsAt: now,
      endsAt: new Date(now.getTime() + hours * HOUR),
      participants,
    });
  } catch (error) {
    if (error.code === 11000) throw fail(409, 'A group buy is already forming on this item', 'ALREADY_FORMING');
    throw error;
  }

  await setListingBadge(listing._id, gb);
  if (!isSeller) await notifyUsers([listing.seller], 'buyerRequest', listing, gb);
  setImmediate(() => alertInterestedUsers(gb, listing));
  return gb;
}

/** Locks once the target is met: listing price drops to the group price and everyone is told. */
async function lockGroupBuy(groupBuyId, now = new Date()) {
  const gb = await GroupBuy.findOneAndUpdate(
    { _id: groupBuyId, status: 'forming', $expr: { $gte: ['$joinedCount', '$targetQty'] } },
    { $set: { status: 'locked', lockedAt: now, closedAt: now } },
    { new: true }
  );
  if (!gb) return null;

  const listing = await Listing.findById(gb.listing).select(LISTING_FIELDS).lean();
  if (listing) {
    await Listing.updateOne(
      { _id: listing._id },
      {
        $set: {
          price: gb.groupPrice,
          originalPrice: Number(listing.originalPrice) > gb.groupPrice ? listing.originalPrice : gb.originalPrice,
          isOnSale: true,
        },
      }
    );
    await setListingBadge(listing._id, gb);
    const shown = { ...listing, price: gb.groupPrice };
    await notifyUsers(participantIds(gb), 'locked', shown, gb);
    await notifyUsers([gb.seller], 'sellerLocked', shown, gb);
  }
  return gb;
}

async function joinGroupBuy(user, groupBuyId, qtyInput = 1, now = new Date()) {
  if (!mongoose.isValidObjectId(groupBuyId)) throw fail(400, 'Invalid group buy');
  const qty = intIn(qtyInput ?? 1, RULES.joinQty);
  if (!qty) throw fail(400, `You can pledge ${RULES.joinQty[0]} to ${RULES.joinQty[1]} units`);
  const current = await GroupBuy.findById(groupBuyId).select('seller status endsAt participants').lean();
  if (!current) throw fail(404, 'Group buy not found');
  if (String(current.seller) === String(user._id)) throw fail(400, 'Sellers cannot join their own group buy');
  if (current.status !== 'forming') throw fail(409, 'This group buy is no longer open', 'CLOSED');
  if (new Date(current.endsAt) <= now) throw fail(409, 'This group buy has ended', 'CLOSED');

  const gb = await GroupBuy.findOneAndUpdate(
    {
      _id: groupBuyId,
      status: 'forming',
      endsAt: { $gt: now },
      participants: { $not: { $elemMatch: { user: user._id, leftAt: null } } },
    },
    { $push: { participants: { user: user._id, qty, joinedAt: now } }, $inc: { joinedCount: qty } },
    { new: true }
  );
  if (!gb) throw fail(409, 'You already joined this group buy', 'ALREADY_JOINED');

  const locked = gb.joinedCount >= gb.targetQty ? await lockGroupBuy(gb._id, now) : null;
  if (locked) return locked;
  await Listing.updateOne({ _id: gb.listing, 'groupBuy.id': gb._id }, { $set: { 'groupBuy.joinedCount': gb.joinedCount } });
  return gb;
}

async function leaveGroupBuy(user, groupBuyId, now = new Date()) {
  if (!mongoose.isValidObjectId(groupBuyId)) throw fail(400, 'Invalid group buy');
  const current = await GroupBuy.findById(groupBuyId).lean();
  if (!current) throw fail(404, 'Group buy not found');
  if (current.status !== 'forming') throw fail(409, 'You can only leave before the group buy locks', 'CLOSED');
  const mine = activeParticipants(current).find((p) => String(p.user) === String(user._id));
  if (!mine) throw fail(400, 'You are not in this group buy');

  const gb = await GroupBuy.findOneAndUpdate(
    { _id: groupBuyId, status: 'forming', participants: { $elemMatch: { user: user._id, leftAt: null } } },
    { $set: { 'participants.$.leftAt': now }, $inc: { joinedCount: -mine.qty } },
    { new: true }
  );
  if (!gb) throw fail(409, 'This group buy just changed. Try again.', 'CLOSED');
  await Listing.updateOne({ _id: gb.listing, 'groupBuy.id': gb._id }, { $set: { 'groupBuy.joinedCount': gb.joinedCount } });
  return gb;
}

async function cancelGroupBuy(user, groupBuyId, now = new Date()) {
  if (!mongoose.isValidObjectId(groupBuyId)) throw fail(400, 'Invalid group buy');
  const current = await GroupBuy.findById(groupBuyId).select('seller status').lean();
  if (!current) throw fail(404, 'Group buy not found');
  if (String(current.seller) !== String(user._id)) throw fail(403, 'Only the seller can cancel a group buy');
  const gb = await GroupBuy.findOneAndUpdate(
    { _id: groupBuyId, status: 'forming' },
    { $set: { status: 'cancelled', closedAt: now, cancelledBy: user._id } },
    { new: true }
  );
  if (!gb) throw fail(409, 'This group buy already locked or ended', 'CLOSED');
  await clearListingBadge(gb.listing, gb._id);
  const listing = await Listing.findById(gb.listing).select(LISTING_FIELDS).lean();
  if (listing) await notifyUsers(participantIds(gb), 'cancelled', listing, gb);
  return gb;
}

/** Closes group buys whose timer ran out without reaching the target. Nobody is charged. */
async function expireGroupBuys(now = new Date()) {
  const due = await GroupBuy.find({ status: 'forming', endsAt: { $lte: now } }).select('_id').limit(200).lean();
  let expired = 0;
  for (const { _id } of due) {
    // A last join may have met the target right at the deadline.
    if (await lockGroupBuy(_id, now)) continue;
    const gb = await GroupBuy.findOneAndUpdate(
      { _id, status: 'forming', endsAt: { $lte: now } },
      { $set: { status: 'expired', closedAt: now } },
      { new: true }
    );
    if (!gb) continue;
    expired += 1;
    await clearListingBadge(gb.listing, gb._id);
    const listing = await Listing.findById(gb.listing).select(LISTING_FIELDS).lean();
    if (listing) await notifyUsers([...participantIds(gb), String(gb.seller)], 'expired', listing, gb);
  }
  return { due: due.length, expired };
}

async function sellerGroupBuyStats(sellerId) {
  const rows = await GroupBuy.aggregate([
    { $match: { seller: new mongoose.Types.ObjectId(String(sellerId)) } },
    { $group: { _id: '$status', count: { $sum: 1 }, units: { $sum: '$joinedCount' }, revenue: { $sum: { $multiply: ['$joinedCount', '$groupPrice'] } } } },
  ]);
  const by = Object.fromEntries(rows.map((r) => [r._id, r]));
  const n = (status) => by[status]?.count || 0;
  const started = rows.reduce((sum, r) => sum + r.count, 0);
  const finished = n('locked') + n('expired') + n('cancelled');
  return {
    started,
    forming: n('forming'),
    locked: n('locked'),
    expired: n('expired'),
    cancelled: n('cancelled'),
    successRate: finished ? Math.round((n('locked') / finished) * 100) : 0,
    extraUnits: by.locked?.units || 0,
    groupRevenue: by.locked?.revenue || 0,
  };
}

function presentGroupBuy(gb, viewerId) {
  if (!gb) return null;
  const viewer = viewerId ? String(viewerId) : '';
  const active = activeParticipants(gb);
  const mine = active.find((p) => String(p.user?._id || p.user) === viewer);
  const listing = gb.listing && gb.listing._id ? gb.listing : null;
  return {
    id: String(gb._id),
    listingId: String(listing?._id || gb.listing),
    sellerId: String(gb.seller?._id || gb.seller),
    initiator: gb.initiator,
    status: gb.status,
    targetQty: gb.targetQty,
    joinedCount: gb.joinedCount,
    remainingQty: Math.max(0, gb.targetQty - gb.joinedCount),
    progress: Math.min(1, gb.joinedCount / gb.targetQty),
    originalPrice: gb.originalPrice,
    groupPrice: gb.groupPrice,
    discountType: gb.discountType,
    discountPercent: gb.discountPercent,
    startsAt: gb.startsAt,
    endsAt: gb.endsAt,
    lockedAt: gb.lockedAt,
    closedAt: gb.closedAt,
    participantCount: active.length,
    participants: active.map((p) => ({
      id: String(p.user?._id || p.user),
      name: p.user?.name || '',
      avatarUrl: p.user?.avatarUrl || '',
      qty: p.qty,
      joinedAt: p.joinedAt,
    })),
    isSeller: Boolean(viewer && viewer === String(gb.seller?._id || gb.seller)),
    joined: Boolean(mine),
    myQty: mine?.qty || 0,
    listing: listing
      ? {
          id: String(listing._id),
          title: listing.title,
          photo: firstPhoto(listing),
          price: listing.price,
          location: listing.location || '',
          status: listing.status,
        }
      : null,
  };
}

function startGroupBuyJobs() {
  scheduleJob('group-buy-expiry', 60 * 1000, expireGroupBuys, { delayMs: 45 * 1000 });
}

module.exports = {
  RULES,
  createGroupBuy,
  joinGroupBuy,
  leaveGroupBuy,
  cancelGroupBuy,
  lockGroupBuy,
  expireGroupBuys,
  sellerGroupBuyStats,
  presentGroupBuy,
  alertInterestedUsers,
  startGroupBuyJobs,
};
