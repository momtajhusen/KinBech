const mongoose = require('mongoose');
const User = require('../models/User');
const Listing = require('../models/Listing');
const Shop = require('../models/Shop');
const Notification = require('../models/Notification');
const SentNotification = require('../models/SentNotification');
const { messagingClient, sendUserPush } = require('../utils/callPush');
const { removeTokens, tokensOf } = require('../utils/pushDevices');

const TITLE_MAX = 100;
const BODY_MAX = 500;
const TARGETS = ['user', 'all', 'buyers', 'sellers', 'shops'];
const TYPES = ['general', 'promotional', 'personal', 'update', 'alert'];
const TARGET_LABELS = {
  all: 'All users',
  buyers: 'All buyers',
  sellers: 'All sellers',
  shops: 'Shop owners',
};
const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

const PUBLIC_API = String(
  process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL || 'https://kinbechapi.codersalpha.com'
).replace(/\/+$/, '');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** FCM and phones need a full https link; uploads come back as /uploads/... paths. */
function absoluteImage(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/')) return `${PUBLIC_API}${raw}`;
  return /^https?:\/\//i.test(raw) ? raw : '';
}

async function segmentFilter(targetType) {
  const filter = { role: 'user', status: { $ne: 'suspended' } };
  if (targetType === 'all') return filter;
  const shopOwners = await Shop.distinct('owner');
  if (targetType === 'shops') return { ...filter, _id: { $in: shopOwners } };
  const listingSellers = await Listing.distinct('seller');
  const sellers = [...listingSellers, ...shopOwners];
  if (targetType === 'sellers') return { ...filter, _id: { $in: sellers } };
  return { ...filter, _id: { $nin: sellers } };
}

function present(doc) {
  return {
    id: String(doc._id),
    title: doc.title,
    body: doc.body,
    imageUrl: doc.imageUrl || '',
    notificationType: doc.notificationType,
    targetType: doc.targetType,
    targetLabel: doc.targetLabel || TARGET_LABELS[doc.targetType] || doc.targetType,
    targetUser: doc.targetUser && typeof doc.targetUser === 'object' && doc.targetUser.name !== undefined
      ? { id: String(doc.targetUser._id), name: doc.targetUser.name || '', phone: doc.targetUser.phone || '' }
      : null,
    recipients: doc.recipients || 0,
    withToken: doc.withToken || 0,
    delivered: doc.delivered || 0,
    failed: doc.failed || 0,
    status: doc.status,
    error: doc.error || '',
    sentBy: doc.sentBy && typeof doc.sentBy === 'object' ? { name: doc.sentBy.name || '' } : null,
    sentAt: doc.sentAt,
  };
}

/** One in-app copy per recipient so it also shows in the app's Notifications screen. */
async function saveInAppCopies(users, { title, body, notificationType, sentBy, pushedIds }) {
  const now = new Date();
  for (let i = 0; i < users.length; i += 1000) {
    const chunk = users.slice(i, i + 1000);
    await Notification.insertMany(
      chunk.map((user) => ({
        user: user._id,
        type: notificationType === 'promotional' ? 'promotion' : 'system',
        title,
        body,
        message: body,
        icon: notificationType === 'promotional' ? 'pricetag-outline' : 'megaphone-outline',
        unread: true,
        sender: sentBy,
        // The app's poller skips notifications that already arrived as a push.
        ...(pushedIds.has(String(user._id)) ? { pushedAt: now } : {}),
      })),
      { ordered: false }
    ).catch(() => {});
  }
}

