const MarketTarget = require('../models/MarketTarget');
const ShopVisit = require('../models/ShopVisit');
const Shop = require('../models/Shop');
const User = require('../models/User');
const { normalizePhone } = require('../utils/phone');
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
  getFieldAgentSettings,
} = require('../utils/fieldAgents');
const { MAX_PHOTOS, readRateListPhoto } = require('../utils/rateList');
const { reserveAiCall, refundAiCall } = require('../utils/aiQuota');
const {
  publicTraining,
  submitTraining,
  supervisionHome,
  requireTrainedAgent,
  checkVisitFence,
  recordStreak,
  queueVisitPhotos,
  flaggedPhotosForAgent,
} = require('../utils/agentSupervision');
const AgentPhotoReview = require('../models/AgentPhotoReview');

function fail(res, error) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  throw error;
}

async function findUserByPhone(phone) {
  const raw = String(phone || '').trim();
  if (!raw) return null;
  const normalized = normalizePhone(raw);
  const local = normalized.startsWith('+977') ? normalized.slice(4) : '';
  const phones = [...new Set([raw, normalized, local].filter(Boolean))];
  return User.findOne({ phone: { $in: phones }, role: 'user', status: { $ne: 'suspended' } })
    .select('_id name phone avatarUrl')
    .lean();
}

async function visitContact(visit, shop) {
  let user = null;
  if (shop?.owner) {
    user = await User.findById(shop.owner).select('_id name phone avatarUrl role status').lean();
    if (user && (user.role !== 'user' || user.status === 'suspended')) user = null;
  }
  if (!user) user = await findUserByPhone(visit.shopkeeperPhone || shop?.phone);
  if (!user) {
    return {
      userId: null,
      name: visit.shopkeeperName || shop?.name || '',
      phone: visit.shopkeeperPhone || shop?.phone || '',
      image: '',
      canChat: false,
    };
  }
  return {
    userId: String(user._id),
    name: user.name || visit.shopkeeperName || shop?.name || '',
    phone: user.phone || visit.shopkeeperPhone || '',
    image: user.avatarUrl || '',
    canChat: true,
  };
}

