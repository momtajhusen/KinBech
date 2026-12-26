const MarketTarget = require('../models/MarketTarget');
const ShopVisit = require('../models/ShopVisit');
const Shop = require('../models/Shop');
const {
  VISIT_STEPS,
  STEP_KEYS,
  OBJECTIONS,
  geoOf,
  emptySteps,
  markStep,
  recordEvent,
  refreshAutoSteps,
  requiredStepsDone,
  shopIsComplete,
  gpsCheck,
  publicTarget,
  publicVisit,
  loadTimeline,
  agentDashboard,
  requireActiveAgent,
} = require('../utils/fieldAgents');

function fail(res, error) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  throw error;
}

async function withAgent(req, res, next, work) {
  try {
    const ctx = await requireActiveAgent(req.user);
    return await work(ctx);
  } catch (error) {
    if (error.status) return fail(res, error);
    return next(error);
  }
}

async function ownVisit(req) {
  const visit = await ShopVisit.findOne({ _id: req.params.id, agent: req.user._id });
  if (!visit) {
    const error = new Error('Visit not found');
    error.status = 404;
    throw error;
  }
  return visit;
}

async function getAgentHome(req, res, next) {
  return withAgent(req, res, next, async () => {
    res.json(await agentDashboard(req.user._id));
  });
}

async function listAgentTargets(req, res, next) {
  return withAgent(req, res, next, async () => {
    const rows = await MarketTarget.find({
      $or: [{ assignedTo: req.user._id }, { assignedTo: null }],
    })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean();
    res.json({ targets: rows.map((row) => publicTarget(row, { includePrivate: true })), steps: VISIT_STEPS });
  });
}

async function createWalkInTarget(req, res, next) {
  return withAgent(req, res, next, async () => {
    const category = String(req.body.category || '').trim();
    if (!category) return res.status(400).json({ message: 'Category is required' });
    const target = await MarketTarget.create({
      name: String(req.body.name || '').trim(),
      category,
      area: String(req.body.area || '').trim(),
      phone: String(req.body.phone || '').trim(),
      note: String(req.body.note || '').trim(),
      assignedTo: req.user._id,
      status: 'assigned',
      createdBy: req.user._id,
      walkIn: true,
    });
    await recordEvent({
      target: target._id,
      type: 'target_created',
      by: req.user,
      data: { walkIn: true, name: target.name, category: target.category },
    });
    await recordEvent({
      target: target._id,
      type: 'assigned',
      by: req.user,
      data: { assignedTo: String(req.user._id) },
    });
    res.status(201).json({ target: publicTarget(target, { includePrivate: true }) });
  });
}

async function claimTarget(req, res, next) {
  return withAgent(req, res, next, async () => {
    const target = await MarketTarget.findById(req.params.id);
    if (!target) return res.status(404).json({ message: 'Target not found' });
    if (target.assignedTo && String(target.assignedTo) !== String(req.user._id)) {
      return res.status(403).json({ message: 'This shop is assigned to another agent' });
    }
    if (!target.assignedTo) {
      target.assignedTo = req.user._id;
      if (target.status === 'planned') target.status = 'assigned';
      await target.save();
      await recordEvent({
        target: target._id,
        shop: target.shop,
        type: 'assigned',
        by: req.user,
        data: { claimed: true },
      });
    }
    res.json({ target: publicTarget(target, { includePrivate: true }) });
  });
}

async function lookupShop(req, res, next) {
  return withAgent(req, res, next, async () => {
    const phone = String(req.query.phone || '').trim();
    const q = String(req.query.q || '').trim();
    const filter = { status: 'active' };
    if (phone) filter.phone = phone;
    else if (q) filter.name = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    else return res.json({ shops: [] });
    const shops = await Shop.find(filter).select('name category phone address location logo openingHours coordinates owner').limit(10).lean();
    res.json({
      shops: shops.map((shop) => ({
        id: String(shop._id),
        name: shop.name,
        category: shop.category,
        phone: shop.phone || '',
        address: shop.address || shop.location || '',
        logo: shop.logo || '',
        openingHours: shop.openingHours || '',
      })),
    });
  });
}