async function pushToMany(users, { title, body, imageUrl, notificationType }) {
  const { pushRulesEnabled } = require('../utils/pushRules');
  if (await pushRulesEnabled()) {
    const targets = users.filter((user) => tokensOf(user).length && user.preferences?.notifications !== false);
    const reached = new Set();
    for (const user of targets) {
      const sent = await sendUserPush({
        userId: user._id,
        title,
        body,
        image: imageUrl,
        data: { type: 'admin_push', notificationType, ...(imageUrl ? { bigPicture: imageUrl } : {}) },
      }).catch(() => false);
      if (sent) reached.add(String(user._id));
    }
    return { withToken: targets.length, delivered: reached.size, failed: targets.length - reached.size, pushedIds: reached };
  }
  const messaging = messagingClient();
  if (!messaging) {
    const error = new Error('Push is not configured on the server (FIREBASE_SERVICE_ACCOUNT_JSON is missing).');
    error.status = 503;
    throw error;
  }
  const targets = users.filter((user) => tokensOf(user).length && user.preferences?.notifications !== false);
  const sends = targets.flatMap((user) => tokensOf(user).map((token) => ({ user, token })));
  const reached = new Set();
  let failed = 0;
  const dead = [];
  for (let i = 0; i < sends.length; i += 500) {
    const chunk = sends.slice(i, i + 500);
    const result = await messaging.sendEachForMulticast({
      tokens: chunk.map((row) => row.token),
      notification: { title, body, ...(imageUrl ? { imageUrl } : {}) },
      data: {
        type: 'admin_push',
        notificationType,
        title,
        body,
        ...(imageUrl ? { bigPicture: imageUrl } : {}),
      },
      android: {
        priority: 'high',
        notification: {
          // Must match ALERT_CHANNEL_ID / ALERT_SOUND in Mobile/src/services/pushAlerts.js.
          channelId: 'kinbech-alerts-v2',
          sound: 'kinbech_notification',
          color: '#047857',
          ...(imageUrl ? { imageUrl } : {}),
        },
      },
      ...(imageUrl
        ? { apns: { payload: { aps: { 'mutable-content': 1 } }, fcmOptions: { imageUrl } } }
        : {}),
    }).catch(() => null);
    if (!result) continue;
    result.responses.forEach((response, index) => {
      if (response.success) {
        reached.add(String(chunk[index].user._id));
        return;
      }
      const code = response.error?.errorInfo?.code || response.error?.code;
      if (DEAD_TOKEN_CODES.has(code)) dead.push(chunk[index].token);
    });
  }
  if (dead.length) await removeTokens(dead).catch(() => {});
  failed = targets.length - reached.size;
  return { withToken: targets.length, delivered: reached.size, failed, pushedIds: new Set(targets.map((u) => String(u._id))) };
}

