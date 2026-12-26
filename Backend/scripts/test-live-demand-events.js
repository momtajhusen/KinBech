/**
 * Live demand feature 1: submitted searches only, 24-hour repeat, privacy skip, flag default off.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDb } = require('../src/config/db');
const User = require('../src/models/User');
const DemandEvent = require('../src/models/DemandEvent');
const RestrictedKeyword = require('../src/models/RestrictedKeyword');
const PlatformSettings = require('../src/models/PlatformSettings');
const { signUserToken } = require('../src/utils/token');
const { getPlatformSettings, savePlatformSettings } = require('../src/utils/platformSettings');
const { presentLiveDemand, approximateCoord } = require('../src/utils/liveDemand');
const { invalidateKeywordCache } = require('../src/utils/listingModeration');

const BASE = process.env.TEST_API || 'http://127.0.0.1:5001';
const stamp = Date.now();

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

async function setDemand(liveDemand) {
  await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: { liveDemand } },
    { upsert: true }
  );
}

async function main() {
  await connectDb();
  const before = await getPlatformSettings();
  const buyer = await User.create({
    name: `Demand Buyer ${stamp}`,
    phone: `98410${String(stamp).slice(-5)}`,
    role: 'user',
    profileComplete: true,
    googleId: `demand-buyer-${stamp}`,
  });
  const token = signUserToken(buyer);
  const keyword = `demandblock${stamp}`;
  await RestrictedKeyword.create({
    keyword,
    matchFields: ['title'],
    surfaces: ['listing'],
    matchMode: 'contains',
    severity: 'block',
    isActive: true,
  });
  invalidateKeywordCache();

  try {
    assert(presentLiveDemand({}).enabled === false, 'missing live demand settings stay off');
    assert(presentLiveDemand({}).notifyCount === 3, 'nearest green notify count defaults to 3');
    assert(approximateCoord(27.717245) === 27.72, 'location rounds to about 1 km');

    await setDemand({ ...before.liveDemand, enabled: false });
    const off = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: 'Type-C charger', category: 'Electronics', lat: 27.717245, lng: 85.324012 },
    });
    assert(off.status === 200 && off.data.recorded === false && off.data.reason === 'off', 'flag off stores nothing');
    assert(await DemandEvent.countDocuments({ buyer: buyer._id }) === 0, 'flag off leaves no demand event');

    await setDemand({ ...before.liveDemand, enabled: true });
    const guest = await api('/listings/demand', {
      method: 'POST',
      body: { q: 'Type-C charger', lat: 27.717245, lng: 85.324012 },
    });
    assert(guest.status === 401, 'guest search does not create demand');

    const searched = await api(`/listings/search?q=${encodeURIComponent('Type-C charger')}&lat=27.717245&lng=85.324012`, { token });
    assert(searched.status === 200, 'listing search still works');
    assert(await DemandEvent.countDocuments({ buyer: buyer._id }) === 0, 'typing or listing search does not create demand');

    const first = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: '  Type-C   charger ', category: 'Electronics', lat: 27.717245, lng: 85.324012 },
    });
    assert(first.status === 200 && first.data.recorded === true, 'submitted search is stored');
    assert(!('buyer' in first.data) && !('lat' in first.data) && !('phone' in first.data), 'demand response hides buyer identity and exact location');

    const saved = await DemandEvent.findOne({ buyer: buyer._id, queryKey: 'type-c charger' }).lean();
    assert(saved, 'normalized query is stored');
    assert(saved.query === 'Type-C charger', 'stored query is cleaned');
    assert(saved.category === 'Electronics', 'category is stored');
    assert(saved.approxLat === 27.72 && saved.approxLng === 85.32, 'only approximate location is stored');
    assert(saved.approxLat !== 27.717245 && saved.approxLng !== 85.324012, 'exact coordinates are not stored');

    const repeat = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: 'type-c charger', category: 'Electronics', lat: 27.71, lng: 85.32 },
    });
    assert(repeat.data.recorded === false && repeat.data.reason === 'duplicate', 'same buyer and item count once in 24 hours');
    assert(await DemandEvent.countDocuments({ buyer: buyer._id, queryKey: 'type-c charger' }) === 1, 'repeat does not add a second event');

    const other = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: 'USB cable', category: 'Electronics', lat: 27.717245, lng: 85.324012 },
    });
    assert(other.data.recorded === true, 'a different item is a new demand event');

    const phone = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: 'call 9841234567 charger', category: 'Electronics' },
    });
    assert(phone.data.recorded === false && phone.data.reason === 'private', 'phone numbers are not stored');

    const email = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: 'charger buyer@example.com', category: 'Electronics' },
    });
    assert(email.data.recorded === false && email.data.reason === 'private', 'email addresses are not stored');

    const blocked = await api('/listings/demand', {
      method: 'POST',
      token,
      body: { q: `need ${keyword}`, category: 'Electronics' },
    });
    assert(blocked.data.recorded === false && blocked.data.reason === 'private', 'prohibited queries are not stored');
    assert(await DemandEvent.countDocuments({ buyer: buyer._id, queryKey: { $in: ['call 9841234567 charger', 'charger buyer@example.com', `need ${keyword}`] } }) === 0, 'private queries leave no event');

    const settings = await getPlatformSettings();
    assert(settings.liveDemand.enabled === true, 'admin settings can turn live demand on for the check');
    await savePlatformSettings({ liveDemand: { enabled: false } });
    const restored = await getPlatformSettings();
    assert(restored.liveDemand.enabled === false, 'live demand can be switched back off');

    console.log('live-demand event checks passed');
  } finally {
    await setDemand(before.liveDemand || { enabled: false });
    await DemandEvent.deleteMany({ buyer: buyer._id });
    await RestrictedKeyword.deleteOne({ keyword });
    invalidateKeywordCache();
    await User.deleteOne({ _id: buyer._id });
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