async function startVisit(req, res, next) {
  return withAgent(req, res, next, async () => {
    const startGeo = geoOf(req.body.startGeo || req.body.geo);
    if (startGeo.lat == null) return res.status(400).json({ message: 'GPS is required to start a visit' });

    if (req.body.clientId) {
      const existing = await ShopVisit.findOne({ agent: req.user._id, clientId: String(req.body.clientId) });
      if (existing) {
        await refreshAutoSteps(existing);
        await existing.save();
        return res.json({ visit: publicVisit(existing, { includePrivate: true }) });
      }
    }

    let target = null;
    if (req.body.targetId) {
      target = await MarketTarget.findById(req.body.targetId);
      if (!target) return res.status(404).json({ message: 'Target not found' });
      if (target.assignedTo && String(target.assignedTo) !== String(req.user._id)) {
        return res.status(403).json({ message: 'This shop is assigned to another agent' });
      }
      if (!target.assignedTo) {
        target.assignedTo = req.user._id;
        target.status = 'assigned';
        await target.save();
        await recordEvent({ target: target._id, type: 'assigned', by: req.user, data: { claimed: true } });
      }
    }

    let shop = null;
    const shopId = req.body.shopId || target?.shop;
    if (shopId) shop = await Shop.findById(shopId);

    const visit = await ShopVisit.create({
      agent: req.user._id,
      target: target?._id || null,
      shop: shop?._id || null,
      shopkeeperName: String(req.body.shopkeeperName || '').trim(),
      shopkeeperPhone: String(req.body.shopkeeperPhone || target?.phone || '').trim(),
      startedAt: req.body.startedAt ? new Date(req.body.startedAt) : new Date(),
      startGeo,
      steps: emptySteps(),
      clientId: String(req.body.clientId || ''),
      status: 'draft',
    });
    markStep(visit, 'visit_started', { done: true });
    await refreshAutoSteps(visit);
    await visit.save();

    if (target && !['onboarded', 'refused', 'not_interested'].includes(target.status)) {
      target.status = 'visited';
      if (shop && !target.shop) target.shop = shop._id;
      await target.save();
    }

    await recordEvent({
      shop: shop?._id,
      target: target?._id,
      visit: visit._id,
      type: 'visit_started',
      by: req.user,
      data: { startGeo, startedAt: visit.startedAt },
    });

    res.status(201).json({ visit: publicVisit(visit, { includePrivate: true }), steps: VISIT_STEPS });
  });
}

async function getVisit(req, res, next) {
  return withAgent(req, res, next, async () => {
    const visit = await ownVisit(req);
    await refreshAutoSteps(visit);
    await visit.save();
    const shop = visit.shop ? await Shop.findById(visit.shop).select('name category logo address location openingHours phone coordinates').lean() : null;
    res.json({
      visit: publicVisit(visit, { includePrivate: true }),
      steps: VISIT_STEPS,
      shop: shop
        ? {
            id: String(shop._id),
            name: shop.name,
            category: shop.category,
            logo: shop.logo,
            address: shop.address || shop.location || '',
            openingHours: shop.openingHours,
            itemCount: visit.itemCount,
          }
        : null,
    });
  });
}

async function patchVisit(req, res, next) {
  return withAgent(req, res, next, async () => {
    const visit = await ownVisit(req);
    if (visit.status === 'submitted') return res.status(400).json({ message: 'This visit is already submitted' });

    if (req.body.shopId) {
      const shop = await Shop.findById(req.body.shopId);
      if (!shop) return res.status(404).json({ message: 'Shop not found' });
      visit.shop = shop._id;
      if (visit.target) {
        const target = await MarketTarget.findById(visit.target);
        if (target && !target.shop) {
          target.shop = shop._id;
          await target.save();
        }
      }
    }
    if (req.body.shopkeeperName !== undefined) visit.shopkeeperName = String(req.body.shopkeeperName || '').trim();
    if (req.body.shopkeeperPhone !== undefined) visit.shopkeeperPhone = String(req.body.shopkeeperPhone || '').trim();
    if (req.body.consent !== undefined) visit.consent = Boolean(req.body.consent);
    if (req.body.interest !== undefined) visit.interest = ['hot', 'warm', 'cold'].includes(req.body.interest) ? req.body.interest : '';
    if (req.body.techComfort !== undefined) {
      visit.techComfort = ['easy', 'needs_help', 'cannot'].includes(req.body.techComfort) ? req.body.techComfort : '';
    }
    if (Array.isArray(req.body.objections)) {
      visit.objections = req.body.objections.filter((item) => OBJECTIONS.includes(item));
    }
    if (req.body.firstReaction !== undefined) visit.firstReaction = String(req.body.firstReaction || '').trim().slice(0, 200);
    if (req.body.agentNote !== undefined) visit.agentNote = String(req.body.agentNote || '').trim().slice(0, 400);
    if (req.body.nextVisitAt !== undefined) visit.nextVisitAt = req.body.nextVisitAt ? new Date(req.body.nextVisitAt) : null;
    if (req.body.outcome !== undefined) {
      visit.outcome = ['onboarded', 'refused', 'not_interested'].includes(req.body.outcome) ? req.body.outcome : '';
    }
    if (req.body.endGeo) visit.endGeo = geoOf(req.body.endGeo);

    await refreshAutoSteps(visit);
    await visit.save();
    res.json({ visit: publicVisit(visit, { includePrivate: true }) });
  });
}

