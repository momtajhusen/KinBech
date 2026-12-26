const AgentProfile = require('../models/AgentProfile');
const AgentAssignment = require('../models/AgentAssignment');
const AgentPhotoReview = require('../models/AgentPhotoReview');
const AgentAlert = require('../models/AgentAlert');
const MarketTarget = require('../models/MarketTarget');
const ShopVisit = require('../models/ShopVisit');
const Shop = require('../models/Shop');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { nepalDay } = require('./aiQuota');
const { notifyAdmins, whoLabel } = require('./adminNotify');
const { sendUserPush } = require('./callPush');

const FENCE_METERS = 2500;
const STREAK_GOAL = 5;
const STREAK_BONUS = 50;
const TRAIN_PASS = 4;

const TRAINING_QUESTIONS = [
  {
    id: 'consent',
    prompt: 'What must you note before onboarding a shop?',
    options: ['Only the shop name', 'Shopkeeper consent, name, and phone', 'The shopkeeper password'],
    answer: 1,
  },
  {
    id: 'gps',
    prompt: 'How does a field visit start?',
    options: ['By turning on GPS at the shop', 'By sending a WhatsApp message', 'By skipping location'],
    answer: 0,
  },
  {
    id: 'items',
    prompt: 'Who counts the shop items for complete status?',
    options: ['The agent types a number', 'KinBech counts active shop listings', 'The shopkeeper guesses'],
    answer: 1,
  },
  {
    id: 'photos',
    prompt: 'Which visit proof needs a photo?',
    options: ['The printed slip only', 'Store QR banner and photo with the shopkeeper', 'The agent note'],
    answer: 1,
  },
  {
    id: 'area',
    prompt: 'What should you do if you are outside the assigned area?',
    options: ['Start the visit anyway and hide GPS', 'Stay in the assigned area or tell Super Admin', 'Ask the shopkeeper to change the city'],
    answer: 1,
  },
];

function trainingPassed(profile) {
  return profile?.trainingPassed !== false;
}

function nepalMonth(date = new Date()) {
  return nepalDay(date).slice(0, 7);
}

function previousNepalDay(day) {
  const noon = new Date(`${day}T12:00:00+05:45`);
  return nepalDay(new Date(noon.getTime() - 24 * 60 * 60 * 1000));
}

