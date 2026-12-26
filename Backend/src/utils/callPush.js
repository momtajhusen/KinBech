const admin = require('firebase-admin');
const mongoose = require('mongoose');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { removeTokens, tokensOf } = require('./pushDevices');

function messagingClient() {
  if (admin.apps.length) return admin.messaging();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  const credential = admin.credential.cert(JSON.parse(raw));
  admin.initializeApp({ credential });
  return admin.messaging();
}

function stringData(data) {
  const payload = {};
  Object.entries(data || {}).forEach(([key, value]) => {
    if (value == null) return;
    payload[key] = String(value);
  });
  return payload;
}

// A call push still matters if the phone was briefly offline, but not after the ring window ends.
const CALL_PUSH_TTL_MS = 60 * 1000;

const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/** Sends one push to each of the user's phones and reports why it did not go out, instead of failing silently. */
async function deliverPush({ userId, title, body, data, incomingCall = false, dataOnly = false, image = '', tag = '', channelId = '', heldReplay = false, collapseReplay = false }) {
  const user = await User.findById(userId).select('fcmToken pushDevices preferences').lean();
  const tokens = tokensOf(user);
  if (!tokens.length) return { sent: false, reason: 'no_token' };
  // The in-app notifications switch silences alerts, not calls.
  if (!incomingCall && user.preferences?.notifications === false) {
    return { sent: false, reason: 'notifications_off' };
  }

  let pendingLog = null;
  // Flag off keeps the previous payload and timing. The gate only runs when pushRules is on.
  const rules = require('./pushRules');
  const rulesOn = !incomingCall || true ? await rules.pushRulesEnabled().catch(() => false) : false;
  if (!collapseReplay) {
    const { decidePush, logDecision, collapseInto } = rules;
    if (rulesOn) {
      const options = { userId, title, body, data, incomingCall, dataOnly, image, tag, channelId };
      const decision = await decidePush({ user, options, heldReplay });
      if (decision.collapse && decision.previous) {
        const grouped = await collapseInto(decision.previous, options);
        await logDecision({ userId, options, decision, sent: false });
        // Same tray slot is updated so the user still sees the latest line, without a second alert.
        await deliverPush({
          userId,
          title: grouped.title,
          body: grouped.body,
          data: { ...(data || {}), notificationId: String(decision.previous.notification || data?.notificationId || '') },
          incomingCall,
          image,
          tag: grouped.tag,
          channelId,
          collapseReplay: true,
        }).catch(() => {});
        return { sent: false, reason: 'collapsed' };
      }
      if (decision.hold) {
        const PushHold = require('../models/PushHold');
        await PushHold.create({ user: userId, sendAfter: decision.sendAfter, payload: options });
        await logDecision({ userId, options, decision, sent: false });
        return { sent: false, reason: 'quiet_hours' };
      }
      if (!decision.allow) {
        await logDecision({ userId, options, decision, sent: false });
        return { sent: false, reason: decision.reason };
      }
      pendingLog = { userId, options, decision };
    }
  }

  if (rulesOn && !incomingCall) {
    const decision = pendingLog?.decision || rules.classifyPush({ title, body, data, incomingCall });
    const shaped = rules.shapePayload({ userId, title, body, data, incomingCall, dataOnly, image, tag, channelId }, decision, user);
    title = shaped.title;
    body = shaped.body;
    data = shaped.data;
    dataOnly = true;
    image = shaped.image;
    tag = shaped.tag;
    channelId = shaped.channelId;
  } else if (rulesOn && incomingCall) {
    dataOnly = true;
  }

  let messaging;
  try {
    messaging = messagingClient();
  } catch (error) {
    console.warn('[push] Firebase credentials are invalid:', error?.message || error);
    return { sent: false, reason: 'firebase_invalid' };
  }
  if (!messaging) {
    console.warn('[push] FIREBASE_SERVICE_ACCOUNT_JSON is not set; pushes are disabled.');
    return { sent: false, reason: 'firebase_not_configured' };
  }

  const payload = stringData(
    incomingCall
      ? data
      : {
          ...data,
          title: title || 'KinBech',
          body: body || '',
          // The phone drops alerts meant for an account that is no longer signed in on it.
          forUser: String(userId),
        }
  );
  const message = {
    tokens,
    data: payload,
    android: incomingCall
      ? { priority: 'high', ttl: CALL_PUSH_TTL_MS, directBootOk: true }
      : { priority: 'high' },
  };

  if (!incomingCall && !dataOnly) {
    message.notification = {
      title: title || 'KinBech',
      body: body || '',
      ...(image ? { imageUrl: image } : {}),
    };
    message.android.notification = {
      // Must match the channel ids / ALERT_SOUND in Mobile/src/services/pushAlerts.js.
      channelId: channelId || 'kinbech-alerts-v2',
      sound: channelId ? 'default' : 'kinbech_notification',
      color: '#047857',
      ...(tag ? { tag } : {}),
    };
    if (image) {
      message.apns = { payload: { aps: { 'mutable-content': 1 } }, fcmOptions: { imageUrl: image } };
    }
  }

  let result;
  try {
    result = await messaging.sendEachForMulticast(message);
  } catch (error) {
    const code = error?.errorInfo?.code || error?.code || 'unknown';
    console.warn(`[push] ${incomingCall ? 'call' : 'alert'} push to ${userId} failed: ${code}`, error?.message || '');
    if (pendingLog) require('./pushRules').logDecision({ ...pendingLog, sent: false }).catch(() => {});
    return { sent: false, reason: code };
  }

  const dead = [];
  let firstError = '';
  (result.responses || []).forEach((response, index) => {
    if (response.success) return;
    const code = response.error?.errorInfo?.code || response.error?.code || 'unknown';
    if (!firstError) firstError = code;
    if (DEAD_TOKEN_CODES.has(code)) dead.push(tokens[index]);
  });
  // An uninstalled phone's token is dead; the user's other phones keep theirs.
  if (dead.length) await removeTokens(dead, { onlyUser: userId }).catch(() => {});

  if (!result.successCount) {
    console.warn(`[push] ${incomingCall ? 'call' : 'alert'} push to ${userId} failed on ${tokens.length} device(s): ${firstError}`);
    if (pendingLog) require('./pushRules').logDecision({ ...pendingLog, sent: false }).catch(() => {});
    return { sent: false, reason: firstError || 'unknown' };
  }
  if (payload.notificationId && mongoose.isValidObjectId(payload.notificationId)) {
    Notification.updateOne({ _id: payload.notificationId }, { $set: { pushedAt: new Date() } }).catch(() => {});
  }
  if (pendingLog) require('./pushRules').logDecision({ ...pendingLog, sent: true }).catch(() => {});
  return { sent: true, reason: 'sent', devices: result.successCount };
}

async function sendUserPush(options) {
  return (await deliverPush(options)).sent;
}

/** Resolves to { sent, reason } so callers can tell the caller whether the phone was reached. */
async function sendIncomingCallPush({ userId, chatId, callerName, callerImage, listing }) {
  const price = Number(listing?.price);
  return deliverPush({
    userId,
    title: 'Incoming call',
    body: `${callerName || 'Someone'} is calling`,
    incomingCall: true,
    data: {
      type: 'incoming_call',
      chatId,
      callerName: callerName || 'KinBech user',
      callerImage: callerImage || '',
      sentAt: Date.now(),
      // The lock-screen ringing screen shows the item card before the app (and its API calls) start.
      itemTitle: listing?.title ? String(listing.title).slice(0, 120) : null,
      itemPrice: listing?.title && Number.isFinite(price) ? `Rs ${price.toLocaleString('en-IN')}` : null,
      itemImage: listing?.photos?.[0] || null,
      itemPlace: listing?.location ? String(listing.location).slice(0, 80) : null,
    },
  });
}

module.exports = { sendIncomingCallPush, sendUserPush, deliverPush, messagingClient };