async function patchVisitStep(req, res, next) {
  return withAgent(req, res, next, async () => {
    const visit = await ownVisit(req);
    if (visit.status === 'submitted') return res.status(400).json({ message: 'This visit is already submitted' });
    const key = String(req.params.key || '');
    if (!STEP_KEYS.has(key) || key === 'visit_started' || key === 'visit_submitted' || key === 'items_20' || key === 'store_profile') {
      return res.status(400).json({ message: 'This step is filled automatically' });
    }
    const meta = VISIT_STEPS.find((step) => step.key === key);
    const photoUrl = req.body.photoUrl !== undefined ? String(req.body.photoUrl || '') : undefined;
    if (meta.proof === 'photo' && req.body.done && !(photoUrl || visit.steps.find((step) => step.key === key)?.photoUrl)) {
      return res.status(400).json({ message: 'A photo is required for this step' });
    }
    markStep(visit, key, {
      done: req.body.done !== undefined ? Boolean(req.body.done) : true,
      photoUrl,
      note: req.body.note,
    });
    if (photoUrl && !visit.photos.includes(photoUrl)) visit.photos.push(photoUrl);
    await refreshAutoSteps(visit);
    await visit.save();
    await recordEvent({
      shop: visit.shop,
      target: visit.target,
      visit: visit._id,
      type: 'step_done',
      by: req.user,
      data: { key, photoUrl: photoUrl || '', done: true },
    });
    res.json({ visit: publicVisit(visit, { includePrivate: true }) });
  });
}