async function stampTargetPoint(target, shop, startGeo) {
  if (!target || target.lat != null) return;
  const point =
    (shop?.coordinates?.lat != null && shop?.coordinates?.lng != null
      ? { lat: shop.coordinates.lat, lng: shop.coordinates.lng }
      : null) || (startGeo?.lat != null ? { lat: startGeo.lat, lng: startGeo.lng } : null);
  if (!point) return;
  target.lat = point.lat;
  target.lng = point.lng;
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

async function withVisitAgent(req, res, next, work) {
  return withAgent(req, res, next, async (ctx) => {
    await requireTrainedAgent(req.user);
    return work(ctx);
  });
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
    const dash = await agentDashboard(req.user._id);
    const extra = await supervisionHome(req.user._id);
    const settings = await getFieldAgentSettings();
    res.json({ ...dash, ...extra, rateListEnabled: settings.rateListEnabled === true });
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
  return withVisitAgent(req, res, next, async () => {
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
  return withVisitAgent(req, res, next, async () => {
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
  return withVisitAgent(req, res, next, async () => {
    const startGeo = geoOf(req.body.startGeo || req.body.geo);
    if (startGeo.lat == null) return res.status(400).json({ message: 'GPS is required to start a visit' });

    if (req.body.clientId) {
      const existing = await ShopVisit.findOne({ agent: req.user._id, clientId: String(req.body.clientId) });
      if (existing) {
        await refreshAutoSteps(existing);
        await existing.save();
        const existingShop = existing.shop ? await Shop.findById(existing.shop).lean() : null;
        return res.json({
          visit: publicVisit(existing, { includePrivate: true }),
          contact: await visitContact(existing, existingShop),
        });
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
      await stampTargetPoint(target, shop, startGeo);
      await target.save();
    } else if (target) {
      await stampTargetPoint(target, shop, startGeo);
      if (target.isModified()) await target.save();
    }

    await recordEvent({
      shop: shop?._id,
      target: target?._id,
      visit: visit._id,
      type: 'visit_started',
      by: req.user,
      data: { startGeo, startedAt: visit.startedAt },
    });
    await checkVisitFence({ agent: req.user, visit, geo: startGeo, shop, target });

    res.status(201).json({
      visit: publicVisit(visit, { includePrivate: true }),
      steps: VISIT_STEPS,
      contact: await visitContact(visit, shop),
    });
  });
}

async function getVisit(req, res, next) {
  return withVisitAgent(req, res, next, async () => {
    const visit = await ownVisit(req);
    await refreshAutoSteps(visit);
    await visit.save();
    const shop = visit.shop
      ? await Shop.findById(visit.shop).select('name category logo address location openingHours phone coordinates owner area').lean()
      : null;
    if (visit.status === 'draft') {
      await checkVisitFence({ agent: req.user, visit, geo: visit.startGeo, shop, target: visit.target ? await MarketTarget.findById(visit.target).lean() : null });
    }
    const photoReviews = await AgentPhotoReview.find({ visit: visit._id }).lean();
    res.json({
      visit: publicVisit(visit, { includePrivate: true }),
      steps: VISIT_STEPS,
      contact: await visitContact(visit, shop),
      photoReviews: photoReviews.map((row) => ({
        id: String(row._id),
        stepKey: row.stepKey,
        photoUrl: row.photoUrl,
        status: row.status,
        note: row.note || '',
      })),
      shop: shop
        ? {
            id: String(shop._id),
            name: shop.name,
            category: shop.category,
            logo: shop.logo,
            address: shop.address || shop.location || '',
            openingHours: shop.openingHours,
            ownerId: shop.owner ? String(shop.owner) : null,
            itemCount: visit.itemCount,
          }
        : null,
      rateListEnabled: (await getFieldAgentSettings()).rateListEnabled === true,
      statusPosterEnabled: (await require('../utils/platformSettings').getPlatformSettings()).statusPoster?.enabled === true,
    });
  });
}

async function downloadVisitStatusPoster(req, res, next) {
  return withVisitAgent(req, res, next, async () => {
    const visit = await ownVisit(req);
    if (!visit.shop) return res.status(400).json({ message: 'Link the KinBech shop before making a status poster.', code: 'SHOP_REQUIRED' });
    const shop = await Shop.findById(visit.shop);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    const { sendStatusPoster } = require('./shopStorefrontController');
    return sendStatusPoster(req, res, shop);
  });
}

async function readVisitRateList(req, res, next) {
  return withVisitAgent(req, res, next, async () => {
    const settings = await getFieldAgentSettings();
    if (!settings.rateListEnabled) {
      return res.status(403).json({ message: 'Rate list photos are turned off.', code: 'RATE_LIST_DISABLED' });
    }
    const visit = await ownVisit(req);
    if (visit.status === 'submitted') return res.status(400).json({ message: 'This visit is already submitted' });
    if (!visit.shop) return res.status(400).json({ message: 'Link the KinBech shop before reading a rate list.', code: 'SHOP_REQUIRED' });

    const photos = Array.isArray(req.body?.photos) ? req.body.photos.slice(0, MAX_PHOTOS) : [];
    if (!photos.length) return res.status(400).json({ message: 'Add at least one rate list photo.' });

    const prepared = [];
    for (const photo of photos) {
      let data = String(photo?.data || photo?.image || '').replace(/\s/g, '');
      const mimeType = String(photo?.mimeType || 'image/jpeg').toLowerCase();
      if (data.startsWith('data:')) data = data.split(',')[1] || '';
      if (!data) return res.status(400).json({ message: 'Invalid image data' });
      if (data.length > 8 * 1024 * 1024) return res.status(413).json({ message: 'Image too large for AI analysis' });
      prepared.push({ data, mimeType });
    }

    const lines = [];
    const photosOut = [];
    let model = '';
    for (let index = 0; index < prepared.length; index += 1) {
      const quota = await reserveAiCall(req.user._id);
      if (!quota.ok) {
        res.setHeader('Retry-After', String(quota.body.retryAfter));
        return res.status(quota.status).json(quota.body);
      }
      try {
        const read = await readRateListPhoto({
          data: prepared[index].data,
          mimeType: prepared[index].mimeType,
          userId: String(req.user._id),
          photoIndex: index,
        });
        model = read.model || model;
        photosOut.push({ photoIndex: index, truncated: read.truncated, photoIssue: read.photoIssue || '' });
        lines.push(...read.lines);
      } catch (error) {
        await refundAiCall(req.user._id, quota.day);
        const status = error.status === 429 || error.status === 503 ? error.status : 502;
        return res.status(status).json({ message: error.message || 'Could not read the rate list' });
      }
    }

    res.json({
      shopId: String(visit.shop),
      visitId: String(visit._id),
      lines,
      ready: lines.filter((line) => !line.check),
      check: lines.filter((line) => line.check),
      photos: photosOut,
      model,
    });
  });
}

async function patchVisit(req, res, next) {
  return withVisitAgent(req, res, next, async () => {
    const visit = await ownVisit(req);
    if (visit.status === 'submitted') return res.status(400).json({ message: 'This visit is already submitted' });

    if (req.body.shopId) {
      const shop = await Shop.findById(req.body.shopId);
      if (!shop) return res.status(404).json({ message: 'Shop not found' });
      visit.shop = shop._id;
      if (visit.target) {
        const target = await MarketTarget.findById(visit.target);
        if (target) {
          if (!target.shop) target.shop = shop._id;
          await stampTargetPoint(target, shop, visit.startGeo);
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
    const shop = visit.shop ? await Shop.findById(visit.shop).lean() : null;
    if (req.body.endGeo) {
      await checkVisitFence({
        agent: req.user,
        visit,
        geo: visit.endGeo,
        shop,
        target: visit.target ? await MarketTarget.findById(visit.target).lean() : null,
      });
    }
    res.json({ visit: publicVisit(visit, { includePrivate: true }), contact: await visitContact(visit, shop) });
  });
}

async function patchVisitStep(req, res, next) {
  return withVisitAgent(req, res, next, async () => {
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
  return withVisitAgent(req, res, next, async ({ settings }) => {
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
    await queueVisitPhotos(visit);
    const streak = await recordStreak(req.user._id);
    await checkVisitFence({
      agent: req.user,
      visit,
      geo: visit.endGeo?.lat != null ? visit.endGeo : visit.startGeo,
      shop,
      target: visit.target ? await MarketTarget.findById(visit.target).lean() : null,
    });

    res.json({
      visit: publicVisit(visit, { includePrivate: true }),
      complete: Boolean(visit.shop) && shopIsComplete(visit, settings),
      gpsFar: visit.gpsFar,
      streak,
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

async function getTraining(req, res, next) {
  return withAgent(req, res, next, async ({ profile }) => {
    res.json({
      ...publicTraining(),
      passed: profile.trainingPassed !== false,
      score: profile.trainingScore || 0,
      attempts: profile.trainingAttempts || 0,
    });
  });
}

async function postTraining(req, res, next) {
  return withAgent(req, res, next, async ({ profile }) => {
    const result = await submitTraining(profile, req.body.answers);
    res.json(result);
  });
}

async function getFlaggedPhotos(req, res, next) {
  return withAgent(req, res, next, async () => {
    res.json({ photos: await flaggedPhotosForAgent(req.user._id) });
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
  getTraining,
  postTraining,
  getFlaggedPhotos,
  readVisitRateList,
  downloadVisitStatusPoster,
};
