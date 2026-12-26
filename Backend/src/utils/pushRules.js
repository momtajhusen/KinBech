const PushSendLog = require('../models/PushSendLog');
const PushHold = require('../models/PushHold');
const Notification = require('../models/Notification');

const LIGHT_DAILY_CAP = 3;
const COLLAPSE_MS = 6 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000;

const SWITCH_FOR = {
  messages: 'notifyMessages',
  offers: 'notifyOffers',
  priceDrops: 'notifyPriceDrops',
  listingStatus: 'notifyListingStatus',
  shopUpdates: 'notifyShopUpdates',
  tips: 'notifyTips',
};

function presentPushRules(raw = {}) {
  return { enabled: raw.enabled === true };
}

function nepalParts(now = new Date()) {
  const shifted = new Date(now.getTime() + NEPAL_OFFSET_MS);
  return {
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    day: shifted.toISOString().slice(0, 10),
  };
}

function inQuietHours(now = new Date()) {
  const { hour } = nepalParts(now);
  return hour >= 21 || hour < 7;
}

function nextQuietEnd(now = new Date()) {
  const { hour, minute } = nepalParts(now);
  const minutesUntilEnd = hour >= 21
    ? ((24 - hour + 7) * 60) - minute
    : ((7 - hour) * 60) - minute;
  return new Date(now.getTime() + minutesUntilEnd * 60 * 1000);
}

function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function classifyPush(options = {}) {
  const type = String(options.data?.type || '');
  const title = String(options.title || '');
  const body = String(options.body || '');
  const route = String(options.data?.route || options.route || '');
  const digest = String(options.data?.digest || '') === '1';
  if (options.incomingCall || type === 'incoming_call' || type === 'call_ended' || type === 'call') {
    return { pushClass: 'essential', kind: 'messages', urgent: true };
  }
  if (digest || type === 'admin_push' || type === 'broadcast') {
    return { pushClass: 'light', kind: 'tips', urgent: false };
  }
  if (type === 'offer' || type === 'counter' || options.data?.offer === '1' || options.data?.offer === true) {
    return { pushClass: 'essential', kind: 'offers', urgent: false };
  }
  if (type === 'chat') {
    if (/\boffer|\bcounter/i.test(`${title} ${body}`)) {
      return { pushClass: 'essential', kind: 'offers', urgent: false };
    }
    return { pushClass: 'essential', kind: 'messages', urgent: true };
  }
  if (type === 'price_drop') return { pushClass: 'essential', kind: 'priceDrops', urgent: false };
  if (type === 'live_demand' || route === 'LiveDemand' || title === 'Nearby demand') {
    return { pushClass: 'essential', kind: 'shopUpdates', urgent: false };
  }
  if (
    type === 'subscription'
    || type === 'boost'
    || route === 'Subscription'
    || /listing approved|listing rejected|stock is low|out of stock/i.test(title)
    || route === 'MyListings'
  ) {
    return { pushClass: 'essential', kind: 'listingStatus', urgent: false };
  }
  if (type === 'interest_alert' || type === 'shop_update' || type === 'showroom_new_listing') {
    return { pushClass: 'light', kind: 'shopUpdates', urgent: false };
  }
  return { pushClass: 'light', kind: 'tips', urgent: false };
}

function itemKeyOf(options = {}) {
  const type = String(options.data?.type || '');
  if (type === 'showroom_new_listing' || type === 'shop_update') {
    return String(options.data?.sellerId || options.data?.shopId || options.tag || '');
  }
  return String(
    options.data?.chatId
    || options.data?.listingId
    || options.data?.matchId
    || options.tag
    || ''
  );
}

function switchOff(user, kind) {
  const key = SWITCH_FOR[kind];
  if (!key) return false;
  return user?.preferences?.[key] === false;
}

function channelFor(kind) {
  return {
    messages: 'kinbech-messages',
    offers: 'kinbech-offers',
    priceDrops: 'kinbech-price',
    listingStatus: 'kinbech-listing',
    shopUpdates: 'kinbech-shop',
    tips: 'kinbech-tips',
  }[kind] || 'kinbech-tips';
}

