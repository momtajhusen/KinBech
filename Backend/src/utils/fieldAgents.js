const PlatformSettings = require('../models/PlatformSettings');
const AgentProfile = require('../models/AgentProfile');
const AgentAssignment = require('../models/AgentAssignment');
const MarketTarget = require('../models/MarketTarget');
const ShopVisit = require('../models/ShopVisit');
const OnboardingEvent = require('../models/OnboardingEvent');
const Shop = require('../models/Shop');
const Listing = require('../models/Listing');
const Message = require('../models/Message');
const Chat = require('../models/Chat');
const User = require('../models/User');
const Category = require('../models/Category');
const Notification = require('../models/Notification');
const { nepalDay } = require('./aiQuota');
const { scheduleJob } = require('./jobLock');
const { sendUserPush } = require('./callPush');

const HOUR = 60 * 60 * 1000;

const FIELD_AGENT_DEFAULTS = {
  enabled: true,
  minItems: 20,
  gpsFlagMeters: 200,
  rateListEnabled: false,
};

const VISIT_STEPS = [
  { key: 'visit_started', required: true, proof: 'auto', label: 'Visit started' },
  { key: 'consent', required: true, proof: 'form', label: 'Shopkeeper consent, name and phone' },
  { key: 'store_profile', required: true, proof: 'auto', label: 'Store profile' },
  { key: 'items_20', required: true, proof: 'auto', label: 'Main items listed' },
  { key: 'self_test', required: true, proof: 'tick', label: 'Self-test from another phone. After setup, give both a review and a rating from the seller account in the mobile app (Profile > About > Review KinBech)' },
  { key: 'qr_banner', required: true, proof: 'photo', label: 'Store QR banner placed' },
  { key: 'qr_checkin', required: true, proof: 'photo', label: 'Check-in QR placed' },
  { key: 'parchi', required: false, proof: 'tick', label: 'Printed slip given' },
  { key: 'training', required: true, proof: 'tick', label: '5 minute training' },
  { key: 'test_chat', required: false, proof: 'tick', label: 'Shopkeeper received test chat or call' },
  { key: 'whatsapp_group', required: false, proof: 'tick', label: 'Joined WhatsApp group' },
  { key: 'photo_with_owner', required: true, proof: 'photo', label: 'Photo with shopkeeper' },
  { key: 'interest_form', required: true, proof: 'form', label: 'Interest and behaviour' },
  { key: 'next_visit', required: true, proof: 'date', label: 'Next visit date' },
  { key: 'visit_submitted', required: true, proof: 'auto', label: 'Visit submitted' },
];

const STEP_KEYS = new Set(VISIT_STEPS.map((step) => step.key));
const OBJECTIONS = ['no_time', 'phone_hard', 'whatsapp_facebook', 'no_trust', 'no_benefit', 'other'];

function presentFieldAgents(raw = {}) {
  const minItems = Number(raw.minItems);
  const gpsFlagMeters = Number(raw.gpsFlagMeters);
  return {
    enabled: raw.enabled === undefined ? FIELD_AGENT_DEFAULTS.enabled : Boolean(raw.enabled),
    minItems: Number.isInteger(minItems) && minItems >= 1 && minItems <= 200 ? minItems : FIELD_AGENT_DEFAULTS.minItems,
    gpsFlagMeters:
      Number.isInteger(gpsFlagMeters) && gpsFlagMeters >= 50 && gpsFlagMeters <= 5000
        ? gpsFlagMeters
        : FIELD_AGENT_DEFAULTS.gpsFlagMeters,
    rateListEnabled: raw.rateListEnabled === true,
  };
}

async function getFieldAgentSettings() {
  const doc = await PlatformSettings.findOne({ key: 'platform' }).select('fieldAgents').lean();
  return presentFieldAgents(doc?.fieldAgents || {});
}

