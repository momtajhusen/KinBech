/**
 * Local check of field-agent isolation, walk-in visits, item-count raw status, and claim.
 * Creates throwaway users and deletes them after.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDb } = require('../src/config/db');
const User = require('../src/models/User');
const Shop = require('../src/models/Shop');
const Listing = require('../src/models/Listing');
const AgentProfile = require('../src/models/AgentProfile');
const MarketTarget = require('../src/models/MarketTarget');
const ShopVisit = require('../src/models/ShopVisit');
const OnboardingEvent = require('../src/models/OnboardingEvent');
const AgentAssignment = require('../src/models/AgentAssignment');
const { signUserToken } = require('../src/utils/token');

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

async function main() {
  await connectDb();
  const admin = await User.findOne({ role: 'super_admin', status: 'active' });
  assert(admin, 'Need a super_admin in the local database');

  const agentA = await User.create({
    name: `Agent A ${stamp}`,
    phone: `98000${String(stamp).slice(-5)}1`,
    role: 'user',
    profileComplete: true,
    googleId: `test-agent-a-${stamp}`,
  });
  const agentB = await User.create({
    name: `Agent B ${stamp}`,
    phone: `98000${String(stamp).slice(-5)}2`,
    role: 'user',
    profileComplete: true,
    googleId: `test-agent-b-${stamp}`,
  });
  const owner = await User.create({
    name: `Shop Owner ${stamp}`,
    phone: `98000${String(stamp).slice(-5)}3`,
    role: 'user',
    profileComplete: true,
    sellerTypePreference: 'shop',
    googleId: `test-owner-${stamp}`,
  });
  const shop = await Shop.create({
    owner: owner._id,
    name: `Test Kirana ${stamp}`,
    category: 'Kirana',
    logo: '/uploads/misc/logo.jpg',
    address: 'Asan, Kathmandu',
    location: 'Kathmandu',
    openingHours: '9:00 AM - 8:00 PM',
    phone: owner.phone,
    coordinates: { lat: 27.7172, lng: 85.324 },
  });

  const tokenA = signUserToken(agentA);
  const tokenB = signUserToken(agentB);
  const tokenAdmin = signUserToken(admin);
  const created = { users: [agentA._id, agentB._id, owner._id], shop: shop._id };

  try {
    const makeA = await api('/agents', { method: 'POST', token: tokenAdmin, body: { userId: String(agentA._id), area: 'Asan' } });
    assert(makeA.status === 201, `create agent A: ${makeA.status} ${makeA.data.message}`);
    const makeB = await api('/agents', { method: 'POST', token: tokenAdmin, body: { userId: String(agentB._id), area: 'Indra' } });
    assert(makeB.status === 201, `create agent B: ${makeB.status} ${makeB.data.message}`);

    const meA = await api('/auth/me', { token: tokenA });
    assert(meA.data.user?.fieldAgent?.active, 'agent A should see fieldAgent on /auth/me');

    const homeBfirst = await api('/agent/home', { token: tokenB });
    assert(homeBfirst.status === 200, 'agent B home');

    const walk = await api('/agent/targets', {
      method: 'POST',
      token: tokenA,
      body: { name: shop.name, category: 'Kirana', area: 'Asan', phone: owner.phone },
    });
    assert(walk.status === 201, `walk-in: ${walk.data.message}`);
    const targetId = walk.data.target.id;

    const peekB = await api('/agent/targets', { token: tokenB });
    assert(!(peekB.data.targets || []).some((row) => row.id === targetId), 'agent B must not see agent A walk-in');

    const started = await api('/agent/visits', {
      method: 'POST',
      token: tokenA,
      body: { targetId, shopId: String(shop._id), startGeo: { lat: 27.7172, lng: 85.324 } },
    });
    assert(started.status === 201, `start visit: ${started.data.message}`);
    const visitId = started.data.visit.id;

    const steal = await api(`/agent/visits/${visitId}`, { token: tokenB });
    assert(steal.status === 404, 'agent B cannot open agent A visit');

    await api(`/agent/visits/${visitId}`, {
      method: 'PATCH',
      token: tokenA,
      body: {
        shopId: String(shop._id),
        consent: true,
        shopkeeperName: 'Ram Dai',
        shopkeeperPhone: owner.phone,
        interest: 'hot',
        techComfort: 'easy',
        firstReaction: 'Theek hai',
        nextVisitAt: '2027-01-10',
        outcome: 'onboarded',
      },
    });

    const photoSteps = ['qr_banner', 'qr_checkin', 'photo_with_owner'];
    for (const key of ['consent', 'self_test', 'parchi', 'training', 'test_chat', 'whatsapp_group']) {
      const step = await api(`/agent/visits/${visitId}/steps/${key}`, { method: 'PATCH', token: tokenA, body: { done: true } });
      assert(step.status === 200, `step ${key}: ${step.data.message}`);
    }
    for (const key of photoSteps) {
      const step = await api(`/agent/visits/${visitId}/steps/${key}`, {
        method: 'PATCH',
        token: tokenA,
        body: { done: true, photoUrl: '/uploads/misc/proof.jpg' },
      });
      assert(step.status === 200, `photo step ${key}: ${step.data.message}`);
    }

    const submitted = await api(`/agent/visits/${visitId}/submit`, {
      method: 'POST',
      token: tokenA,
      body: {
        endGeo: { lat: 27.7172, lng: 85.324 },
        outcome: 'onboarded',
        interest: 'hot',
        techComfort: 'easy',
        firstReaction: 'Theek hai',
        nextVisitAt: '2027-01-10',
        consent: true,
        shopkeeperName: 'Ram Dai',
        shopkeeperPhone: owner.phone,
      },
    });
    assert(submitted.status === 200, `submit: ${submitted.status} ${submitted.data.message} ${JSON.stringify(submitted.data.missing || [])}`);

    const shopAfter = await Shop.findById(shop._id).lean();
    assert(String(shopAfter.onboardedBy) === String(agentA._id), 'onboardedBy is agent A');
    assert(shopAfter.onboardingStatus === 'raw', `under 20 items must stay raw, got ${shopAfter.onboardingStatus} count wait`);

    const listings = [];
    for (let i = 0; i < 20; i += 1) {
      listings.push({
        seller: owner._id,
        sellerType: 'shop',
        shopId: shop._id,
        title: `Item ${i + 1}`,
        price: 100 + i,
        category: 'Kirana',
        status: 'active',
      });
    }
    await Listing.insertMany(listings);

    const visit2 = await api('/agent/visits', {
      method: 'POST',
      token: tokenA,
      body: { targetId, shopId: String(shop._id), startGeo: { lat: 27.72, lng: 85.33 } },
    });
    assert(visit2.status === 201, 'second visit starts');
    const visit2Id = visit2.data.visit.id;
    await api(`/agent/visits/${visit2Id}`, {
      method: 'PATCH',
      token: tokenA,
      body: {
        consent: true,
        shopkeeperName: 'Ram Dai',
        shopkeeperPhone: owner.phone,
        interest: 'hot',
        techComfort: 'easy',
        firstReaction: 'Theek hai',
        nextVisitAt: '2027-01-20',
      },
    });
    for (const key of ['consent', 'self_test', 'training']) {
      await api(`/agent/visits/${visit2Id}/steps/${key}`, { method: 'PATCH', token: tokenA, body: { done: true } });
    }
    for (const key of photoSteps) {
      await api(`/agent/visits/${visit2Id}/steps/${key}`, {
        method: 'PATCH',
        token: tokenA,
        body: { done: true, photoUrl: '/uploads/misc/proof.jpg' },
      });
    }
    const submitted2 = await api(`/agent/visits/${visit2Id}/submit`, {
      method: 'POST',
      token: tokenA,
      body: {
        endGeo: { lat: 27.8, lng: 85.4 },
        outcome: 'onboarded',
        interest: 'hot',
        techComfort: 'easy',
        firstReaction: 'Theek hai',
        nextVisitAt: '2027-01-20',
        consent: true,
        shopkeeperName: 'Ram Dai',
        shopkeeperPhone: owner.phone,
      },
    });
    assert(submitted2.status === 200, `second submit: ${submitted2.data.message}`);
    const shopComplete = await Shop.findById(shop._id).lean();
    assert(shopComplete.onboardingStatus === 'complete', `20 items should complete, got ${shopComplete.onboardingStatus}`);
    assert(String(shopComplete.onboardedBy) === String(agentA._id), 'onboardedBy stays agent A');
    assert(submitted2.data.gpsFar === true, 'far GPS should flag, not block');

    const openTarget = await api('/admin/market-targets', {
      method: 'POST',
      token: tokenAdmin,
      body: { name: `Open shop ${stamp}`, category: 'Kirana', area: 'Asan' },
    });
    assert(openTarget.status === 201, `open target: ${openTarget.data.message}`);
    const claim = await api(`/agent/targets/${openTarget.data.target.id}/claim`, { method: 'POST', token: tokenB });
    assert(claim.status === 200, `claim: ${claim.data.message}`);
    const aSees = await api('/agent/targets', { token: tokenA });
    const claimed = (aSees.data.targets || []).find((row) => row.id === openTarget.data.target.id);
    assert(!claimed || claimed.assignedTo === String(agentB._id), 'claimed target stays with B');
    const stealClaim = await api(`/agent/targets/${openTarget.data.target.id}/claim`, { method: 'POST', token: tokenA });
    assert(stealClaim.status === 403, 'agent A cannot take B claimed target');

    const assigned = await api('/admin/market-targets', {
      method: 'POST',
      token: tokenAdmin,
      body: { name: `Assigned ${stamp}`, category: 'Kirana', area: 'Asan', assignedTo: String(agentA._id) },
    });
    const aTargets = await api('/agent/targets', { token: tokenA });
    assert((aTargets.data.targets || []).some((row) => row.id === assigned.data.target.id), 'assigned target visible to A');
    const bTargets = await api('/agent/targets', { token: tokenB });
    assert(!(bTargets.data.targets || []).some((row) => row.id === assigned.data.target.id), 'assigned target hidden from B');

    const adminVisit = await api(`/admin/visits/${visitId}`, { token: tokenAdmin });
    assert(adminVisit.status === 200, 'admin can open visit');
    assert((adminVisit.data.visit.steps || []).length >= 10, 'admin sees steps');
    assert(adminVisit.data.visit.startGeo?.lat, 'admin sees GPS');
    assert(adminVisit.data.visit.shopkeeperPhone, 'admin sees shopkeeper phone');

    console.log('field-agent checks passed');
  } finally {
    await Listing.deleteMany({ shopId: shop._id });
    await ShopVisit.deleteMany({ agent: { $in: [agentA._id, agentB._id] } });
    await MarketTarget.deleteMany({ $or: [{ createdBy: { $in: [agentA._id, admin._id] } }, { assignedTo: { $in: [agentA._id, agentB._id] } }] });
    await OnboardingEvent.deleteMany({ $or: [{ by: { $in: [agentA._id, agentB._id, admin._id] } }, { shop: shop._id }] });
    await AgentAssignment.deleteMany({ agent: { $in: [agentA._id, agentB._id] } });
    await AgentProfile.deleteMany({ user: { $in: [agentA._id, agentB._id] } });
    await Shop.deleteOne({ _id: shop._id });
    await User.deleteMany({ _id: { $in: created.users } });
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
