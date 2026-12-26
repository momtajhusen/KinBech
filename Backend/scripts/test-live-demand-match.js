/**
 * Live demand feature 2: GREEN / YELLOW / RED matching inside the configured radius.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDb } = require('../src/config/db');
const User = require('../src/models/User');
const Shop = require('../src/models/Shop');
const Listing = require('../src/models/Listing');
const DemandEvent = require('../src/models/DemandEvent');
const DemandMatch = require('../src/models/DemandMatch');
const PlatformSettings = require('../src/models/PlatformSettings');
const { signUserToken } = require('../src/utils/token');
const { getPlatformSettings } = require('../src/utils/platformSettings');
const { classifyShopListings } = require('../src/utils/demandMatch');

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

async function makeShop(owner, name, coords) {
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
    coordinates: coords,
    status: 'active',
  });
}

async function makeListing(owner, shop, title, extra = {}) {
  return Listing.create({
    seller: owner._id,
    sellerType: 'shop',
    shopId: shop._id,
    title,
    price: extra.price || 500,
    category: extra.category || 'Electronics',
    stock: extra.stock == null ? 2 : extra.stock,
    photos: [],
    status: 'active',
    coordinates: shop.coordinates,
    searchWords: extra.searchWords || [],
  });
}

async function main() {
  await connectDb();
  const before = await getPlatformSettings();
  const buyer = await User.create({
    name: `Match Buyer ${stamp}`,
    phone: `98510${String(stamp).slice(-5)}`,
    role: 'user',
    profileComplete: true,
    googleId: `match-buyer-${stamp}`,
  });
  const owners = [];
  for (let i = 0; i < 5; i += 1) {
    owners.push(await User.create({
      name: `Match Owner ${stamp} ${i}`,
      phone: `98511${String(stamp).slice(-4)}${i}`,
      role: 'user',
      profileComplete: true,
      sellerTypePreference: 'shop',
      googleId: `match-owner-${stamp}-${i}`,
    }));
  }

  const greenShop = await makeShop(owners[0], `Green ${stamp}`, { lat: 27.718, lng: 85.324 });
  const yellowShop = await makeShop(owners[1], `Yellow ${stamp}`, { lat: 27.719, lng: 85.325 });
  const redShop = await makeShop(owners[2], `Red ${stamp}`, { lat: 27.716, lng: 85.323 });
  const farShop = await makeShop(owners[3], `Far ${stamp}`, { lat: 27.95, lng: 85.324 });
  const emptyShop = await makeShop(owners[4], `Empty stock ${stamp}`, { lat: 27.7175, lng: 85.3245 });

  await makeListing(owners[0], greenShop, 'Type-C charger', { price: 450 });
  await makeListing(owners[1], yellowShop, 'USB charger', { price: 300 });
  await makeListing(owners[2], redShop, 'Laptop bag', { price: 1200 });
  await makeListing(owners[3], farShop, 'Type-C charger', { price: 400 });
  await makeListing(owners[4], emptyShop, 'Type-C charger', { price: 420, stock: 0 });
  await makeListing(owners[4], emptyShop, 'Phone case', { price: 200 });

  const token = signUserToken(buyer);
  const shopIds = [greenShop, yellowShop, redShop, farShop, emptyShop].map((shop) => shop._id);

  try {
    const unitGreen = classifyShopListings(
      [{ status: 'active', stock: 2, title: 'Type-C charger', category: 'Electronics', searchWords: [] }],
      'Type-C charger',
      'Electronics'
    );
    const unitYellow = classifyShopListings(
      [{ status: 'active', stock: 1, title: 'USB charger', category: 'Electronics', searchWords: [] }],
      'Type-C charger',
      'Electronics'
    );
    const unitRed = classifyShopListings(
      [{ status: 'active', stock: 3, title: 'Laptop bag', category: 'Electronics', searchWords: [] }],
      'Type-C charger',
      'Electronics'
    );
    assert(unitGreen?.color === 'green', 'in-stock item is green');
    assert(unitYellow?.color === 'yellow', 'similar in-category item is yellow');
    assert(unitRed?.color === 'red', 'same category without the item is red');

    await PlatformSettings.findOneAndUpdate(
      { key: 'platform' },
      { $set: { liveDemand: { ...before.liveDemand, enabled: true, radiusKm: 5 } } },
      { upsert: true }
    );

    const posted = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: 'Type-C charger', category: 'Electronics', lat: HERE.lat, lng: HERE.lng },
    });
    assert(posted.status === 200 && posted.data.recorded === true, 'demand event is stored before matching');
    assert(!posted.data.matches && !posted.data.buyer, 'buyer response does not include store matches or buyer id');

    const event = await DemandEvent.findOne({ buyer: buyer._id, queryKey: 'type-c charger' }).lean();
    assert(event, 'event exists for match lookup');
    const matches = await DemandMatch.find({ event: event._id }).lean();
    const byShop = Object.fromEntries(matches.map((row) => [String(row.shop), row]));

    assert(byShop[String(greenShop._id)]?.color === 'green', 'nearby in-stock store is green');
    assert(byShop[String(yellowShop._id)]?.color === 'yellow', 'nearby similar store is yellow');
    assert(byShop[String(redShop._id)]?.color === 'red', 'nearby category store without the item is red');
    assert(!byShop[String(farShop._id)], 'store outside the radius is not matched');
    assert(byShop[String(emptyShop._id)]?.color === 'red', 'out-of-stock exact item is not green');
    assert(byShop[String(greenShop._id)].distanceKm < 5, 'green match stores distance inside the radius');
    assert(byShop[String(greenShop._id)].itemTitle === 'Type-C charger', 'green match keeps the store item title');
    assert(byShop[String(greenShop._id)].itemPrice === 450, 'green match keeps the store item price');

    assert(!matches.some((row) => row.buyer || row.phone || row.approxLat), 'match rows have no buyer identity fields');

    console.log('live-demand match checks passed');
  } finally {
    await PlatformSettings.findOneAndUpdate(
      { key: 'platform' },
      { $set: { liveDemand: before.liveDemand || { enabled: false } } },
      { upsert: true }
    );
    const events = await DemandEvent.find({ buyer: buyer._id }).select('_id').lean();
    await DemandMatch.deleteMany({ event: { $in: events.map((row) => row._id) } });
    await DemandEvent.deleteMany({ buyer: buyer._id });
    await Listing.deleteMany({ shopId: { $in: shopIds } });
    await Shop.deleteMany({ _id: { $in: shopIds } });
    await User.deleteMany({ _id: { $in: [buyer._id, ...owners.map((owner) => owner._id)] } });
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
