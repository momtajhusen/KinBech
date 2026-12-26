/**
 * Rate-list drafts: flag off, shop required, other agent blocked, shaky rates stay empty.
 * Does not publish listings.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDb } = require('../src/config/db');
const User = require('../src/models/User');
const Shop = require('../src/models/Shop');
const Listing = require('../src/models/Listing');
const AgentProfile = require('../src/models/AgentProfile');
const ShopVisit = require('../src/models/ShopVisit');
const OnboardingEvent = require('../src/models/OnboardingEvent');
const PlatformSettings = require('../src/models/PlatformSettings');
const { signUserToken } = require('../src/utils/token');
const { getFieldAgentSettings } = require('../src/utils/fieldAgents');
const { normalizeRateListLines, normalizeRateListLine } = require('../src/utils/rateList');

const BASE = process.env.TEST_API || 'http://127.0.0.1:5001';
const stamp = Date.now();

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function setRateList(on) {
  const current = await getFieldAgentSettings();
  await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: { fieldAgents: { ...current, rateListEnabled: on } } },
    { upsert: true }
  );
}

async function main() {
  const clear = normalizeRateListLine({
    name: 'Chamal',
    rate: 200,
    rateText: '200',
    unit: 'kg',
    raw: 'Chamal 200 kg',
    check: false,
  });
  assert(clear.rate === 200 && clear.check === false, 'clear written rate stays');

  const guessed = normalizeRateListLine({
    name: 'Chamal',
    rate: 180,
    rateText: '',
    raw: 'Chamal',
    check: false,
  });
  assert(guessed.rate == null && guessed.check === true, 'rate not written on the line is dropped');

  const shaky = normalizeRateListLine({
    name: 'Dal',
    rate: 150,
    rateText: '150',
    raw: 'Dal 1?0',
    check: true,
    reason: 'Rate is smudged',
  });
  assert(shaky.rate == null && shaky.check === true, 'shaky rate stays empty');

  const many = normalizeRateListLines(Array.from({ length: 65 }, (_, index) => ({
    name: `Item ${index + 1}`,
    rate: 10,
    rateText: '10',
    raw: `Item ${index + 1} 10`,
  })));
  assert(many.lines.length === 60 && many.truncated, 'one photo keeps at most 60 lines');

  await connectDb();
  const before = await getFieldAgentSettings();
  const admin = await User.findOne({ role: 'super_admin', status: 'active' });
  assert(admin, 'Need a super_admin in the local database');

  const agentA = await User.create({
    name: `Rate Agent A ${stamp}`,
    phone: `98100${String(stamp).slice(-5)}1`,
    role: 'user',
    profileComplete: true,
    googleId: `test-rate-a-${stamp}`,
  });
  const agentB = await User.create({
    name: `Rate Agent B ${stamp}`,
    phone: `98100${String(stamp).slice(-5)}2`,
    role: 'user',
    profileComplete: true,
    googleId: `test-rate-b-${stamp}`,
  });
  const owner = await User.create({
    name: `Rate Owner ${stamp}`,
    phone: `98100${String(stamp).slice(-5)}3`,
    role: 'user',
    profileComplete: true,
    sellerTypePreference: 'shop',
    googleId: `test-rate-owner-${stamp}`,
  });
  const shop = await Shop.create({
    owner: owner._id,
    name: `Rate Kirana ${stamp}`,
    category: 'Kirana',
    logo: '/uploads/misc/logo.jpg',
    address: 'Asan, Kathmandu',
    location: 'Kathmandu',
    openingHours: '9:00 AM - 8:00 PM',
    phone: owner.phone,
  });

  const tokenA = signUserToken(agentA);
  const tokenB = signUserToken(agentB);
  const tokenAdmin = signUserToken(admin);

  try {
    await setRateList(false);
    const makeA = await api('/agents', { method: 'POST', token: tokenAdmin, body: { userId: String(agentA._id), area: 'Asan' } });
    const makeB = await api('/agents', { method: 'POST', token: tokenAdmin, body: { userId: String(agentB._id), area: 'Asan' } });
    assert(makeA.status === 201 && makeB.status === 201, 'create rate-list agents');
    const answers = [1, 0, 1, 1, 1];
    await api('/agent/training', { method: 'POST', token: tokenA, body: { answers } });
    await api('/agent/training', { method: 'POST', token: tokenB, body: { answers } });

    const visit = await api('/agent/visits', {
      method: 'POST',
      token: tokenA,
      body: { shopId: String(shop._id), startGeo: { lat: 27.7172, lng: 85.324 } },
    });
    assert(visit.status === 201, `visit starts: ${visit.data.message}`);

    const off = await api(`/agent/visits/${visit.data.visit.id}/rate-list`, {
      method: 'POST',
      token: tokenA,
      body: { photos: [{ data: 'abc', mimeType: 'image/jpeg' }] },
    });
    assert(off.status === 403 && off.data.code === 'RATE_LIST_DISABLED', 'flag off blocks rate list');

    await setRateList(true);
    const bare = await api('/agent/visits', {
      method: 'POST',
      token: tokenA,
      body: { startGeo: { lat: 27.7172, lng: 85.324 } },
    });
    const noShop = await api(`/agent/visits/${bare.data.visit.id}/rate-list`, {
      method: 'POST',
      token: tokenA,
      body: { photos: [{ data: 'abc', mimeType: 'image/jpeg' }] },
    });
    assert(noShop.status === 400 && noShop.data.code === 'SHOP_REQUIRED', 'unlinked visit cannot read a rate list');

    const stranger = await api(`/agent/visits/${visit.data.visit.id}/rate-list`, {
      method: 'POST',
      token: tokenB,
      body: { photos: [{ data: 'abc', mimeType: 'image/jpeg' }] },
    });
    assert(stranger.status === 404, 'another agent cannot read this visit');

    const listingsBefore = await Listing.countDocuments({ shopId: shop._id });
    const empty = await api(`/agent/visits/${visit.data.visit.id}/rate-list`, {
      method: 'POST',
      token: tokenA,
      body: { photos: [] },
    });
    assert(empty.status === 400, 'rate list needs a photo');
    const listingsAfter = await Listing.countDocuments({ shopId: shop._id });
    assert(listingsAfter === listingsBefore, 'rate list read does not create live listings');

    const home = await api('/agent/home', { token: tokenA });
    assert(home.data.rateListEnabled === true, 'agent home shows the rate list flag');

    console.log('rate-list checks passed');
  } finally {
    await setRateList(before.rateListEnabled === true);
    await Listing.deleteMany({ shopId: shop._id });
    await ShopVisit.deleteMany({ agent: { $in: [agentA._id, agentB._id] } });
    await OnboardingEvent.deleteMany({ by: { $in: [agentA._id, agentB._id, admin._id] } });
    await AgentProfile.deleteMany({ user: { $in: [agentA._id, agentB._id] } });
    await Shop.deleteOne({ _id: shop._id });
    await User.deleteMany({ _id: { $in: [agentA._id, agentB._id, owner._id] } });
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