function haversineMeters(aLat, aLng, bLat, bLng) {
  const latA = Number(aLat);
  const lngA = Number(aLng);
  const latB = Number(bLat);
  const lngB = Number(bLng);
  if (![latA, lngA, latB, lngB].every(Number.isFinite)) return null;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(latB - latA);
  const dLng = toRad(lngB - lngA);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(latA)) * Math.cos(toRad(latB)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

function publicTraining() {
  return {
    passScore: TRAIN_PASS,
    total: TRAINING_QUESTIONS.length,
    questions: TRAINING_QUESTIONS.map((row) => ({
      id: row.id,
      prompt: row.prompt,
      options: row.options,
    })),
  };
}

async function notifyAgent(userId, { title, body, route, params }) {
  const note = await Notification.create({
    user: userId,
    type: 'system',
    title,
    body,
    icon: 'ribbon-outline',
    route,
    params,
  });
  sendUserPush({
    userId,
    title,
    body,
    data: { type: 'system', notificationId: String(note._id), route: route || '' },
  }).catch(() => {});
}

async function monthScore(agentId, month = nepalMonth()) {
  const start = new Date(`${month}-01T00:00:00+05:45`);
  const endMonth = Number(month.slice(5, 7));
  const endYear = Number(month.slice(0, 4));
  const next = endMonth === 12 ? `${endYear + 1}-01` : `${endYear}-${String(endMonth + 1).padStart(2, '0')}`;
  const end = new Date(`${next}-01T00:00:00+05:45`);
  const [visits, shops, reviews, profile] = await Promise.all([
    ShopVisit.find({ agent: agentId, status: 'submitted', startedAt: { $gte: start, $lt: end } }).select('_id').lean(),
    Shop.find({ onboardedBy: agentId, onboardedAt: { $gte: start, $lt: end } }).select('onboardingStatus').lean(),
    AgentPhotoReview.find({ agent: agentId, reviewedAt: { $gte: start, $lt: end } }).select('status').lean(),
    AgentProfile.findOne({ user: agentId }).lean(),
  ]);
  const submitted = visits.length;
  const complete = shops.filter((shop) => shop.onboardingStatus === 'complete').length;
  const approved = reviews.filter((row) => row.status === 'approved').length;
  const flagged = reviews.filter((row) => row.status === 'flagged').length;
  const streak = profile?.currentStreak || 0;
  const bonus = profile?.monthKey === month ? profile.bonusPoints || 0 : 0;
  const points = submitted * 10 + complete * 25 + streak * 5 + approved * 3 - flagged * 2 + bonus;
  return {
    submitted,
    complete,
    approved,
    flagged,
    streak,
    bonus,
    points: Math.max(0, points),
  };
}

async function refreshLeaderboard(month = nepalMonth()) {
  const profiles = await AgentProfile.find({ active: true }).populate('user', 'name phone avatarUrl').lean();
  const rows = [];
  for (const profile of profiles) {
    if (!profile.user) continue;
    const score = await monthScore(profile.user._id, month);
    rows.push({
      id: String(profile._id),
      userId: String(profile.user._id),
      name: profile.user.name || '',
      phone: profile.user.phone || '',
      avatarUrl: profile.user.avatarUrl || '',
      area: profile.area || '',
      currentStreak: profile.currentStreak || 0,
      streakIncentive: Boolean(profile.streakIncentive),
      trainingPassed: trainingPassed(profile),
      ...score,
    });
  }
  rows.sort((a, b) => b.points - a.points || b.submitted - a.submitted || a.name.localeCompare(b.name));
  rows.forEach((row, index) => {
    row.rank = index + 1;
    row.badge = index === 0 && row.points > 0 ? 'top' : '';
  });
  await Promise.all(
    rows.map((row) =>
      AgentProfile.updateOne(
        { _id: row.id },
        { $set: { monthKey: month, monthPoints: row.points, monthBadge: row.badge } }
      )
    )
  );
  return { month, agents: rows, top: rows[0] || null };
}

async function recordStreak(agentId) {
  const profile = await AgentProfile.findOne({ user: agentId });
  if (!profile) return null;
  const today = nepalDay();
  if (profile.lastStreakDay === today) {
    return presentStreak(profile);
  }
  const yesterday = previousNepalDay(today);
  profile.currentStreak = profile.lastStreakDay === yesterday ? (profile.currentStreak || 0) + 1 : 1;
  profile.lastStreakDay = today;
  profile.longestStreak = Math.max(profile.longestStreak || 0, profile.currentStreak);
  if (profile.currentStreak >= STREAK_GOAL) {
    if (!profile.streakIncentive) {
      profile.bonusPoints = (profile.bonusPoints || 0) + STREAK_BONUS;
      await notifyAgent(agentId, {
        title: 'Five-day streak',
        body: `You completed visits ${STREAK_GOAL} days in a row. ${STREAK_BONUS} bonus points added.`,
        route: 'AgentHome',
        params: {},
      });
    }
    profile.streakIncentive = true;
  } else {
    profile.streakIncentive = false;
  }
  if (profile.monthKey !== nepalMonth()) {
    profile.bonusPoints = profile.streakIncentive ? STREAK_BONUS : 0;
    profile.monthKey = nepalMonth();
  }
  await profile.save();
  return presentStreak(profile);
}

function presentStreak(profile) {
  const current = profile?.currentStreak || 0;
  return {
    current,
    longest: profile?.longestStreak || 0,
    lastDay: profile?.lastStreakDay || '',
    goal: STREAK_GOAL,
    incentive: Boolean(profile?.streakIncentive),
    remaining: Math.max(0, STREAK_GOAL - current),
  };
}

async function queueVisitPhotos(visit) {
  const photos = (visit.steps || []).filter((step) => step.photoUrl);
  for (const step of photos) {
    await AgentPhotoReview.updateOne(
      { visit: visit._id, stepKey: step.key },
      {
        $setOnInsert: {
          visit: visit._id,
          agent: visit.agent,
          shop: visit.shop || null,
          stepKey: step.key,
          photoUrl: step.photoUrl,
          status: 'pending',
        },
      },
      { upsert: true }
    );
  }
}

function publicPhotoReview(row) {
  return {
    id: String(row._id),
    visitId: String(row.visit?._id || row.visit),
    agentId: String(row.agent?._id || row.agent),
    agentName: row.agent?.name || '',
    shopName: row.shop?.name || row.visit?.shop?.name || '',
    stepKey: row.stepKey,
    photoUrl: row.photoUrl,
    status: row.status,
    note: row.note || '',
    reviewedAt: row.reviewedAt,
    createdAt: row.createdAt,
  };
}

async function listPhotoReviews({ status, limit = 40 } = {}) {
  const filter = {};
  if (status) filter.status = status;
  const rows = await AgentPhotoReview.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('agent', 'name phone')
    .populate('shop', 'name')
    .lean();
  return rows.map(publicPhotoReview);
}

async function randomPhotoReview() {
  const pending = await AgentPhotoReview.countDocuments({ status: 'pending' });
  if (!pending) return null;
  const skip = Math.floor(Math.random() * pending);
  const row = await AgentPhotoReview.findOne({ status: 'pending' })
    .skip(skip)
    .populate('agent', 'name phone')
    .populate('shop', 'name')
    .lean();
  return row ? publicPhotoReview(row) : null;
}

async function reviewPhoto(id, { status, note, adminId }) {
  if (!['approved', 'flagged'].includes(status)) {
    const error = new Error('Approve or flag this photo');
    error.status = 400;
    throw error;
  }
  const row = await AgentPhotoReview.findById(id);
  if (!row) {
    const error = new Error('Photo review not found');
    error.status = 404;
    throw error;
  }
  row.status = status;
  row.note = String(note || '').trim().slice(0, 400);
  row.reviewedBy = adminId;
  row.reviewedAt = new Date();
  await row.save();
  if (status === 'flagged') {
    await notifyAgent(row.agent, {
      title: 'Visit photo flagged',
      body: row.note || 'Super Admin flagged a visit photo. Open the visit and take a clearer photo.',
      route: 'AgentVisit',
      params: { visitId: String(row.visit) },
    });
  }
  const populated = await AgentPhotoReview.findById(row._id).populate('agent', 'name phone').populate('shop', 'name').lean();
  return publicPhotoReview(populated);
}

async function flaggedPhotosForAgent(agentId) {
  const rows = await AgentPhotoReview.find({ agent: agentId, status: 'flagged' })
    .sort({ reviewedAt: -1 })
    .limit(20)
    .populate('shop', 'name')
    .lean();
  return rows.map(publicPhotoReview);
}

async function assignedFence(agentId) {
  const [assignments, targets] = await Promise.all([
    AgentAssignment.find({ agent: agentId, active: true }).lean(),
    MarketTarget.find({ assignedTo: agentId }).select('name area lat lng shop').lean(),
  ]);
  const areas = [
    ...new Set(
      assignments
        .flatMap((row) => row.areas || [])
        .map((area) => String(area).trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
  const shopIds = targets.map((row) => row.shop).filter(Boolean);
  const shops = shopIds.length ? await Shop.find({ _id: { $in: shopIds } }).select('name area location address coordinates').lean() : [];
  const points = [];
  targets.forEach((target) => {
    if (target.lat != null && target.lng != null) points.push({ lat: target.lat, lng: target.lng, name: target.name, area: target.area });
  });
  shops.forEach((shop) => {
    if (shop.coordinates?.lat != null && shop.coordinates?.lng != null) {
      points.push({ lat: shop.coordinates.lat, lng: shop.coordinates.lng, name: shop.name, area: shop.area || shop.location || shop.address });
    }
  });
  return { areas, points };
}

async function checkVisitFence({ agent, visit, geo, shop, target }) {
  if (geo?.lat == null || geo?.lng == null) return null;
  const fence = await assignedFence(agent._id || agent);
  let outside = false;
  let distanceM = null;
  let reason = '';

  if (fence.points.length) {
    distanceM = Math.min(
      ...fence.points.map((point) => haversineMeters(geo.lat, geo.lng, point.lat, point.lng)).filter((value) => value != null)
    );
    if (Number.isFinite(distanceM) && distanceM > FENCE_METERS) {
      outside = true;
      reason = `Visit GPS is ${distanceM} m from the nearest assigned shop.`;
    }
  }

  const visitArea = String(target?.area || shop?.area || shop?.location || shop?.address || '').toLowerCase();
  if (!outside && fence.areas.length && visitArea && !fence.areas.some((area) => visitArea.includes(area) || area.includes(visitArea))) {
    outside = true;
    reason = `Visit area "${target?.area || shop?.area || shop?.location || ''}" is outside the assigned area.`;
  }

  if (!outside) return null;

  const existing = await AgentAlert.findOne({ visit: visit._id, type: 'geofence' });
  if (existing) return existing;

  const agentName = agent.name || whoLabel(agent, 'Field agent');
  const alert = await AgentAlert.create({
    type: 'geofence',
    agent: agent._id || agent,
    visit: visit._id,
    shop: visit.shop || shop?._id || null,
    target: visit.target || target?._id || null,
    title: 'Agent outside assigned area',
    body: `${agentName}: ${reason}`,
    lat: geo.lat,
    lng: geo.lng,
    distanceM,
    area: target?.area || shop?.area || '',
    status: 'open',
  });
  notifyAdmins({
    scope: 'shops',
    title: 'Agent outside assigned area',
    body: alert.body,
    route: 'AdminFieldAgents',
    params: { alertId: String(alert._id), visitId: String(visit._id) },
    icon: 'navigate-outline',
    key: `geofence:${visit._id}`,
  });
  return alert;
}

function publicAlert(row) {
  return {
    id: String(row._id),
    type: row.type,
    agentId: String(row.agent?._id || row.agent),
    agentName: row.agent?.name || '',
    visitId: row.visit ? String(row.visit._id || row.visit) : null,
    title: row.title,
    body: row.body || '',
    lat: row.lat,
    lng: row.lng,
    distanceM: row.distanceM,
    area: row.area || '',
    status: row.status,
    createdAt: row.createdAt,
  };
}

async function listAlerts({ status, limit = 50 } = {}) {
  const filter = {};
  if (status) filter.status = status;
  const rows = await AgentAlert.find(filter).sort({ createdAt: -1 }).limit(limit).populate('agent', 'name phone').lean();
  return rows.map(publicAlert);
}

async function acknowledgeAlert(id) {
  const row = await AgentAlert.findById(id);
  if (!row) {
    const error = new Error('Alert not found');
    error.status = 404;
    throw error;
  }
  row.status = 'acknowledged';
  await row.save();
  return publicAlert(row);
}

async function submitTraining(profile, answers) {
  const given = Array.isArray(answers) ? answers : [];
  let score = 0;
  TRAINING_QUESTIONS.forEach((question, index) => {
    if (Number(given[index]) === question.answer) score += 1;
  });
  profile.trainingAttempts = (profile.trainingAttempts || 0) + 1;
  profile.trainingScore = score;
  const passed = score >= TRAIN_PASS;
  if (passed) {
    profile.trainingPassed = true;
    profile.trainingCompletedAt = new Date();
  } else if (profile.trainingPassed !== true) {
    profile.trainingPassed = false;
  }
  await profile.save();
  return {
    score,
    total: TRAINING_QUESTIONS.length,
    passScore: TRAIN_PASS,
    passed: trainingPassed(profile),
    attempts: profile.trainingAttempts,
  };
}

async function supervisionHome(agentId) {
  const profile = await AgentProfile.findOne({ user: agentId }).lean();
  const [flaggedPhotos, board] = await Promise.all([flaggedPhotosForAgent(agentId), refreshLeaderboard()]);
  const mine = board.agents.find((row) => row.userId === String(agentId)) || null;
  return {
    training: {
      passed: trainingPassed(profile),
      score: profile?.trainingScore || 0,
      attempts: profile?.trainingAttempts || 0,
      completedAt: profile?.trainingCompletedAt || null,
      required: profile?.trainingPassed === false,
    },
    streak: presentStreak(profile),
    ranking: mine
      ? { month: board.month, rank: mine.rank, points: mine.points, badge: mine.badge, total: board.agents.length }
      : { month: board.month, rank: null, points: 0, badge: '', total: board.agents.length },
    flaggedPhotos,
  };
}

async function requireTrainedAgent(user) {
  const profile = await AgentProfile.findOne({ user: user._id });
  if (!trainingPassed(profile)) {
    const error = new Error('Finish the field agent training test before starting visits.');
    error.status = 403;
    error.code = 'AGENT_TRAINING_REQUIRED';
    throw error;
  }
  return profile;
}

module.exports = {
  FENCE_METERS,
  STREAK_GOAL,
  TRAINING_QUESTIONS,
  trainingPassed,
  publicTraining,
  refreshLeaderboard,
  recordStreak,
  presentStreak,
  queueVisitPhotos,
  listPhotoReviews,
  randomPhotoReview,
  reviewPhoto,
  flaggedPhotosForAgent,
  checkVisitFence,
  listAlerts,
  acknowledgeAlert,
  submitTraining,
  supervisionHome,
  requireTrainedAgent,
  nepalMonth,
};