function haversineDistanceKm(aLat, aLng, bLat, bLng) {
  const latA = Number(aLat);
  const lngA = Number(aLng);
  const latB = Number(bLat);
  const lngB = Number(bLng);
  if (![latA, lngA, latB, lngB].every(Number.isFinite)) return null;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(latB - latA);
  const dLng = toRad(lngB - lngA);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(latA)) * Math.cos(toRad(latB)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function geoOf(input) {
  if (!input || typeof input !== 'object') return { lat: null, lng: null, accuracy: null };
  const lat = Number(input.lat != null ? input.lat : input.latitude);
  const lng = Number(input.lng != null ? input.lng : input.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { lat: null, lng: null, accuracy: null };
  const accuracy = Number(input.accuracy);
  return { lat, lng, accuracy: Number.isFinite(accuracy) ? accuracy : null };
}

function emptySteps() {
  return VISIT_STEPS.map((step) => ({
    key: step.key,
    done: false,
    doneAt: null,
    photoUrl: '',
    note: '',
  }));
}

function stepOf(visit, key) {
  return (visit.steps || []).find((step) => step.key === key) || null;
}

function markStep(visit, key, patch = {}) {
  if (!STEP_KEYS.has(key)) return;
  let step = stepOf(visit, key);
  if (!step) {
    step = { key, done: false, doneAt: null, photoUrl: '', note: '' };
    visit.steps.push(step);
  }
  if (patch.done !== undefined) step.done = Boolean(patch.done);
  if (patch.photoUrl !== undefined) step.photoUrl = String(patch.photoUrl || '');
  if (patch.note !== undefined) step.note = String(patch.note || '').slice(0, 400);
  if (step.done && !step.doneAt) step.doneAt = new Date();
  if (!step.done) step.doneAt = null;
}

async function recordEvent({ shop, target, visit, type, by, data = {} }) {
  return OnboardingEvent.create({
    shop: shop || null,
    target: target || null,
    visit: visit || null,
    type,
    by: by?._id || by || null,
    byName: by?.name || '',
    at: new Date(),
    data,
  });
}

async function countActiveItems(shopId) {
  if (!shopId) return 0;
  return Listing.countDocuments({ shopId, sellerType: 'shop', status: 'active' });
}

function shopProfileReady(shop) {
  if (!shop) return false;
  return Boolean(
    String(shop.name || '').trim() &&
      String(shop.logo || '').trim() &&
      String(shop.address || shop.location || '').trim() &&
      String(shop.openingHours || '').trim() &&
      String(shop.category || '').trim()
  );
}

async function refreshAutoSteps(visit) {
  const settings = await getFieldAgentSettings();
  const shop = visit.shop ? await Shop.findById(visit.shop).lean() : null;
  const itemCount = shop ? await countActiveItems(shop._id) : 0;
  visit.itemCount = itemCount;
  markStep(visit, 'visit_started', { done: Boolean(visit.startedAt && visit.startGeo?.lat != null) });
  markStep(visit, 'store_profile', { done: shopProfileReady(shop) });
  markStep(visit, 'items_20', {
    done: itemCount >= settings.minItems,
    note: `${itemCount} active items`,
  });
  if (visit.consent && visit.shopkeeperName && visit.shopkeeperPhone) {
    markStep(visit, 'consent', { done: true });
  }
  if (visit.interest && visit.techComfort && visit.firstReaction) {
    markStep(visit, 'interest_form', { done: true });
  }
  if (visit.nextVisitAt) markStep(visit, 'next_visit', { done: true });
  return { shop, itemCount, settings };
}

function requiredStepsDone(visit) {
  return VISIT_STEPS.filter((step) => step.required && step.key !== 'visit_submitted').every((meta) => {
    const step = stepOf(visit, meta.key);
    if (!step?.done) return false;
    if (meta.proof === 'photo' && !step.photoUrl) return false;
    return true;
  });
}

function shopIsComplete(visit, settings) {
  const banner = stepOf(visit, 'qr_banner');
  return (
    requiredStepsDone(visit) &&
    Number(visit.itemCount) >= settings.minItems &&
    Boolean(banner?.photoUrl)
  );
}

function gpsCheck(visit, shop, metersLimit) {
  const shopLat = shop?.coordinates?.lat;
  const shopLng = shop?.coordinates?.lng;
  const point = visit.endGeo?.lat != null ? visit.endGeo : visit.startGeo;
  if (shopLat == null || shopLng == null || point?.lat == null) {
    return { gpsFar: false, gpsDistanceM: null };
  }
  const km = haversineDistanceKm(point.lat, point.lng, shopLat, shopLng);
  if (km == null) return { gpsFar: false, gpsDistanceM: null };
  const meters = Math.round(km * 1000);
  return { gpsFar: meters > metersLimit, gpsDistanceM: meters };
}

function shopTags(shop, lastVisit, inactive14) {
  const tags = [];
  if (shop?.onboardingStatus === 'complete') tags.push('complete');
  else if (shop?.onboardingStatus === 'raw' || shop?.onboardedBy) tags.push('raw');
  if (lastVisit?.interest === 'hot') tags.push('hot');
  if (lastVisit?.interest === 'cold') tags.push('cold');
  if (lastVisit?.interest === 'hot' && shop?.onboardingStatus === 'complete') tags.push('ready');
  if (lastVisit?.interest === 'cold' || inactive14) tags.push('follow_up');
  return tags;
}

async function shopActivitySince(shop, since) {
  const ownerId = shop.owner;
  const [listingUpdates, chats, owner] = await Promise.all([
    Listing.countDocuments({ shopId: shop._id, updatedAt: { $gte: since } }),
    Chat.find({ participants: ownerId, lastMessageAt: { $gte: since } }).select('_id').lean(),
    User.findById(ownerId).select('lastActiveAt').lean(),
  ]);
  const chatIds = chats.map((chat) => chat._id);
  const replies = chatIds.length
    ? await Message.countDocuments({ chat: { $in: chatIds }, sender: ownerId, createdAt: { $gte: since } })
    : 0;
  const loggedIn = Boolean(owner?.lastActiveAt && new Date(owner.lastActiveAt) >= since);
  return {
    listingUpdates,
    chatReplies: replies,
    loggedIn,
    active: listingUpdates > 0 || replies > 0 || loggedIn,
  };
}

async function attachShopToTarget(target, shop) {
  if (!target || !shop) return;
  if (!target.shop) {
    target.shop = shop._id;
    await target.save();
  }
  if (!shop.onboardedBy && target.assignedTo) {
    /* onboardedBy is set only on first submitted visit */
  }
}

async function linkShopToTargets(shop, owner) {
  if (!shop) return;
  const phone = String(shop.phone || owner?.phone || '').trim();
  const or = [{ shop: shop._id }];
  if (phone) or.push({ phone, shop: null });
  if (shop.name) or.push({ name: shop.name, shop: null });
  const targets = await MarketTarget.find({ $or: or });
  for (const target of targets) {
    if (!target.shop) {
      target.shop = shop._id;
      await target.save();
    }
  }
  await ShopVisit.updateMany({ target: { $in: targets.map((row) => row._id) }, shop: null }, { $set: { shop: shop._id } });
}

function publicTarget(target, { includePrivate = false } = {}) {
  const row = target.toObject ? target.toObject() : target;
  return {
    id: String(row._id),
    name: row.name || '',
    category: row.category || '',
    area: row.area || '',
    phone: includePrivate ? row.phone || '' : '',
    note: row.note || '',
    assignedTo: row.assignedTo ? String(row.assignedTo._id || row.assignedTo) : null,
    assignedName: row.assignedTo?.name || '',
    status: row.status,
    shop: row.shop ? String(row.shop._id || row.shop) : null,
    shopName: row.shop?.name || '',
    walkIn: Boolean(row.walkIn),
    lat: row.lat == null ? null : Number(row.lat),
    lng: row.lng == null ? null : Number(row.lng),
    createdAt: row.createdAt,
  };
}

const OPEN_ROUTE_STATUSES = ['planned', 'assigned', 'visited'];

function readLatLng(input = {}) {
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function orderDailyRoute(stops) {
  const remaining = stops.filter((stop) => stop.lat != null && stop.lng != null).map((stop) => ({ ...stop }));
  if (!remaining.length) return [];
  remaining.sort((a, b) => b.lat - a.lat || a.lng - b.lng);
  const ordered = [];
  let current = remaining.shift();
  ordered.push({ ...current, order: 1, legKm: 0 });
  while (remaining.length) {
    let best = 0;
    let bestKm = Infinity;
    remaining.forEach((stop, index) => {
      const km = haversineDistanceKm(current.lat, current.lng, stop.lat, stop.lng);
      const dist = km == null ? Infinity : km;
      if (dist < bestKm) {
        bestKm = dist;
        best = index;
      }
    });
    current = remaining.splice(best, 1)[0];
    ordered.push({
      ...current,
      order: ordered.length + 1,
      legKm: Number.isFinite(bestKm) ? Math.round(bestKm * 100) / 100 : 0,
    });
  }
  return ordered;
}

async function agentRoutePlan(agentUserId) {
  const targets = await MarketTarget.find({
    assignedTo: agentUserId,
    status: { $in: OPEN_ROUTE_STATUSES },
  }).lean();
  const shopIds = targets.map((row) => row.shop).filter(Boolean);
  const shops = shopIds.length
    ? await Shop.find({ _id: { $in: shopIds } }).select('name coordinates').lean()
    : [];
  const shopMap = new Map(shops.map((shop) => [String(shop._id), shop]));
  const visits = targets.length
    ? await ShopVisit.find({ agent: agentUserId, target: { $in: targets.map((row) => row._id) } })
        .sort({ startedAt: -1 })
        .select('target startGeo')
        .lean()
    : [];
  const lastGeo = new Map();
  visits.forEach((visit) => {
    const key = String(visit.target);
    if (!lastGeo.has(key) && visit.startGeo?.lat != null) lastGeo.set(key, visit.startGeo);
  });

  const mapped = [];
  const unmapped = [];
  targets.forEach((target) => {
    const shop = target.shop ? shopMap.get(String(target.shop)) : null;
    const point =
      readLatLng(target) ||
      readLatLng(shop?.coordinates || {}) ||
      readLatLng(lastGeo.get(String(target._id)) || {});
    const row = {
      id: String(target._id),
      name: target.name || shop?.name || target.category,
      category: target.category || '',
      area: target.area || '',
      status: target.status,
      shop: target.shop ? String(target.shop) : null,
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
    };
    if (point) mapped.push(row);
    else unmapped.push(row);
  });
  const route = orderDailyRoute(mapped);
  const totalKm = Math.round(route.reduce((sum, stop) => sum + (stop.legKm || 0), 0) * 100) / 100;
  return { route, unmapped, totalKm, stopCount: route.length };
}

async function agentPerformance(agentId) {
  const visits = await ShopVisit.find({ agent: agentId }).select('status startedAt endedAt').lean();
  const submitted = visits.filter((visit) => visit.status === 'submitted');
  const timed = submitted.filter(
    (visit) => visit.startedAt && visit.endedAt && new Date(visit.endedAt) >= new Date(visit.startedAt)
  );
  const avgMs = timed.length
    ? timed.reduce((sum, visit) => sum + (new Date(visit.endedAt) - new Date(visit.startedAt)), 0) / timed.length
    : 0;
  return {
    visits: visits.length,
    submitted: submitted.length,
    drafts: visits.filter((visit) => visit.status === 'draft').length,
    completionRate: visits.length ? Math.round((submitted.length / visits.length) * 1000) / 10 : 0,
    avgMinutes: timed.length ? Math.round((avgMs / 60000) * 10) / 10 : 0,
    timedVisits: timed.length,
  };
}

async function performanceBoard() {
  const profiles = await AgentProfile.find().populate('user', 'name phone').sort({ createdAt: -1 }).lean();
  const agents = [];
  for (const profile of profiles) {
    if (!profile.user) continue;
    const stats = await agentPerformance(profile.user._id);
    agents.push({
      id: String(profile._id),
      userId: String(profile.user._id),
      name: profile.user.name || '',
      phone: profile.user.phone || '',
      active: Boolean(profile.active),
      area: profile.area || '',
      ...stats,
    });
  }
  return { agents };
}

function startOfNepalDay(date = new Date()) {
  return new Date(`${nepalDay(date)}T00:00:00+05:45`);
}

async function notifyAgent(userId, { title, body, route, params }) {
  const note = await Notification.create({
    user: userId,
    type: 'system',
    title,
    body,
    icon: 'notifications-outline',
    route,
    params,
  });
  sendUserPush({
    userId,
    title,
    body,
    data: {
      type: 'system',
      notificationId: String(note._id),
      route: route || '',
      visitId: params?.visitId || '',
    },
  }).catch(() => {});
  return note;
}

async function sendIncompleteVisitReminders() {
  const settings = await getFieldAgentSettings();
  if (!settings.enabled) return { sent: 0 };
  const cutoff = startOfNepalDay();
  const drafts = await ShopVisit.find({
    status: 'draft',
    startedAt: { $lt: cutoff },
    $or: [{ incompleteReminderAt: null }, { incompleteReminderAt: { $exists: false } }],
  })
    .populate('shop', 'name')
    .populate('target', 'name')
    .limit(200);
  let sent = 0;
  for (const visit of drafts) {
    const shopName = visit.shop?.name || visit.target?.name || visit.shopkeeperName || 'a shop';
    await notifyAgent(visit.agent, {
      title: 'Visit still open',
      body: `You left ${shopName} incomplete. Finish the visit today.`,
      route: 'AgentVisit',
      params: { visitId: String(visit._id) },
    });
    visit.incompleteReminderAt = new Date();
    await visit.save();
    await recordEvent({
      shop: visit.shop?._id || visit.shop,
      target: visit.target?._id || visit.target,
      visit: visit._id,
      type: 'incomplete_reminder',
      by: visit.agent,
      data: { shopName },
    });
    sent += 1;
  }
  return { sent };
}

function publicVisit(visit, { includePrivate = false } = {}) {
  const row = visit.toObject ? visit.toObject() : visit;
  return {
    id: String(row._id),
    agent: row.agent ? String(row.agent._id || row.agent) : null,
    agentName: row.agent?.name || '',
    target: row.target ? String(row.target._id || row.target) : null,
    targetName: row.target?.name || '',
    shop: row.shop ? String(row.shop._id || row.shop) : null,
    shopName: row.shop?.name || '',
    shopkeeperName: includePrivate ? row.shopkeeperName || '' : '',
    shopkeeperPhone: includePrivate ? row.shopkeeperPhone || '' : '',
    consent: Boolean(row.consent),
    startedAt: row.startedAt,
    startGeo: row.startGeo || {},
    endedAt: row.endedAt,
    endGeo: row.endGeo || {},
    steps: row.steps || [],
    interest: row.interest || '',
    techComfort: row.techComfort || '',
    objections: row.objections || [],
    firstReaction: row.firstReaction || '',
    agentNote: row.agentNote || '',
    nextVisitAt: row.nextVisitAt,
    outcome: row.outcome || '',
    status: row.status,
    photos: row.photos || [],
    itemCount: row.itemCount || 0,
    gpsFar: Boolean(row.gpsFar),
    gpsDistanceM: row.gpsDistanceM,
    clientId: row.clientId || '',
  };
}

function publicEvent(event) {
  const row = event.toObject ? event.toObject() : event;
  return {
    id: String(row._id),
    type: row.type,
    by: row.by ? String(row.by._id || row.by) : null,
    byName: row.byName || row.by?.name || '',
    at: row.at,
    data: row.data || {},
    shop: row.shop ? String(row.shop) : null,
    target: row.target ? String(row.target) : null,
    visit: row.visit ? String(row.visit) : null,
  };
}

async function loadTimeline({ shopId, targetId }) {
  const filter = shopId ? { shop: shopId } : { target: targetId };
  if (shopId && targetId) filter.$or = [{ shop: shopId }, { target: targetId }];
  if (filter.$or) {
    delete filter.shop;
    delete filter.target;
  }
  const events = await OnboardingEvent.find(filter).sort({ at: 1 }).populate('by', 'name').lean();
  return events.map(publicEvent);
}

async function agentDashboard(agentId) {
  const settings = await getFieldAgentSettings();
  const today = nepalDay();
  const startOfDay = new Date(`${today}T00:00:00+05:45`);
  const weekAgo = new Date(Date.now() - 7 * 24 * HOUR);
  const [assignments, targets, visits, shops] = await Promise.all([
    AgentAssignment.find({ agent: agentId, active: true }).sort({ createdAt: -1 }).lean(),
    MarketTarget.find({
      $or: [{ assignedTo: agentId }, { assignedTo: null, status: { $in: ['planned', 'assigned'] } }],
    })
      .sort({ updatedAt: -1 })
      .limit(80)
      .lean(),
    ShopVisit.find({ agent: agentId }).sort({ startedAt: -1 }).limit(200).lean(),
    Shop.find({ onboardedBy: agentId }).sort({ onboardedAt: -1 }).lean(),
  ]);

  const myTargets = targets.filter((row) => String(row.assignedTo || '') === String(agentId) || !row.assignedTo);
  const drafts = visits.filter((visit) => visit.status === 'draft');
  const dueToday = visits.filter(
    (visit) => visit.nextVisitAt && nepalDay(new Date(visit.nextVisitAt)) === today && visit.status === 'submitted'
  );
  const followUps = shops.filter((shop) => {
    const last = visits.find((visit) => String(visit.shop) === String(shop._id) && visit.status === 'submitted');
    return last?.interest === 'cold' || (last?.nextVisitAt && new Date(last.nextVisitAt) <= new Date());
  });

  const byCategory = {};
  const touch = (category) => {
    const key = category || 'Other';
    if (!byCategory[key]) byCategory[key] = { category: key, planned: 0, visited: 0, onboarded: 0, complete: 0, refused: 0 };
    return byCategory[key];
  };
  myTargets.forEach((target) => {
    const row = touch(target.category);
    if (['planned', 'assigned'].includes(target.status)) row.planned += 1;
    if (target.status === 'visited') row.visited += 1;
    if (target.status === 'onboarded') row.onboarded += 1;
    if (['refused', 'not_interested'].includes(target.status)) row.refused += 1;
  });
  shops.forEach((shop) => {
    const row = touch(shop.category);
    if (shop.onboardingStatus === 'complete') row.complete += 1;
  });

  const todayVisits = visits.filter((visit) => nepalDay(new Date(visit.startedAt)) === today);
  const weekVisits = visits.filter((visit) => new Date(visit.startedAt) >= weekAgo);

  return {
    settings,
    duty: assignments.map((row) => ({
      id: String(row._id),
      categories: row.categories || [],
      areas: row.areas || [],
      targetShops: row.targetShops,
      startDate: row.startDate,
      endDate: row.endDate,
      note: row.note || '',
    })),
    categoryProgress: Object.values(byCategory),
    today: {
      dueVisits: dueToday.length,
      draftVisits: drafts.length,
      followUps: followUps.length,
      visits: todayVisits.length,
    },
    week: {
      visits: weekVisits.length,
      submitted: weekVisits.filter((visit) => visit.status === 'submitted').length,
    },
    targets: myTargets.map((row) => publicTarget(row, { includePrivate: true })),
    drafts: drafts.map((row) => publicVisit(row, { includePrivate: true })),
    dueToday: dueToday.map((row) => publicVisit(row, { includePrivate: true })),
    shops: shops.map((shop) => {
      const last = visits.find((visit) => String(visit.shop) === String(shop._id));
      return {
        id: String(shop._id),
        name: shop.name,
        category: shop.category,
        onboardingStatus: shop.onboardingStatus || 'raw',
        onboardedAt: shop.onboardedAt,
        itemCount: last?.itemCount || 0,
        nextVisitAt: last?.nextVisitAt || null,
        interest: last?.interest || '',
        tags: shopTags(shop, last, false),
      };
    }),
  };
}

async function coverageByCategory() {
  const [targets, shops, categories] = await Promise.all([
    MarketTarget.find().select('category status assignedTo').lean(),
    Shop.find({ onboardedBy: { $ne: null } }).select('category onboardingStatus').lean(),
    Category.find({ type: 'shop', isActive: true }).select('name').lean(),
  ]);
  const map = {};
  const touch = (name) => {
    const key = name || 'Other';
    if (!map[key]) map[key] = { category: key, planned: 0, assigned: 0, visited: 0, onboarded: 0, complete: 0, refused: 0 };
    return map[key];
  };
  categories.forEach((cat) => touch(cat.name));
  targets.forEach((target) => {
    const row = touch(target.category);
    row.planned += 1;
    if (target.status === 'assigned') row.assigned += 1;
    if (target.status === 'visited') row.visited += 1;
    if (target.status === 'onboarded') row.onboarded += 1;
    if (['refused', 'not_interested'].includes(target.status)) row.refused += 1;
  });
  shops.forEach((shop) => {
    if (shop.onboardingStatus === 'complete') touch(shop.category).complete += 1;
  });
  return Object.values(map);
}

async function assignmentOverlaps(agentId, categories, areas) {
  if (!categories?.length) return [];
  const others = await AgentAssignment.find({
    active: true,
    agent: { $ne: agentId },
    categories: { $in: categories },
  })
    .populate('agent', 'name')
    .lean();
  return others
    .filter((row) => !areas?.length || !row.areas?.length || row.areas.some((area) => areas.includes(area)))
    .map((row) => ({
      agentId: String(row.agent?._id || row.agent),
      agentName: row.agent?.name || '',
      categories: (row.categories || []).filter((cat) => categories.includes(cat)),
      areas: row.areas || [],
    }));
}

async function agentStats(agentId) {
  const today = nepalDay();
  const weekAgo = new Date(Date.now() - 7 * 24 * HOUR);
  const visits = await ShopVisit.find({ agent: agentId }).select('startedAt status shop itemCount').lean();
  const shops = await Shop.find({ onboardedBy: agentId }).select('onboardingStatus').lean();
  const todayVisits = visits.filter((visit) => nepalDay(new Date(visit.startedAt)) === today);
  const weekVisits = visits.filter((visit) => new Date(visit.startedAt) >= weekAgo);
  return {
    todayVisits: todayVisits.length,
    weekVisits: weekVisits.length,
    shops: shops.length,
    complete: shops.filter((shop) => shop.onboardingStatus === 'complete').length,
    items: visits.reduce((sum, visit) => sum + (visit.itemCount || 0), 0),
  };
}

async function runDayChecks() {
  const settings = await getFieldAgentSettings();
  if (!settings.enabled) return;
  const now = Date.now();
  const shops = await Shop.find({ onboardedAt: { $ne: null } }).lean();
  for (const shop of shops) {
    const ageDays = (now - new Date(shop.onboardedAt).getTime()) / (24 * HOUR);
    const since = new Date(shop.onboardedAt);
    if (ageDays >= 7) {
      const exists = await OnboardingEvent.exists({ shop: shop._id, type: 'day7_check' });
      if (!exists) {
        const activity = await shopActivitySince(shop, since);
        await recordEvent({ shop: shop._id, type: 'day7_check', data: activity });
      }
    }
    if (ageDays >= 14) {
      const exists = await OnboardingEvent.exists({ shop: shop._id, type: 'day14_check' });
      if (!exists) {
        const activity = await shopActivitySince(shop, since);
        await recordEvent({ shop: shop._id, type: 'day14_check', data: activity });
        if (!activity.active) {
          const due = await OnboardingEvent.exists({ shop: shop._id, type: 'followup_due' });
          if (!due) await recordEvent({ shop: shop._id, type: 'followup_due', data: { reason: 'inactive_14d' } });
        }
      }
    }
  }

  const dueVisits = await ShopVisit.find({
    status: 'submitted',
    nextVisitAt: { $lte: new Date(), $ne: null },
  })
    .select('shop target agent nextVisitAt')
    .lean();
  for (const visit of dueVisits) {
    const exists = await OnboardingEvent.exists({
      visit: visit._id,
      type: 'followup_due',
    });
    if (!exists) {
      await recordEvent({
        shop: visit.shop,
        target: visit.target,
        visit: visit._id,
        type: 'followup_due',
        by: visit.agent,
        data: { nextVisitAt: visit.nextVisitAt },
      });
    }
  }

  await sendIncompleteVisitReminders();
}

function startFieldAgentJobs() {
  scheduleJob('field-agent-checks', HOUR, runDayChecks, { delayMs: 3 * 60 * 1000 });
}

async function fieldAgentPublic(user) {
  const settings = await getFieldAgentSettings();
  if (!settings.enabled || !user?._id) return { fieldAgentsEnabled: Boolean(settings.enabled), fieldAgent: null };
  const profile = await AgentProfile.findOne({ user: user._id }).lean();
  return {
    fieldAgentsEnabled: true,
    fieldAgent: profile
      ? { active: Boolean(profile.active), area: profile.area || '', trainingPassed: profile.trainingPassed !== false }
      : null,
  };
}

async function requireActiveAgent(user) {
  const settings = await getFieldAgentSettings();
  if (!settings.enabled) {
    const error = new Error('Field agents are turned off.');
    error.status = 403;
    error.code = 'FIELD_AGENTS_DISABLED';
    throw error;
  }
  const profile = await AgentProfile.findOne({ user: user._id });
  if (!profile || !profile.active) {
    const error = new Error('This account is not an active field agent.');
    error.status = 403;
    error.code = 'AGENT_INACTIVE';
    throw error;
  }
  return { profile, settings };
}

module.exports = {
  FIELD_AGENT_DEFAULTS,
  VISIT_STEPS,
  STEP_KEYS,
  OBJECTIONS,
  presentFieldAgents,
  getFieldAgentSettings,
  geoOf,
  emptySteps,
  stepOf,
  markStep,
  recordEvent,
  countActiveItems,
  refreshAutoSteps,
  requiredStepsDone,
  shopIsComplete,
  gpsCheck,
  shopTags,
  shopActivitySince,
  linkShopToTargets,
  publicTarget,
  readLatLng,
  orderDailyRoute,
  agentRoutePlan,
  agentPerformance,
  performanceBoard,
  sendIncompleteVisitReminders,
  publicVisit,
  publicEvent,
  loadTimeline,
  agentDashboard,
  coverageByCategory,
  assignmentOverlaps,
  agentStats,
  runDayChecks,
  startFieldAgentJobs,
  requireActiveAgent,
  attachShopToTarget,
  fieldAgentPublic,
};