async function submitVisit(req, res, next) {
  return withAgent(req, res, next, async ({ settings }) => {
    const visit = await ownVisit(req);
    if (visit.status === 'submitted') {
      return res.json({ visit: publicVisit(visit, { includePrivate: true }) });
    }
    if (req.body.endGeo) visit.endGeo = geoOf(req.body.endGeo);
    if (req.body.interest) visit.interest = req.body.interest;
    if (req.body.techComfort) visit.techComfort = req.body.techComfort;
    if (req.body.firstReaction) visit.firstReaction = String(req.body.firstReaction).trim().slice(0, 200);
    if (req.body.agentNote) visit.agentNote = String(req.body.agentNote).trim().slice(0, 400);
    if (req.body.nextVisitAt) visit.nextVisitAt = new Date(req.body.nextVisitAt);
    if (req.body.outcome) visit.outcome = req.body.outcome;
    if (req.body.shopkeeperName) visit.shopkeeperName = String(req.body.shopkeeperName).trim();
    if (req.body.shopkeeperPhone) visit.shopkeeperPhone = String(req.body.shopkeeperPhone).trim();
    if (req.body.consent !== undefined) visit.consent = Boolean(req.body.consent);
    if (Array.isArray(req.body.objections)) visit.objections = req.body.objections.filter((item) => OBJECTIONS.includes(item));
    if (req.body.shopId) visit.shop = req.body.shopId;

    const { shop } = await refreshAutoSteps(visit);
    const outcome = visit.outcome || (requiredStepsDone(visit) ? 'onboarded' : '');
    if (!['onboarded', 'refused', 'not_interested'].includes(outcome)) {
      return res.status(400).json({ message: 'Choose onboarded, refused, or not interested' });
    }
    visit.outcome = outcome;

    if (outcome === 'onboarded') {
      if (!visit.consent || !visit.shopkeeperName || !visit.shopkeeperPhone) {
        return res.status(400).json({ message: 'Shopkeeper consent, name and phone are required' });
      }
      if (!visit.interest || !visit.techComfort || !visit.firstReaction) {
        return res.status(400).json({ message: 'Fill interest and behaviour before submit' });
      }
      if (!visit.nextVisitAt) return res.status(400).json({ message: 'Next visit date is required' });
      const missing = VISIT_STEPS.filter((meta) => meta.required && meta.key !== 'visit_submitted' && meta.key !== 'items_20' && meta.key !== 'store_profile')
        .filter((meta) => {
          const step = visit.steps.find((row) => row.key === meta.key);
          if (!step?.done) return true;
          if (meta.proof === 'photo' && !step.photoUrl) return true;
          return false;
        })
        .map((meta) => meta.key);
      if (missing.length) {
        return res.status(400).json({ message: 'Finish every required step before submit', missing });
      }
    }

    const gps = gpsCheck(visit, shop, settings.gpsFlagMeters);
    visit.gpsFar = gps.gpsFar;
    visit.gpsDistanceM = gps.gpsDistanceM;
    visit.endedAt = new Date();
    visit.status = 'submitted';
    markStep(visit, 'visit_submitted', { done: true });
    await visit.save();

    if (visit.target) {
      const target = await MarketTarget.findById(visit.target);
      if (target) {
        if (outcome === 'onboarded') target.status = 'onboarded';
        else if (outcome === 'refused') target.status = 'refused';
        else if (outcome === 'not_interested') target.status = 'not_interested';
        if (visit.shop && !target.shop) target.shop = visit.shop;
        await target.save();
      }
    }

    if (visit.shop && outcome === 'onboarded') {
      const shopDoc = await Shop.findById(visit.shop);
      if (shopDoc) {
        if (!shopDoc.onboardedBy) {
          shopDoc.onboardedBy = req.user._id;
          shopDoc.onboardedAt = new Date();
          shopDoc.firstVisitId = visit._id;
        }
        shopDoc.onboardingStatus = shopIsComplete(visit, settings) ? 'complete' : 'raw';
        await shopDoc.save();
        if (shopDoc.onboardingStatus === 'complete') {
          await recordEvent({
            shop: shopDoc._id,
            target: visit.target,
            visit: visit._id,
            type: 'shop_complete',
            by: req.user,
            data: { itemCount: visit.itemCount },
          });
        }
      }
    }

    await recordEvent({
      shop: visit.shop,
      target: visit.target,
      visit: visit._id,
      type: 'visit_submitted',
      by: req.user,
      data: {
        outcome,
        gpsFar: visit.gpsFar,
        gpsDistanceM: visit.gpsDistanceM,
        itemCount: visit.itemCount,
        endGeo: visit.endGeo,
      },
    });

    res.json({
      visit: publicVisit(visit, { includePrivate: true }),
      complete: Boolean(visit.shop) && shopIsComplete(visit, settings),
      gpsFar: visit.gpsFar,
    });
  });
}

async function listAgentShops(req, res, next) {
  return withAgent(req, res, next, async () => {
    const dash = await agentDashboard(req.user._id);
    res.json({ shops: dash.shops });
  });
}

async function getAgentShop(req, res, next) {
  return withAgent(req, res, next, async () => {
    const shop = await Shop.findById(req.params.id).lean();
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    const mine = await ShopVisit.exists({ agent: req.user._id, shop: shop._id });
    if (!mine && String(shop.onboardedBy || '') !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only open shops you visited' });
    }
    const visits = await ShopVisit.find({ agent: req.user._id, shop: shop._id }).sort({ startedAt: -1 }).lean();
    const timeline = await loadTimeline({ shopId: shop._id, targetId: visits[0]?.target });
    res.json({
      shop: {
        id: String(shop._id),
        name: shop.name,
        category: shop.category,
        onboardingStatus: shop.onboardingStatus || '',
        onboardedAt: shop.onboardedAt,
        itemCount: visits[0]?.itemCount || 0,
      },
      visits: visits.map((row) => publicVisit(row, { includePrivate: true })),
      timeline,
    });
  });
}

async function getAgentReport(req, res, next) {
  return withAgent(req, res, next, async () => {
    const dash = await agentDashboard(req.user._id);
    res.json({ today: dash.today, week: dash.week, categoryProgress: dash.categoryProgress, duty: dash.duty });
  });
}

async function syncVisit(req, res, next) {
  req.body = req.body || {};
  if (!req.body.clientId) req.body.clientId = req.body.localId;
  return startVisit(req, res, next);
}

module.exports = {
  getAgentHome,
  listAgentTargets,
  createWalkInTarget,
  claimTarget,
  lookupShop,
  startVisit,
  getVisit,
  patchVisit,
  patchVisitStep,
  submitVisit,
  listAgentShops,
  getAgentShop,
  getAgentReport,
  syncVisit,
};
