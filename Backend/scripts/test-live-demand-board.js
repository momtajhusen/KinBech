/**
 * Live demand features 3 and 4: nearest GREEN alerts, limits, mute, store board privacy, come-over reply.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDb } = require('../src/config/db');
const User = require('../src/models/User');
const Shop = require('../src/models/Shop');
const Listing = require('../src/models/Listing');
const DemandEvent = require('../src/models/DemandEvent');
const DemandMatch = require('../src/models/DemandMatch');
const DemandNotify = require('../src/models/DemandNotify');
const DemandReply = require('../src/models/DemandReply');
const Notification = require('../src/models/Notification');
const PlatformSettings = require('../src/models/PlatformSettings');
const { signUserToken } = require('../src/utils/token');
const { getPlatformSettings } = require('../src/utils/platformSettings');
const { demandAlertText } = require('../src/utils/demandNotify');

const BASE = process.env.TEST_API || 'http://127.0.0.1:5001';
const stamp = Date.now();
const HERE = { lat: 27.717245, lng: 85.324012 };

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function hidesBuyer(payload, buyer) {
  const text = JSON.stringify(payload);
  return !text.includes(String(buyer._id))
    && !text.includes(buyer.phone)
    && !text.includes(buyer.name)
    && !text.includes('27.717245')
    && !text.includes('"buyer"')
    && !text.includes('"approxLat"');
}

async function makeOwner(index) {
  return User.create({
    name: `Board Owner ${stamp} ${index}`,
    phone: `98620${String(stamp).slice(-4)}${index}`,
    role: 'user',
    profileComplete: true,
    sellerTypePreference: 'shop',
    googleId: `board-owner-${stamp}-${index}`,
  });
}

async function makeShop(owner, name, lat) {
  return Shop.create({
    owner: owner._id,
    name,
    category: 'Electronics',
    logo: '',
    address: 'Kathmandu',
    location: 'Kathmandu',
    openingHours: '9-8',
    phone: owner.phone,
    whatsapp: owner.phone,
    coordinates: { lat, lng: 85.324 },
    status: 'active',
  });
}

async function makeListing(owner, shop, title, price) {
  return Listing.create({
    seller: owner._id,
    sellerType: 'shop',
    shopId: shop._id,
    title,
    price,
    category: 'Electronics',
    stock: 2,
    photos: [],
    status: 'active',
    coordinates: shop.coordinates,
  });
}

async function main() {
  await connectDb();
  const before = await getPlatformSettings();
  const buyer = await User.create({
    name: `Board Buyer ${stamp}`,
    phone: `98610${String(stamp).slice(-5)}`,
    role: 'user',
    profileComplete: true,
    googleId: `board-buyer-${stamp}`,
  });
  const owners = [];
  for (let i = 0; i < 6; i += 1) owners.push(await makeOwner(i));

  const greens = [];
  for (let i = 0; i < 4; i += 1) {
    const shop = await makeShop(owners[i], `Green ${stamp} ${i}`, 27.7172 + i * 0.002);
    await makeListing(owners[i], shop, 'Type-C charger', 400 + i);
    greens.push(shop);
  }
  const yellowShop = await makeShop(owners[4], `Yellow ${stamp}`, 27.718);
  await makeListing(owners[4], yellowShop, 'USB charger', 280);
  const redShop = await makeShop(owners[5], `Red ${stamp}`, 27.7168);
  await makeListing(owners[5], redShop, 'Laptop bag', 900);

  const buyerToken = signUserToken(buyer);
  const ownerTokens = owners.map((owner) => signUserToken(owner));
  const shopIds = [...greens, yellowShop, redShop].map((shop) => shop._id);
  const userIds = [buyer._id, ...owners.map((owner) => owner._id)];

  try {
    assert(
      demandAlertText('Type-C charger', 1.2) === 'Someone about 1 km away is looking for a Type-C charger.',
      'alert text uses the approximate distance'
    );

    await PlatformSettings.findOneAndUpdate(
      { key: 'platform' },
      { $set: { liveDemand: { enabled: true, radiusKm: 5, notifyCount: 3, cooldownMinutes: 30, dailyLimit: 10 } } },
      { upsert: true }
    );

    const posted = await api('/listings/demand', {
      method: 'POST',
      token: buyerToken,
      body: { q: 'Type-C charger', category: 'Electronics', lat: HERE.lat, lng: HERE.lng },
    });
    assert(posted.data.recorded === true, 'demand event recorded');

    const notes = await Notification.find({ user: { $in: owners.map((owner) => owner._id) }, title: 'Nearby demand' }).lean();
    const notified = new Set(notes.map((note) => String(note.user)));
    assert(notes.length === 3, 'only the 3 nearest green stores are notified');
    assert(notified.has(String(owners[0]._id)) && notified.has(String(owners[1]._id)) && notified.has(String(owners[2]._id)), 'nearest three green owners notified');
    assert(!notified.has(String(owners[3]._id)), 'fourth green store is not notified');
    assert(notes.every((note) => note.body.includes('looking for a Type-C charger')), 'notification names the item');
    assert(notes.every((note) => hidesBuyer(note, buyer)), 'store notification hides buyer identity');

    const greenBoard = await api('/shops/mine/demand', { token: ownerTokens[0] });
    assert(greenBoard.status === 200 && greenBoard.data.enabled === true, 'green store can open the board');
    assert(hidesBuyer(greenBoard.data, buyer), 'store board hides buyer identity and exact location');
    const greenCard = (greenBoard.data.cards || []).find((card) => card.query === 'Type-C charger' && card.color === 'green');
    assert(greenCard && greenCard.label === 'In stock', 'green card has a text label');
    assert(greenCard.distanceLabel && greenCard.category === 'Electronics', 'green card shows category and distance');

    const redBoard = await api('/shops/mine/demand', { token: ownerTokens[5] });
    const redCard = (redBoard.data.cards || []).find((card) => card.color === 'red');
    assert(redCard && redCard.label === 'Not in shop', 'red card has a text label');
    assert(redCard.weeklyCount >= 1, 'red card shows real weekly search count');
    assert(hidesBuyer(redBoard.data, buyer), 'red board hides buyer identity');

    const yellowBoard = await api('/shops/mine/demand', { token: ownerTokens[4] });
    const yellowCard = (yellowBoard.data.cards || []).find((card) => card.color === 'yellow');
    assert(yellowCard && yellowCard.label === 'Similar item', 'yellow card has a text label');

    const reply = await api(`/shops/mine/demand/${greenCard.id}/come-over`, { method: 'POST', token: ownerTokens[0] });
    assert(reply.status === 200 && reply.data.replied === true, 'green store can say come over');
    const buyerNote = await Notification.findOne({ user: buyer._id, title: 'A store replied' }).lean();
    assert(buyerNote, 'buyer receives the store reply');
    assert(buyerNote.params?.shopName && buyerNote.params?.itemTitle && buyerNote.params?.price != null && buyerNote.params?.distanceLabel, 'buyer sees store, item, price, and distance');
    assert(!JSON.stringify(buyerNote.params).includes(String(buyer._id)), 'buyer reply does not echo the buyer id');

    const redReply = await api(`/shops/mine/demand/${redCard.id}/come-over`, { method: 'POST', token: ownerTokens[5] });
    assert(redReply.status === 404, 'red cards cannot send come over');

    await api('/shops/mine/demand-mute', { method: 'PUT', token: ownerTokens[1], body: { muted: true } });
    await DemandNotify.deleteMany({ shop: greens[1]._id });
    const mutedBuyer = await User.create({
      name: `Muted Buyer ${stamp}`,
      phone: `98611${String(stamp).slice(-5)}`,
      role: 'user',
      profileComplete: true,
      googleId: `muted-buyer-${stamp}`,
    });
    userIds.push(mutedBuyer._id);
    await api('/listings/demand', {
      method: 'POST',
      token: signUserToken(mutedBuyer),
      body: { q: 'Type-C charger', category: 'Electronics', lat: HERE.lat, lng: HERE.lng },
    });
    const mutedNotes = await Notification.countDocuments({ user: owners[1]._id, title: 'Nearby demand' });
    assert(mutedNotes === 1, 'muted store does not get a second demand alert');
    const cooled = await Notification.countDocuments({ user: owners[0]._id, title: 'Nearby demand' });
    assert(cooled === 1, 'cooldown stops another demand alert to the same store');

    await PlatformSettings.findOneAndUpdate(
      { key: 'platform' },
      { $set: { liveDemand: { enabled: true, radiusKm: 5, notifyCount: 3, cooldownMinutes: 30, dailyLimit: 1 } } }
    );
    const limitBuyer = await User.create({
      name: `Limit Buyer ${stamp}`,
      phone: `98612${String(stamp).slice(-5)}`,
      role: 'user',
      profileComplete: true,
      googleId: `limit-buyer-${stamp}`,
    });
    userIds.push(limitBuyer._id);
    const beforeLimit = await Notification.countDocuments({ user: owners[0]._id, title: 'Nearby demand' });
    await api('/listings/demand', {
      method: 'POST',
      token: signUserToken(limitBuyer),
      body: { q: 'Type-C charger', category: 'Electronics', lat: HERE.lat, lng: HERE.lng },
    });
    const afterLimit = await Notification.countDocuments({ user: owners[0]._id, title: 'Nearby demand' });
    assert(afterLimit === beforeLimit, 'daily limit stops another demand alert');

    console.log('live-demand board checks passed');
  } finally {
    await PlatformSettings.findOneAndUpdate(
      { key: 'platform' },
      { $set: { liveDemand: before.liveDemand || { enabled: false } } },
      { upsert: true }
    );
    const events = await DemandEvent.find({ buyer: { $in: userIds } }).select('_id').lean();
    const eventIds = events.map((row) => row._id);
    await DemandReply.deleteMany({ event: { $in: eventIds } });
    await DemandNotify.deleteMany({ event: { $in: eventIds } });
    await DemandMatch.deleteMany({ event: { $in: eventIds } });
    await DemandEvent.deleteMany({ buyer: { $in: userIds } });
    await Notification.deleteMany({ user: { $in: userIds } });
    await Listing.deleteMany({ shopId: { $in: shopIds } });
    await Shop.deleteMany({ _id: { $in: shopIds } });
    await User.deleteMany({ _id: { $in: userIds } });
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
