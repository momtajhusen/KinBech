/**
 * WhatsApp status poster: flag, owner and agent access, public fields only, QR URL, no-logo poster.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const sharp = require('sharp');
const { connectDb } = require('../src/config/db');
const User = require('../src/models/User');
const Shop = require('../src/models/Shop');
const Listing = require('../src/models/Listing');
const AgentProfile = require('../src/models/AgentProfile');
const ShopVisit = require('../src/models/ShopVisit');
const OnboardingEvent = require('../src/models/OnboardingEvent');
const PlatformSettings = require('../src/models/PlatformSettings');
const { signUserToken } = require('../src/utils/token');
const { getPlatformSettings } = require('../src/utils/platformSettings');
const { buildStorefrontUrl } = require('../src/utils/storefront');
const { generateStatusPoster } = require('../src/utils/statusPoster');

const BASE = process.env.TEST_API || 'http://127.0.0.1:5001';
const stamp = Date.now();

async function api(path, { method = 'GET', token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const type = res.headers.get('content-type') || '';
  if (type.includes('image/png')) {
    return { status: res.status, png: Buffer.from(await res.arrayBuffer()), url: res.headers.get('x-kinbech-storefront-url') };
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function setPoster(enabled) {
  const current = await getPlatformSettings();
  await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: { statusPoster: { ...current.statusPoster, enabled } } },
    { upsert: true }
  );
}

async function main() {
  await connectDb();
  const before = await getPlatformSettings();
  const admin = await User.findOne({ role: 'super_admin', status: 'active' });
  assert(admin, 'Need a super_admin');

  const owner = await User.create({
    name: `Poster Owner ${stamp}`,
    phone: `98300${String(stamp).slice(-5)}1`,
    role: 'user',
    profileComplete: true,
    sellerTypePreference: 'shop',
    googleId: `poster-owner-${stamp}`,
  });
  const agent = await User.create({
    name: `Poster Agent ${stamp}`,
    phone: `98300${String(stamp).slice(-5)}2`,
    role: 'user',
    profileComplete: true,
    googleId: `poster-agent-${stamp}`,
  });
  const other = await User.create({
    name: `Poster Other ${stamp}`,
    phone: `98300${String(stamp).slice(-5)}3`,
    role: 'user',
    profileComplete: true,
    googleId: `poster-other-${stamp}`,
  });
  const shop = await Shop.create({
    owner: owner._id,
    name: `Poster Kirana ${stamp}`,
    category: 'Kirana',
    logo: '',
    address: 'Asan, Kathmandu',
    location: 'Kathmandu',
    openingHours: '9-8',
    phone: owner.phone,
    whatsapp: owner.phone,
  });
  await Listing.create({
    seller: owner._id,
    sellerType: 'shop',
    shopId: shop._id,
    title: 'Chamal',
    price: 200,
    category: 'Kirana',
    photos: [],
    status: 'active',
  });

  const tokenOwner = signUserToken(owner);
  const tokenAgent = signUserToken(agent);
  const tokenOther = signUserToken(other);
  const tokenAdmin = signUserToken(admin);

  try {
    await setPoster(false);
    const made = await fetch(`${BASE}/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAdmin}` },
      body: JSON.stringify({ userId: String(agent._id), area: 'Asan' }),
    });
    assert(made.status === 201, 'create poster agent');
    await fetch(`${BASE}/agent/training`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAgent}` },
      body: JSON.stringify({ answers: [1, 0, 1, 1, 1] }),
    });
    await fetch(`${BASE}/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAdmin}` },
      body: JSON.stringify({ userId: String(other._id), area: 'Asan' }),
    });
    await fetch(`${BASE}/agent/training`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOther}` },
      body: JSON.stringify({ answers: [1, 0, 1, 1, 1] }),
    });

    const off = await api('/shops/mine/status-poster.png', { token: tokenOwner });
    assert(off.status === 403, 'flag off blocks seller poster');

    await setPoster(true);
    const poster = await api('/shops/mine/status-poster.png?template=clean&lang=ne', { token: tokenOwner });
    assert(poster.status === 200 && poster.png?.length > 1000, 'seller poster downloads');
    const meta = await sharp(poster.png).metadata();
    assert(meta.width === 1080 && meta.height === 1920, `poster size ${meta.width}x${meta.height}`);
    assert(poster.url === buildStorefrontUrl(shop._id), 'poster uses the existing storefront URL');

    const local = await generateStatusPoster({ shop, template: 'market', lang: 'hi', itemCount: 3 });
    assert(local.png.length > 1000, 'poster still builds without a logo');

    const visitRes = await fetch(`${BASE}/agent/visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAgent}` },
      body: JSON.stringify({ shopId: String(shop._id), startGeo: { lat: 27.7172, lng: 85.324 } }),
    });
    const visit = await visitRes.json();
    assert(visitRes.status === 201, 'agent visit starts');
    const agentPoster = await api(`/agent/visits/${visit.visit.id}/status-poster.png?lang=en`, { token: tokenAgent });
    assert(agentPoster.status === 200, 'agent can make the linked shop poster');
    const stranger = await api(`/agent/visits/${visit.visit.id}/status-poster.png`, { token: tokenOther });
    assert(stranger.status === 404, 'another agent cannot make this poster');

    const bareRes = await fetch(`${BASE}/agent/visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAgent}` },
      body: JSON.stringify({ startGeo: { lat: 27.7172, lng: 85.324 } }),
    });
    const bare = await bareRes.json();
    const noShop = await api(`/agent/visits/${bare.visit.id}/status-poster.png`, { token: tokenAgent });
    assert(noShop.status === 400, 'unlinked visit cannot make a poster');

    console.log('status-poster checks passed');
  } finally {
    await setPoster(before.statusPoster?.enabled === true);
    await Listing.deleteMany({ shopId: shop._id });
    await ShopVisit.deleteMany({ agent: { $in: [agent._id, other._id] } });
    await OnboardingEvent.deleteMany({ by: { $in: [agent._id, other._id, admin._id] } });
    await AgentProfile.deleteMany({ user: { $in: [agent._id, other._id] } });
    await Shop.deleteOne({ _id: shop._id });
    await User.deleteMany({ _id: { $in: [owner._id, agent._id, other._id] } });
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
