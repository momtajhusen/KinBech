/**
 * Push rules: daily light cap, same-type cap, 6-hour collapse, quiet hours,
 * ignored-light slowdown, grouping, per-type switches, and deep links.
 * The pushRules flag is restored to off at the end.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDb } = require('../src/config/db');
const User = require('../src/models/User');
const Notification = require('../src/models/Notification');
const PushSendLog = require('../src/models/PushSendLog');
const PlatformSettings = require('../src/models/PlatformSettings');
const { getPlatformSettings, savePlatformSettings } = require('../src/utils/platformSettings');
const {
  presentPushRules,
  classifyPush,
  decidePush,
  shapePayload,
  collapseInto,
  inQuietHours,
  nextQuietEnd,
  itemKeyOf,
} = require('../src/utils/pushRules');

const stamp = Date.now();

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function nepalDate(hour, minute = 0) {
  // 2026-12-26 is only a stable Nepal calendar day for these clock checks.
  return new Date(`2026-12-26T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:45`);
}

async function main() {
  await connectDb();
  const before = await getPlatformSettings();
  const user = await User.create({
    name: `Push Rules ${stamp}`,
    phone: `98420${String(stamp).slice(-5)}`,
    role: 'user',
    profileComplete: true,
    googleId: `push-rules-${stamp}`,
    preferences: { notifications: true },
  });

  try {
    assert(presentPushRules({}).enabled === false, 'pushRules defaults off');
    assert(presentPushRules({ enabled: true }).enabled === true, 'pushRules can be turned on');

    const chat = classifyPush({ data: { type: 'chat', chatId: 'c1' }, title: 'Ram', body: 'Hello' });
    assert(chat.pushClass === 'essential' && chat.kind === 'messages' && chat.urgent, 'chat is urgent essential');
    const offer = classifyPush({ data: { type: 'chat', offer: '1', chatId: 'c1' }, title: 'Ram', body: 'Offered 12000' });
    assert(offer.kind === 'offers' && offer.pushClass === 'essential' && !offer.urgent, 'offer is essential and waits in quiet hours');
    const call = classifyPush({ incomingCall: true, data: { type: 'incoming_call', chatId: 'c1' } });
    assert(call.urgent && call.kind === 'messages', 'incoming call stays urgent');
    const drop = classifyPush({ data: { type: 'price_drop', listingId: 'l1', route: 'ItemDetail' } });
    assert(drop.kind === 'priceDrops' && drop.pushClass === 'essential', 'price drop is essential');
    const stock = classifyPush({ title: 'Stock is low', data: { type: 'listing', route: 'MyListings', listingId: 'l1' } });
    assert(stock.kind === 'listingStatus', 'low stock is listing status');
    const demand = classifyPush({ title: 'Nearby demand', data: { type: 'live_demand', route: 'LiveDemand', matchId: 'm1' } });
    assert(demand.pushClass === 'essential' && demand.kind === 'shopUpdates', 'live demand stays essential');
    const shop = classifyPush({ data: { type: 'showroom_new_listing', sellerId: 's1' } });
    assert(shop.pushClass === 'light' && shop.kind === 'shopUpdates', 'followed shop items are light');
    const promo = classifyPush({ data: { type: 'admin_push' }, title: 'Sale' });
    assert(promo.pushClass === 'light' && promo.kind === 'tips', 'admin promo is light tips');
    const digest = classifyPush({ data: { type: 'chat', digest: '1', chatId: 'c9' } });
    assert(digest.pushClass === 'light' && digest.kind === 'tips', 'digest chat reminder stays light');

    assert(inQuietHours(nepalDate(21, 0)) === true, '21:00 Nepal is quiet');
    assert(inQuietHours(nepalDate(6, 59)) === true, '06:59 Nepal is quiet');
    assert(inQuietHours(nepalDate(7, 0)) === false, '07:00 Nepal is open');
    assert(inQuietHours(nepalDate(12, 0)) === false, 'midday is open');
    const morning = nextQuietEnd(nepalDate(22, 10));
    assert(inQuietHours(morning) === false, 'quiet hours end at the next morning');

    const shaped = shapePayload(
      {
        title: 'A very long notification title that should be clipped for the tray',
        body: 'This body is intentionally longer than ninety characters so the gate clips it before the phone shows it.',
        data: { type: 'price_drop', listingId: 'abc', route: 'ItemDetail', chatId: '' },
        image: 'https://kinbechapi.codersalpha.com/uploads/listings/phone.jpg',
      },
      { ...drop, itemKey: 'abc' },
      user
    );
    assert(shaped.title.length <= 40, 'title is at most 40 characters');
    assert(shaped.body.length <= 90, 'body is at most 90 characters');
    assert(shaped.data.route === 'ItemDetail' && shaped.data.listingId === 'abc', 'price drop deep-links to the item');
    assert(shaped.data.groupKey === 'abc', 'group key follows the item');
    assert(shaped.data.channelId === 'kinbech-price', 'price drop uses the price channel');
    assert(String(shaped.image).includes('w=512'), 'price drop image is a 512px thumbnail');
    assert(shaped.dataOnly === true, 'flag-on payload is a data message');

    const hidden = shapePayload(
      { title: 'Ram', body: 'Meet at New Road at 5', data: { type: 'chat', chatId: 'chat-1', route: 'Chat' } },
      { kind: 'messages', pushClass: 'essential', itemKey: 'chat-1' },
      { preferences: { lockScreenPreview: false } }
    );
    assert(hidden.body === 'New message', 'chat text stays off the lock screen by default');
    assert(!hidden.image, 'chat has no image');
    assert(hidden.data.route === 'Chat' && hidden.data.chatId === 'chat-1', 'chat deep-links to the thread');

    const noon = nepalDate(12, 0);
    const baseUser = await User.findById(user._id);
    const light = { title: 'Tip', body: 'Post one item', data: { type: 'promotion', listingId: 'tip-1' } };

    const allowed = await decidePush({ user: baseUser, options: light, now: noon });
    assert(allowed.allow === true, 'first light alert is allowed at noon');

    await PushSendLog.create({
      user: user._id,
      kind: 'tips',
      pushClass: 'light',
      itemKey: 'tip-1',
      sent: true,
      createdAt: noon,
    });
    const sameType = await decidePush({
      user: baseUser,
      options: { title: 'Another tip', body: 'Try a photo', data: { type: 'promotion', listingId: 'tip-2' } },
      now: noon,
    });
    assert(sameType.allow === false && sameType.reason === 'type_daily', 'same light type is limited to once a day');

    const collapsed = await decidePush({ user: baseUser, options: light, now: new Date(noon.getTime() + 60 * 60 * 1000) });
    assert(collapsed.collapse === true && collapsed.reason === 'collapsed', 'same item within 6 hours collapses');

    const later = await decidePush({ user: baseUser, options: light, now: new Date(noon.getTime() + 7 * 60 * 60 * 1000) });
    assert(later.allow === false && later.reason === 'type_daily', 'after 6 hours the same type is still capped for the day');

    await PushSendLog.create({ user: user._id, kind: 'shopUpdates', pushClass: 'light', itemKey: 'shop-a', sent: true });
    await PushSendLog.create({ user: user._id, kind: 'shopUpdates', pushClass: 'light', itemKey: 'shop-b', sent: true });
    // Two shop updates plus the earlier tip would be 3, but same-kind shopUpdates is already over the daily type cap.
    const third = await decidePush({
      user: baseUser,
      options: { title: 'New item', body: 'Phone', data: { type: 'showroom_new_listing', sellerId: 'shop-c' } },
      now: new Date(),
    });
    assert(third.allow === false && (third.reason === 'type_daily' || third.reason === 'daily_cap'), 'light volume stays capped');

    baseUser.preferences.notifyTips = false;
    const muted = await decidePush({ user: baseUser, options: light, now: noon });
    assert(muted.allow === false && muted.reason === 'type_off' && muted.muted, 'tips switch stops light tips');
    baseUser.preferences.notifyTips = true;
    baseUser.preferences.notifyMessages = false;
    const chatOff = await decidePush({
      user: baseUser,
      options: { title: 'Ram', body: 'Hi', data: { type: 'chat', chatId: 'chat-2' } },
      now: noon,
    });
    assert(chatOff.reason === 'type_off', 'messages switch can stop chat');
    baseUser.preferences.notifyMessages = true;

    const quietChat = await decidePush({
      user: baseUser,
      options: { title: 'Ram', body: 'Hi', data: { type: 'chat', chatId: 'chat-3' } },
      now: nepalDate(22, 0),
    });
    assert(quietChat.allow === true, 'chat still goes through quiet hours');
    const quietCall = await decidePush({
      user: baseUser,
      options: { incomingCall: true, title: 'Incoming call', body: 'Ram is calling', data: { type: 'incoming_call', chatId: 'chat-3' } },
      now: nepalDate(23, 0),
    });
    assert(quietCall.allow === true, 'calls still ring in quiet hours');
    const quietDrop = await decidePush({
      user: baseUser,
      options: { title: 'Price dropped', body: 'Now NPR 100', data: { type: 'price_drop', listingId: 'drop-1', route: 'ItemDetail' } },
      now: nepalDate(22, 0),
    });
    assert(quietDrop.hold === true && quietDrop.reason === 'quiet_hours', 'price drop waits until morning');

    const ignoreUser = await User.create({
      name: `Push Ignore ${stamp}`,
      phone: `98421${String(stamp).slice(-5)}`,
      role: 'user',
      profileComplete: true,
      googleId: `push-ignore-${stamp}`,
    });
    for (let i = 0; i < 3; i += 1) {
      await PushSendLog.create({
        user: ignoreUser._id,
        kind: 'tips',
        pushClass: 'light',
        itemKey: `ignore-${i}`,
        sent: true,
        createdAt: new Date(Date.now() - (i + 2) * 24 * 60 * 60 * 1000),
      });
    }
    const ignored = await decidePush({
      user: ignoreUser,
      options: { title: 'Tip', body: 'Hello', data: { type: 'promotion', listingId: 'ignore-next' } },
      now: noon,
    });
    assert(ignored.allow === false && ignored.reason === 'ignored', '3 ignored light alerts slow that type to weekly');
    await PushSendLog.updateOne({ user: ignoreUser._id, itemKey: 'ignore-0' }, { $set: { openedAt: new Date() } });
    const restored = await decidePush({
      user: ignoreUser,
      options: { title: 'Tip', body: 'Hello', data: { type: 'promotion', listingId: 'ignore-next' } },
      now: noon,
    });
    assert(restored.allow === true, 'opening one restores the normal light rate');

    const note = await Notification.create({
      user: user._id,
      type: 'listing',
      title: 'New item from Sharma Mobile',
      body: 'A phone was just posted.',
    });
    const previous = await PushSendLog.create({
      user: user._id,
      kind: 'shopUpdates',
      pushClass: 'light',
      itemKey: 'seller-1',
      notification: note._id,
      title: 'New item from Sharma Mobile',
      sent: true,
      groupCount: 3,
    });
    const grouped = await collapseInto(previous, {
      title: 'New item from Sharma Mobile',
      body: 'Another phone',
      data: { type: 'showroom_new_listing', shopName: 'Sharma Mobile', sellerId: 'seller-1' },
      tag: 'shop-seller-1',
    });
    assert(grouped.title === '4 new items in Sharma Mobile', 'many shop events group into one line');
    assert(itemKeyOf({ data: { type: 'showroom_new_listing', sellerId: 'seller-1', listingId: 'l9' } }) === 'seller-1', 'shop updates group by shop');
    const updated = await Notification.findById(note._id).lean();
    assert(updated.title === '4 new items in Sharma Mobile' && updated.unread === true, 'collapse updates the older in-app notification');

    await savePlatformSettings({ pushRules: { enabled: false } });
    const after = await getPlatformSettings();
    assert(after.pushRules.enabled === false, 'test leaves pushRules off');
    console.log('push rules tests passed');
  } finally {
    await PushSendLog.deleteMany({ user: { $in: [user._id] } });
    await Notification.deleteMany({ user: user._id });
    await User.deleteMany({ googleId: { $in: [`push-rules-${stamp}`, `push-ignore-${stamp}`] } });
    await PushSendLog.deleteMany({ itemKey: { $regex: '^ignore-' } });
    await savePlatformSettings({ pushRules: { enabled: before.pushRules?.enabled === true } }).catch(() => {});
    await PlatformSettings.updateOne({ key: 'platform' }, { $set: { 'pushRules.enabled': false } });
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