/** POST /admin/notifications/send */
async function sendPushNotification(req, res, next) {
  try {
    const title = String(req.body?.title || '').trim().slice(0, TITLE_MAX);
    const body = String(req.body?.body || '').trim().slice(0, BODY_MAX);
    const targetType = String(req.body?.targetType || '');
    const notificationType = TYPES.includes(req.body?.notificationType) ? req.body.notificationType : 'general';
    const rawImage = String(req.body?.imageUrl || '').trim();
    const imageUrl = absoluteImage(rawImage);

    if (!title || !body) return res.status(400).json({ message: 'Title and message are required' });
    if (!TARGETS.includes(targetType)) return res.status(400).json({ message: 'Choose who should get this notification' });
    if (rawImage && !imageUrl) return res.status(400).json({ message: 'Image must be an http(s) link or an uploaded image' });

    let users;
    let targetUser = null;
    let targetLabel = TARGET_LABELS[targetType] || '';
    if (targetType === 'user') {
      const userId = String(req.body?.userId || '');
      if (!mongoose.isValidObjectId(userId)) return res.status(400).json({ message: 'Pick a user to send to' });
      targetUser = await User.findById(userId).select('_id name phone fcmToken pushDevices preferences').lean();
      if (!targetUser) return res.status(404).json({ message: 'User not found' });
      users = [targetUser];
      targetLabel = targetUser.name || targetUser.phone || 'User';
    } else {
      users = await User.find(await segmentFilter(targetType)).select('_id fcmToken pushDevices preferences').lean();
    }

    const record = {
      title,
      body,
      imageUrl,
      notificationType,
      targetType,
      targetUser: targetUser?._id || null,
      targetLabel,
      recipients: users.length,
      sentBy: req.user._id,
      sentAt: new Date(),
    };

    let outcome = { withToken: 0, delivered: 0, failed: 0, pushedIds: new Set() };
    try {
      if (targetType === 'user') {
        const usable = Boolean(targetUser.fcmToken) && targetUser.preferences?.notifications !== false;
        const sent = usable && await sendUserPush({
          userId: targetUser._id,
          title,
          body,
          image: imageUrl,
          data: { type: 'admin_push', notificationType, ...(imageUrl ? { bigPicture: imageUrl } : {}) },
        });
        outcome = {
          withToken: usable ? 1 : 0,
          delivered: sent ? 1 : 0,
          failed: usable && !sent ? 1 : 0,
          pushedIds: sent ? new Set([String(targetUser._id)]) : new Set(),
        };
      } else {
        outcome = await pushToMany(users, { title, body, imageUrl, notificationType });
      }
    } catch (error) {
      record.error = error.message || 'Push failed';
      if (error.status === 503) {
        await SentNotification.create({ ...record, status: 'failed', failed: users.length });
        return res.status(503).json({ message: record.error });
      }
      throw error;
    }

    await saveInAppCopies(users, { title, body, notificationType, sentBy: req.user._id, pushedIds: outcome.pushedIds });

    const status = outcome.delivered === 0
      ? 'failed'
      : outcome.delivered < users.length ? 'partial' : 'sent';
    const doc = await SentNotification.create({
      ...record,
      withToken: outcome.withToken,
      delivered: outcome.delivered,
      failed: outcome.failed,
      status,
      error: outcome.withToken === 0 && users.length > 0 ? 'No recipient has push turned on (no device token).' : '',
    });
    await doc.populate([{ path: 'sentBy', select: 'name' }, { path: 'targetUser', select: 'name phone' }]);

    res.status(201).json({
      ok: status !== 'failed',
      message: `Delivered to ${outcome.delivered} of ${users.length} ${users.length === 1 ? 'user' : 'users'}`,
      notification: present(doc.toObject()),
    });
  } catch (error) {
    next(error);
  }
}

/** GET /admin/notifications/history */
async function getPushHistory(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const [total, docs] = await Promise.all([
      SentNotification.countDocuments(),
      SentNotification.find()
        .populate('sentBy', 'name')
        .populate('targetUser', 'name phone')
        .sort({ sentAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    res.json({ notifications: docs.map(present), total, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    next(error);
  }
}

/** GET /admin/notifications/users?q= : pick one user to send to. */
async function searchPushUsers(req, res, next) {
  try {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 2) return res.json({ users: [] });
    const re = new RegExp(escapeRegex(q), 'i');
    const filter = { role: 'user', $or: [{ name: re }, { phone: re }, { email: re }] };
    if (mongoose.isValidObjectId(q)) filter.$or.push({ _id: q });
    const users = await User.find(filter)
      .select('name phone email avatarUrl fcmToken preferences status')
      .sort({ lastActiveAt: -1 })
      .limit(10)
      .lean();
    res.json({
      users: users.map((user) => ({
        id: String(user._id),
        name: user.name || '',
        phone: user.phone || '',
        email: user.email || '',
        avatarUrl: user.avatarUrl || '',
        canReceivePush: Boolean(user.fcmToken) && user.preferences?.notifications !== false,
        suspended: user.status === 'suspended',
      })),
    });
  } catch (error) {
    next(error);
  }
}

/** GET /admin/notifications/segments : how many users each broadcast target reaches. */
async function getSegmentCounts(_req, res, next) {
  try {
    const entries = await Promise.all(
      ['all', 'buyers', 'sellers', 'shops'].map(async (key) => {
        const filter = await segmentFilter(key);
        const [total, reachable] = await Promise.all([
          User.countDocuments(filter),
          User.countDocuments({ ...filter, fcmToken: { $nin: [null, ''] }, 'preferences.notifications': { $ne: false } }),
        ]);
        return [key, { total, reachable }];
      })
    );
    res.json({ segments: Object.fromEntries(entries) });
  } catch (error) {
    next(error);
  }
}

module.exports = { sendPushNotification, getPushHistory, searchPushUsers, getSegmentCounts };