function thumbUrl(url) {
  const raw = String(url || '');
  if (!raw || /[?&]w=\d+/.test(raw)) return raw;
  if (!/\/uploads\//.test(raw) && !raw.startsWith('/uploads/')) return raw;
  return `${raw}${raw.includes('?') ? '&' : '?'}w=512`;
}

async function nepalDayStart(now = new Date()) {
  const { day } = nepalParts(now);
  return new Date(`${day}T00:00:00+05:45`);
}

/**
 * Decide whether a push may go out. Flag-off callers should not use this.
 * Returns allow, hold, collapse, or a skip reason.
 */
async function decidePush({ user, options, now = new Date(), heldReplay = false }) {
  const classified = classifyPush(options);
  const itemKey = itemKeyOf(options);
  if (user?.preferences?.notifications === false && !classified.urgent) {
    return { allow: false, reason: 'notifications_off', ...classified, itemKey, muted: true };
  }
  if (switchOff(user, classified.kind)) {
    return { allow: false, reason: 'type_off', ...classified, itemKey, muted: true };
  }

  if (itemKey && !classified.urgent) {
    const recent = await PushSendLog.findOne({
      user: user._id,
      itemKey,
      sent: true,
      createdAt: { $gte: new Date(now.getTime() - COLLAPSE_MS) },
    }).sort({ createdAt: -1 });
    if (recent) {
      return { allow: false, collapse: true, previous: recent, reason: 'collapsed', ...classified, itemKey };
    }
  }

  if (classified.pushClass === 'light') {
    const dayStart = await nepalDayStart(now);
    const sentToday = await PushSendLog.countDocuments({
      user: user._id,
      pushClass: 'light',
      sent: true,
      createdAt: { $gte: dayStart },
    });
    if (sentToday >= LIGHT_DAILY_CAP) {
      return { allow: false, reason: 'daily_cap', ...classified, itemKey };
    }
    const sameKind = await PushSendLog.countDocuments({
      user: user._id,
      kind: classified.kind,
      pushClass: 'light',
      sent: true,
      createdAt: { $gte: dayStart },
    });
    if (sameKind >= 1) {
      return { allow: false, reason: 'type_daily', ...classified, itemKey };
    }
    const recentKind = await PushSendLog.find({
      user: user._id,
      kind: classified.kind,
      pushClass: 'light',
      sent: true,
    }).sort({ createdAt: -1 }).limit(3).lean();
    if (recentKind.length === 3 && recentKind.every((row) => !row.openedAt)) {
      const last = recentKind[0];
      if (now.getTime() - new Date(last.createdAt).getTime() < WEEK_MS) {
        return { allow: false, reason: 'ignored', ...classified, itemKey };
      }
    }
  }

  if (!heldReplay && inQuietHours(now) && !classified.urgent) {
    return { allow: false, hold: true, sendAfter: nextQuietEnd(now), reason: 'quiet_hours', ...classified, itemKey };
  }
  if (heldReplay && inQuietHours(now) && !classified.urgent) {
    return { allow: false, hold: true, sendAfter: nextQuietEnd(now), reason: 'quiet_hours', ...classified, itemKey };
  }

  return { allow: true, reason: '', ...classified, itemKey };
}

async function logDecision({ userId, options, decision, sent }) {
  await PushSendLog.create({
    user: userId,
    kind: decision.kind,
    pushClass: decision.pushClass,
    itemKey: decision.itemKey || '',
    notification: options.data?.notificationId || null,
    title: clip(options.title, 40),
    sent: Boolean(sent),
    held: Boolean(decision.hold),
    collapsed: Boolean(decision.collapse),
    reason: decision.reason || '',
    muted: Boolean(decision.muted),
    groupCount: 1,
  });
}

async function collapseInto(previous, options) {
  const count = Math.max(1, Number(previous.groupCount) || 1) + 1;
  const shopName = String(options.data?.shopName || '').trim();
  const grouped = shopName && (options.data?.type === 'showroom_new_listing' || options.data?.type === 'shop_update');
  const title = grouped ? clip(`${count} new items in ${shopName}`, 40) : clip(options.title, 40);
  const body = grouped ? clip(`Open ${shopName} to see the latest items.`, 90) : clip(options.body, 90);
  if (previous?.notification) {
    await Notification.updateOne(
      { _id: previous.notification },
      { $set: { title: title || previous.title, body, unread: true } }
    );
  }
  previous.collapsed = true;
  previous.groupCount = count;
  previous.title = title || previous.title;
  await previous.save();
  return { title: title || options.title, body, tag: options.tag || previous.itemKey || '' };
}

function shapePayload(options, decision, user) {
  const type = String(options.data?.type || '');
  let title = options.title || 'KinBech';
  let body = options.body || '';
  if (decision.kind === 'messages' && !options.incomingCall && user?.preferences?.lockScreenPreview !== true) {
    body = 'New message';
  }
  if (/^stock is low$/i.test(title)) {
    body = body.replace(/has only \d+ left\.\s*/i, 'is low on stock. ');
  }
  const imageAllowed = decision.kind === 'priceDrops'
    || type === 'interest_alert'
    || type === 'shop_update'
    || type === 'showroom_new_listing'
    || /listing approved/i.test(title);
  const image = imageAllowed ? thumbUrl(options.image || options.data?.listingImage || options.data?.bigPicture || '') : '';
  const route = options.data?.route
    || (options.data?.chatId ? 'Chat' : '')
    || (options.data?.listingId ? 'ItemDetail' : '')
    || '';
  return {
    ...options,
    title: clip(title, 40),
    body: clip(body, 90),
    dataOnly: true,
    image,
    channelId: channelFor(decision.kind),
    tag: options.tag || decision.itemKey || decision.kind,
    data: {
      ...(options.data || {}),
      pushKind: decision.kind,
      pushClass: decision.pushClass,
      groupKey: decision.itemKey || itemKeyOf(options) || decision.kind,
      channelId: channelFor(decision.kind),
      route,
      ...(image ? { bigPicture: image } : {}),
    },
  };
}

async function pushRulesEnabled() {
  const { getPlatformSettings } = require('./platformSettings');
  const settings = await getPlatformSettings();
  return settings.pushRules?.enabled === true;
}

async function markPushOpened(userId, notificationIds) {
  const ids = (Array.isArray(notificationIds) ? notificationIds : [notificationIds]).filter(Boolean);
  if (!ids.length) return;
  await PushSendLog.updateMany(
    { user: userId, notification: { $in: ids }, openedAt: null },
    { $set: { openedAt: new Date() } }
  );
}

async function pushRuleStats() {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const rows = await PushSendLog.aggregate([
    { $match: { createdAt: { $gte: since } } },
    {
      $group: {
        _id: '$kind',
        sent: { $sum: { $cond: ['$sent', 1, 0] } },
        opened: { $sum: { $cond: [{ $ifNull: ['$openedAt', false] }, 1, 0] } },
        muted: { $sum: { $cond: ['$muted', 1, 0] } },
      },
    },
  ]);
  return {
    days: 7,
    types: rows.map((row) => ({ kind: row._id, sent: row.sent, opened: row.opened, muted: row.muted })),
  };
}

async function flushPushHolds(send) {
  const due = await PushHold.find({ sendAfter: { $lte: new Date() } }).limit(200);
  for (const hold of due) {
    try {
      await send(hold.payload);
    } catch {
      /* drop after attempt; the in-app notification is already stored */
    }
    await PushHold.deleteOne({ _id: hold._id });
  }
  return due.length;
}

function startPushHoldJob() {
  const { scheduleJob } = require('./jobLock');
  scheduleJob('push-holds', 5 * 60 * 1000, async () => {
    const { deliverPush } = require('./callPush');
    return flushPushHolds((payload) => deliverPush({ ...payload, heldReplay: true }));
  }, { delayMs: 60 * 1000 });
}

module.exports = {
  LIGHT_DAILY_CAP,
  presentPushRules,
  nepalParts,
  inQuietHours,
  nextQuietEnd,
  clip,
  classifyPush,
  itemKeyOf,
  decidePush,
  logDecision,
  collapseInto,
  shapePayload,
  pushRulesEnabled,
  markPushOpened,
  pushRuleStats,
  flushPushHolds,
  startPushHoldJob,
  channelFor,
  thumbUrl,
};
