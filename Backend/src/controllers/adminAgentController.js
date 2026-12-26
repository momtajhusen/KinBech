const AgentProfile = require('../models/AgentProfile');
const AgentAssignment = require('../models/AgentAssignment');
const MarketTarget = require('../models/MarketTarget');
const ShopVisit = require('../models/ShopVisit');
const Shop = require('../models/Shop');
const User = require('../models/User');
const Category = require('../models/Category');
const { recordAudit } = require('../utils/audit');
const {
  VISIT_STEPS,
  getFieldAgentSettings,
  publicTarget,
  publicVisit,
  loadTimeline,
  coverageByCategory,
  assignmentOverlaps,
  agentStats,
  recordEvent,
  agentDashboard,
  readLatLng,
  agentRoutePlan,
  agentPerformance,
  performanceBoard,
} = require('../utils/fieldAgents');
const {
  refreshLeaderboard,
  listPhotoReviews,
  randomPhotoReview,
  reviewPhoto,
  listAlerts,
  acknowledgeAlert,
  presentStreak,
  trainingPassed,
} = require('../utils/agentSupervision');

function isSuper(user) {
  return user?.role === 'super_admin';
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

async function listAgents(req, res, next) {
  try {
    const settings = await getFieldAgentSettings();
    const profiles = await AgentProfile.find().populate('user', 'name phone email avatarUrl status').sort({ createdAt: -1 }).lean();
    const agents = [];
    for (const profile of profiles) {
      const stats = profile.user ? await agentStats(profile.user._id) : {};
      agents.push({
        id: String(profile._id),
        userId: profile.user ? String(profile.user._id) : null,
        name: profile.user?.name || '',
        phone: profile.user?.phone || '',
        email: profile.user?.email || '',
        avatarUrl: profile.user?.avatarUrl || '',
        active: Boolean(profile.active),
        area: profile.area || '',
        createdAt: profile.createdAt,
        stats,
        trainingPassed: trainingPassed(profile),
        trainingScore: profile.trainingScore || 0,
        trainingAttempts: profile.trainingAttempts || 0,
        streak: presentStreak(profile),
        monthPoints: profile.monthPoints || 0,
        monthBadge: profile.monthBadge || '',
      });
    }
    res.json({ agents, settings, canManage: isSuper(req.user) });
  } catch (error) {
    next(error);
  }
}

async function createAgent(req, res, next) {
  try {
    if (!isSuper(req.user)) return res.status(403).json({ message: 'Only a super admin can add a field agent' });
    const phone = String(req.body.phone || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const userId = String(req.body.userId || '').trim();
    let user = null;
    if (userId) user = await User.findById(userId);
    else if (phone) user = await User.findOne({ phone });
    else if (email) user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: 'No KinBech account matches. The agent must sign in first.' });
    if (user.role !== 'user') return res.status(400).json({ message: 'Staff accounts cannot be field agents' });

    let profile = await AgentProfile.findOne({ user: user._id });
    if (profile) {
      profile.active = true;
      if (req.body.area !== undefined) profile.area = String(req.body.area || '').trim();
      await profile.save();
    } else {
      profile = await AgentProfile.create({
        user: user._id,
        active: true,
        area: String(req.body.area || '').trim(),
        createdBy: req.user._id,
        trainingPassed: false,
      });
    }
    recordAudit(req, {
      action: 'agent.create',
      targetType: 'agent',
      targetId: profile._id,
      summary: `Made ${user.name || user.phone || user.email} a field agent`,
    });
    res.status(201).json({
      agent: {
        id: String(profile._id),
        userId: String(user._id),
        name: user.name,
        phone: user.phone || '',
        active: true,
        area: profile.area,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function patchAgent(req, res, next) {
  try {
    if (!isSuper(req.user)) return res.status(403).json({ message: 'Only a super admin can change a field agent' });
    const profile = await AgentProfile.findById(req.params.id).populate('user', 'name phone');
    if (!profile) return res.status(404).json({ message: 'Agent not found' });
    if (req.body.active !== undefined) profile.active = Boolean(req.body.active);
    if (req.body.area !== undefined) profile.area = String(req.body.area || '').trim();
    await profile.save();
    recordAudit(req, {
      action: profile.active ? 'agent.enable' : 'agent.disable',
      targetType: 'agent',
      targetId: profile._id,
      summary: `${profile.active ? 'Turned on' : 'Turned off'} field agent ${profile.user?.name || ''}`.trim(),
    });
    res.json({
      agent: {
        id: String(profile._id),
        userId: String(profile.user?._id || profile.user),
        active: profile.active,
        area: profile.area,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getAgentDetail(req, res, next) {
  try {
    const profile = await AgentProfile.findById(req.params.id).populate('user', 'name phone email avatarUrl').lean();
    if (!profile) return res.status(404).json({ message: 'Agent not found' });
    const userId = profile.user?._id;
    const [stats, dash, assignments, visits, performance, routePlan] = await Promise.all([
      agentStats(userId),
      agentDashboard(userId),
      AgentAssignment.find({ agent: userId }).sort({ createdAt: -1 }).lean(),
      ShopVisit.find({ agent: userId }).sort({ startedAt: -1 }).limit(100).populate('shop', 'name').populate('target', 'name').lean(),
      agentPerformance(userId),
      agentRoutePlan(userId),
    ]);
    res.json({
      agent: {
        id: String(profile._id),
        userId: String(userId),
        name: profile.user?.name || '',
        phone: profile.user?.phone || '',
        email: profile.user?.email || '',
        active: profile.active,
        area: profile.area || '',
        stats,
        performance,
        trainingPassed: trainingPassed(profile),
        trainingScore: profile.trainingScore || 0,
        trainingAttempts: profile.trainingAttempts || 0,
        trainingCompletedAt: profile.trainingCompletedAt,
        streak: presentStreak(profile),
        monthPoints: profile.monthPoints || 0,
        monthBadge: profile.monthBadge || '',
      },
      route: routePlan,
      duty: dash.duty,
      categoryProgress: dash.categoryProgress,
      assignments: assignments.map((row) => ({
        id: String(row._id),
        categories: row.categories || [],
        areas: row.areas || [],
        targetShops: row.targetShops,
        startDate: row.startDate,
        endDate: row.endDate,
        note: row.note || '',
        active: row.active,
      })),
      visits: visits.map((row) => publicVisit(row, { includePrivate: true })),
      canManage: isSuper(req.user),
    });
  } catch (error) {
    next(error);
  }
}

async function listAgentVisits(req, res, next) {
  try {
    const profile = await AgentProfile.findById(req.params.id).lean();
    if (!profile) return res.status(404).json({ message: 'Agent not found' });
    const visits = await ShopVisit.find({ agent: profile.user })
      .sort({ startedAt: -1 })
      .populate('shop', 'name')
      .populate('target', 'name')
      .lean();
    res.json({ visits: visits.map((row) => publicVisit(row, { includePrivate: true })), steps: VISIT_STEPS });
  } catch (error) {
    next(error);
  }
}

async function getAdminVisit(req, res, next) {
  try {
    const visit = await ShopVisit.findById(req.params.visitId)
      .populate('agent', 'name phone')
      .populate('shop', 'name category coordinates address')
      .populate('target', 'name category area')
      .lean();
    if (!visit) return res.status(404).json({ message: 'Visit not found' });
    const timeline = await loadTimeline({ shopId: visit.shop?._id, targetId: visit.target?._id });
    res.json({ visit: publicVisit(visit, { includePrivate: true }), steps: VISIT_STEPS, timeline });
  } catch (error) {
    next(error);
  }
}

async function listAssignments(req, res, next) {
  try {
    const rows = await AgentAssignment.find().populate('agent', 'name phone').sort({ createdAt: -1 }).lean();
    res.json({
      assignments: rows.map((row) => ({
        id: String(row._id),
        agentId: String(row.agent?._id || row.agent),
        agentName: row.agent?.name || '',
        categories: row.categories || [],
        areas: row.areas || [],
        targetShops: row.targetShops,
        startDate: row.startDate,
        endDate: row.endDate,
        note: row.note || '',
        active: row.active,
      })),
    });
  } catch (error) {
    next(error);
  }
}

async function createAssignment(req, res, next) {
  try {
    if (!isSuper(req.user)) return res.status(403).json({ message: 'Only a super admin can assign work' });
    const profile = await AgentProfile.findById(req.body.agentId);
    const agentUserId = profile?.user || req.body.userId;
    if (!agentUserId) return res.status(400).json({ message: 'Pick an agent' });
    const categories = Array.isArray(req.body.categories) ? req.body.categories.map((item) => String(item).trim()).filter(Boolean) : [];
    const areas = Array.isArray(req.body.areas)
      ? req.body.areas.map((item) => String(item).trim()).filter(Boolean)
      : String(req.body.areas || '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
    const overlaps = await assignmentOverlaps(agentUserId, categories, areas);
    const assignment = await AgentAssignment.create({
      agent: agentUserId,
      categories,
      areas,
      targetShops: req.body.targetShops === '' || req.body.targetShops == null ? null : Number(req.body.targetShops),
      startDate: req.body.startDate ? new Date(req.body.startDate) : new Date(),
      endDate: req.body.endDate ? new Date(req.body.endDate) : null,
      note: String(req.body.note || '').trim(),
      createdBy: req.user._id,
      active: true,
    });
    recordAudit(req, {
      action: 'agent.assign',
      targetType: 'assignment',
      targetId: assignment._id,
      summary: `Assigned categories to a field agent`,
      meta: { categories, areas },
    });
    if (categories.length) {
      await recordEvent({
        type: 'assigned',
        by: req.user,
        data: { agent: String(agentUserId), categories, areas },
      });
    }
    res.status(201).json({ assignment: { id: String(assignment._id) }, overlaps });
  } catch (error) {
    next(error);
  }
}

async function patchAssignment(req, res, next) {
  try {
    if (!isSuper(req.user)) return res.status(403).json({ message: 'Only a super admin can change an assignment' });
    const assignment = await AgentAssignment.findById(req.params.id);
    if (!assignment) return res.status(404).json({ message: 'Assignment not found' });
    if (req.body.active !== undefined) assignment.active = Boolean(req.body.active);
    if (Array.isArray(req.body.categories)) assignment.categories = req.body.categories;
    if (req.body.areas !== undefined) {
      assignment.areas = Array.isArray(req.body.areas)
        ? req.body.areas
        : String(req.body.areas)
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
    }
    if (req.body.targetShops !== undefined) assignment.targetShops = req.body.targetShops == null ? null : Number(req.body.targetShops);
    if (req.body.note !== undefined) assignment.note = String(req.body.note || '').trim();
    await assignment.save();
    res.json({ assignment: { id: String(assignment._id), active: assignment.active } });
  } catch (error) {
    next(error);
  }
}

async function listMarketTargets(req, res, next) {
  try {
    const filter = {};
    if (req.query.category) filter.category = req.query.category;
    if (req.query.area) filter.area = req.query.area;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.assigned === 'none') filter.assignedTo = null;
    else if (req.query.assigned) filter.assignedTo = req.query.assigned;
    const rows = await MarketTarget.find(filter)
      .populate('assignedTo', 'name phone')
      .populate('shop', 'name')
      .sort({ updatedAt: -1 })
      .limit(400)
      .lean();
    const coverage = await coverageByCategory();
    res.json({ targets: rows.map((row) => publicTarget(row, { includePrivate: true })), coverage, canManage: isSuper(req.user) });
  } catch (error) {
    next(error);
  }
}

async function createMarketTarget(req, res, next) {
  try {
    if (!isSuper(req.user)) return res.status(403).json({ message: 'Only a super admin can add a market target' });
    const category = String(req.body.category || '').trim();
    if (!category) return res.status(400).json({ message: 'Category is required' });
    let assignedTo = req.body.assignedTo || null;
    if (assignedTo) {
      const profile = await AgentProfile.findOne({ $or: [{ _id: assignedTo }, { user: assignedTo }], active: true });
      assignedTo = profile?.user || null;
    }
    const point = readLatLng(req.body);
    const target = await MarketTarget.create({
      name: String(req.body.name || '').trim(),
      category,
      area: String(req.body.area || '').trim(),
      phone: String(req.body.phone || '').trim(),
      note: String(req.body.note || '').trim(),
      assignedTo,
      status: assignedTo ? 'assigned' : 'planned',
      createdBy: req.user._id,
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
    });
    await recordEvent({
      target: target._id,
      type: 'target_created',
      by: req.user,
      data: { name: target.name, category: target.category },
    });
    if (assignedTo) {
      await recordEvent({ target: target._id, type: 'assigned', by: req.user, data: { assignedTo: String(assignedTo) } });
      recordAudit(req, { action: 'agent.assign', targetType: 'target', targetId: target._id, summary: 'Assigned a market target' });
    }
    res.status(201).json({ target: publicTarget(target, { includePrivate: true }) });
  } catch (error) {
    next(error);
  }
}

async function patchMarketTarget(req, res, next) {
  try {
    if (!isSuper(req.user)) return res.status(403).json({ message: 'Only a super admin can change a market target' });
    const target = await MarketTarget.findById(req.params.id);
    if (!target) return res.status(404).json({ message: 'Target not found' });
    if (req.body.name !== undefined) target.name = String(req.body.name || '').trim();
    if (req.body.category !== undefined) target.category = String(req.body.category || '').trim();
    if (req.body.area !== undefined) target.area = String(req.body.area || '').trim();
    if (req.body.phone !== undefined) target.phone = String(req.body.phone || '').trim();
    if (req.body.note !== undefined) target.note = String(req.body.note || '').trim();
    if (req.body.lat !== undefined || req.body.lng !== undefined) {
      const point = readLatLng({ lat: req.body.lat ?? target.lat, lng: req.body.lng ?? target.lng });
      target.lat = point?.lat ?? null;
      target.lng = point?.lng ?? null;
    }
    if (req.body.assignedTo !== undefined) {
      if (!req.body.assignedTo) {
        target.assignedTo = null;
        if (target.status === 'assigned') target.status = 'planned';
      } else {
        const profile = await AgentProfile.findOne({
          $or: [{ _id: req.body.assignedTo }, { user: req.body.assignedTo }],
          active: true,
        });
        if (!profile) return res.status(400).json({ message: 'Agent not found' });
        target.assignedTo = profile.user;
        if (['planned', 'assigned'].includes(target.status)) target.status = 'assigned';
        await recordEvent({
          target: target._id,
          shop: target.shop,
          type: 'assigned',
          by: req.user,
          data: { assignedTo: String(profile.user) },
        });
        recordAudit(req, { action: 'agent.assign', targetType: 'target', targetId: target._id, summary: 'Assigned a market target' });
      }
    }
    await target.save();
    res.json({ target: publicTarget(target, { includePrivate: true }) });
  } catch (error) {
    next(error);
  }
}

function parseCsv(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const header = lines[0].toLowerCase();
  const start = header.includes('category') ? 1 : 0;
  return lines.slice(start).map((line) => {
    const cols = line.split(',').map((col) => col.replace(/^"|"$/g, '').trim());
    return { name: cols[0] || '', category: cols[1] || '', area: cols[2] || '', phone: cols[3] || '' };
  });
}

async function importMarketTargets(req, res, next) {
  try {
    if (!isSuper(req.user)) return res.status(403).json({ message: 'Only a super admin can import targets' });
    const rows = Array.isArray(req.body.rows) ? req.body.rows : parseCsv(req.body.csv);
    const created = [];
    for (const row of rows.slice(0, 500)) {
      const category = String(row.category || '').trim();
      if (!category) continue;
      const target = await MarketTarget.create({
        name: String(row.name || '').trim(),
        category,
        area: String(row.area || '').trim(),
        phone: String(row.phone || '').trim(),
        status: 'planned',
        createdBy: req.user._id,
      });
      await recordEvent({
        target: target._id,
        type: 'target_created',
        by: req.user,
        data: { imported: true, name: target.name },
      });
      created.push(publicTarget(target, { includePrivate: true }));
    }
    res.status(201).json({ created: created.length, targets: created });
  } catch (error) {
    next(error);
  }
}

async function listOnboardedShops(req, res, next) {
  try {
    const filter = { onboardedBy: { $ne: null } };
    if (req.query.agent) filter.onboardedBy = req.query.agent;
    if (req.query.status === 'raw' || req.query.status === 'complete') filter.onboardingStatus = req.query.status;
    const shops = await Shop.find(filter).populate('onboardedBy', 'name phone').sort({ onboardedAt: -1 }).limit(300).lean();
    const visits = await ShopVisit.find({ shop: { $in: shops.map((shop) => shop._id) }, status: 'submitted' })
      .sort({ startedAt: -1 })
      .lean();
    const lastByShop = new Map();
    visits.forEach((visit) => {
      const key = String(visit.shop);
      if (!lastByShop.has(key)) lastByShop.set(key, visit);
    });
    let rows = shops.map((shop) => {
      const last = lastByShop.get(String(shop._id));
      const followUp = Boolean(last?.nextVisitAt && new Date(last.nextVisitAt) <= new Date()) || last?.interest === 'cold';
      return {
        id: String(shop._id),
        name: shop.name,
        category: shop.category,
        onboardingStatus: shop.onboardingStatus || 'raw',
        onboardedAt: shop.onboardedAt,
        agentId: shop.onboardedBy ? String(shop.onboardedBy._id || shop.onboardedBy) : null,
        agentName: shop.onboardedBy?.name || '',
        interest: last?.interest || '',
        nextVisitAt: last?.nextVisitAt || null,
        followUp,
        itemCount: last?.itemCount || 0,
      };
    });
    if (req.query.interest) rows = rows.filter((row) => row.interest === req.query.interest);
    if (req.query.followUp === '1') rows = rows.filter((row) => row.followUp);
    res.json({ shops: rows });
  } catch (error) {
    next(error);
  }
}

async function followUpQueue(req, res, next) {
  try {
    const visits = await ShopVisit.find({
      status: 'submitted',
      nextVisitAt: { $ne: null, $lte: new Date(Date.now() + 24 * 60 * 60 * 1000) },
    })
      .sort({ nextVisitAt: 1 })
      .populate('agent', 'name')
      .populate('shop', 'name category onboardingStatus')
      .populate('target', 'name category area')
      .limit(200)
      .lean();
    res.json({
      items: visits.map((visit) => ({
        visitId: String(visit._id),
        shopId: visit.shop ? String(visit.shop._id) : null,
        shopName: visit.shop?.name || visit.target?.name || '',
        category: visit.shop?.category || visit.target?.category || '',
        agentName: visit.agent?.name || '',
        nextVisitAt: visit.nextVisitAt,
        interest: visit.interest,
        shopkeeperName: visit.shopkeeperName,
        shopkeeperPhone: visit.shopkeeperPhone,
      })),
    });
  } catch (error) {
    next(error);
  }
}

async function agentMatrix(req, res, next) {
  try {
    const [profiles, targets, shops, categories, assignments] = await Promise.all([
      AgentProfile.find({ active: true }).populate('user', 'name').lean(),
      MarketTarget.find().select('category assignedTo status').lean(),
      Shop.find({ onboardedBy: { $ne: null } }).select('category onboardedBy onboardingStatus').lean(),
      Category.find({ type: 'shop', isActive: true }).select('name').lean(),
      AgentAssignment.find({ active: true }).lean(),
    ]);
    const agents = profiles.map((profile) => ({
      id: String(profile._id),
      userId: String(profile.user?._id || profile.user),
      name: profile.user?.name || '',
    }));
    const cats = [...new Set([...categories.map((cat) => cat.name), ...targets.map((row) => row.category), ...shops.map((row) => row.category)])];
    const cells = {};
    cats.forEach((category) => {
      cells[category] = {};
      agents.forEach((agent) => {
        cells[category][agent.userId] = { planned: 0, onboarded: 0, complete: 0 };
      });
    });
    targets.forEach((target) => {
      const agentId = target.assignedTo ? String(target.assignedTo) : null;
      if (agentId && cells[target.category]?.[agentId]) cells[target.category][agentId].planned += 1;
    });
    shops.forEach((shop) => {
      const agentId = String(shop.onboardedBy);
      if (!cells[shop.category]) cells[shop.category] = {};
      if (!cells[shop.category][agentId]) cells[shop.category][agentId] = { planned: 0, onboarded: 0, complete: 0 };
      cells[shop.category][agentId].onboarded += 1;
      if (shop.onboardingStatus === 'complete') cells[shop.category][agentId].complete += 1;
    });
    const assignedCats = new Set(assignments.flatMap((row) => row.categories || []));
    const unassignedCategories = cats.filter((category) => !assignedCats.has(category));
    res.json({ agents, categories: cats, cells, unassignedCategories });
  } catch (error) {
    next(error);
  }
}

async function exportAgents(req, res, next) {
  try {
    const kind = String(req.query.kind || 'visits');
    let csv = '';
    if (kind === 'targets') {
      const rows = await MarketTarget.find().populate('assignedTo', 'name').lean();
      csv = ['name,category,area,phone,status,assignedTo', ...rows.map((row) =>
        [row.name, row.category, row.area, row.phone, row.status, row.assignedTo?.name || ''].map(csvEscape).join(',')
      )].join('\n');
    } else if (kind === 'shops') {
      const rows = await Shop.find({ onboardedBy: { $ne: null } }).populate('onboardedBy', 'name').lean();
      csv = ['name,category,status,agent,onboardedAt', ...rows.map((row) =>
        [row.name, row.category, row.onboardingStatus, row.onboardedBy?.name || '', row.onboardedAt || ''].map(csvEscape).join(',')
      )].join('\n');
    } else {
      const rows = await ShopVisit.find({ status: 'submitted' }).populate('agent', 'name').populate('shop', 'name').lean();
      csv = ['agent,shop,startedAt,outcome,interest,itemCount,gpsFar,shopkeeperPhone', ...rows.map((row) =>
        [row.agent?.name || '', row.shop?.name || '', row.startedAt, row.outcome, row.interest, row.itemCount, row.gpsFar, row.shopkeeperPhone].map(csvEscape).join(',')
      )].join('\n');
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kinbech-field-${kind}.csv"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
}

async function shopTimeline(req, res, next) {
  try {
    const shop = await Shop.findById(req.params.shopId).lean();
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    const target = await MarketTarget.findOne({ shop: shop._id }).lean();
    const timeline = await loadTimeline({ shopId: shop._id, targetId: target?._id });
    const visits = await ShopVisit.find({ shop: shop._id }).sort({ startedAt: -1 }).lean();
    res.json({
      shop: {
        id: String(shop._id),
        name: shop.name,
        onboardingStatus: shop.onboardingStatus,
        onboardedBy: shop.onboardedBy ? String(shop.onboardedBy) : null,
      },
      timeline,
      visits: visits.map((row) => publicVisit(row, { includePrivate: true })),
    });
  } catch (error) {
    next(error);
  }
}

async function resolveAgentUserId(id) {
  const profile = await AgentProfile.findOne({ $or: [{ _id: id }, { user: id }] }).lean();
  return profile?.user || null;
}

async function agentRoutes(req, res, next) {
  try {
    const agentUserId = await resolveAgentUserId(req.query.agentId || req.params.id);
    if (!agentUserId) return res.status(400).json({ message: 'Pick an agent' });
    const plan = await agentRoutePlan(agentUserId);
    res.json({ agentId: String(agentUserId), ...plan });
  } catch (error) {
    next(error);
  }
}

async function agentPerformanceBoard(req, res, next) {
  try {
    res.json(await performanceBoard());
  } catch (error) {
    next(error);
  }
}

async function agentLeaderboard(req, res, next) {
  try {
    res.json(await refreshLeaderboard());
  } catch (error) {
    next(error);
  }
}

async function photoReviewQueue(req, res, next) {
  try {
    const status = String(req.query.status || 'pending');
    res.json({ reviews: await listPhotoReviews({ status: status === 'all' ? '' : status }) });
  } catch (error) {
    next(error);
  }
}

async function randomPhoto(req, res, next) {
  try {
    const review = await randomPhotoReview();
    res.json({ review });
  } catch (error) {
    next(error);
  }
}

async function patchPhotoReview(req, res, next) {
  try {
    if (!isSuper(req.user) && req.user?.role !== 'admin') {
      return res.status(403).json({ message: 'Only Super Admin or admin can review visit photos' });
    }
    const review = await reviewPhoto(req.params.id, {
      status: req.body.status,
      note: req.body.note,
      adminId: req.user._id,
    });
    res.json({ review });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
}

async function agentAlerts(req, res, next) {
  try {
    res.json({ alerts: await listAlerts({ status: req.query.status }) });
  } catch (error) {
    next(error);
  }
}

async function patchAgentAlert(req, res, next) {
  try {
    const alert = await acknowledgeAlert(req.params.id);
    res.json({ alert });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
}

async function shopCategories(req, res, next) {
  try {
    const categories = await Category.find({ type: 'shop', isActive: true }).select('name').sort({ sortOrder: 1, name: 1 }).lean();
    res.json({ categories: categories.map((cat) => cat.name) });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listAgents,
  createAgent,
  patchAgent,
  getAgentDetail,
  listAgentVisits,
  getAdminVisit,
  listAssignments,
  createAssignment,
  patchAssignment,
  listMarketTargets,
  createMarketTarget,
  patchMarketTarget,
  importMarketTargets,
  listOnboardedShops,
  followUpQueue,
  agentMatrix,
  exportAgents,
  shopTimeline,
  shopCategories,
  agentRoutes,
  agentPerformanceBoard,
  agentLeaderboard,
  photoReviewQueue,
  randomPhoto,
  patchPhotoReview,
  agentAlerts,
  patchAgentAlert,
};
