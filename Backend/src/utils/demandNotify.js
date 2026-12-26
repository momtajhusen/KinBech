const Shop = require('../models/Shop');
const DemandMatch = require('../models/DemandMatch');
const DemandNotify = require('../models/DemandNotify');
const Notification = require('../models/Notification');
const { sendUserPush } = require('./callPush');
const { presentLiveDemand } = require('./liveDemand');
const { emitShopDemand } = require('./realtime');

function aboutKm(distanceKm) {
  const rounded = Math.max(1, Math.round(Number(distanceKm) || 1));
  return rounded === 1 ? 'about 1 km' : `about ${rounded} km`;
}

function demandAlertText(query, distanceKm) {
  return `Someone ${aboutKm(distanceKm)} away is looking for a ${query}.`;
}

function nepalDayStart(now = new Date()) {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return new Date(`${day}T00:00:00+05:45`);
}

function safeCard(event, match) {
  return {
    id: String(match._id),
    query: event.query,
    category: match.category || event.category || '',
    color: match.color,
    distanceKm: Math.round(Number(match.distanceKm) * 10) / 10,
    distanceLabel: aboutKm(match.distanceKm),
    createdAt: event.createdAt || match.createdAt,
    itemTitle: match.itemTitle || '',
    itemPrice: match.itemPrice == null ? null : Number(match.itemPrice),
  };
}

async function shopCanNotify(shop, live, now) {
  if (!shop || shop.demandMuted) return false;
  const last = await DemandNotify.findOne({ shop: shop._id }).sort({ createdAt: -1 }).select('createdAt').lean();
  if (last && live.cooldownMinutes > 0) {
    const waitMs = live.cooldownMinutes * 60 * 1000;
    if (now.getTime() - new Date(last.createdAt).getTime() < waitMs) return false;
  }
  const sentToday = await DemandNotify.countDocuments({ shop: shop._id, createdAt: { $gte: nepalDayStart(now) } });
  return sentToday < live.dailyLimit;
}

/**
 * Notify only the nearest GREEN stores, up to the admin count.
 * Muted stores, cooldown, and the daily limit skip that store.
 */
async function notifyGreenStores(event, settings) {
  const live = presentLiveDemand(settings);
  if (!live.enabled || !event?._id) return [];

  const greens = await DemandMatch.find({ event: event._id, color: 'green' })
    .sort({ distanceKm: 1 })
    .limit(live.notifyCount)
    .lean();
  if (!greens.length) return [];

  const shops = await Shop.find({ _id: { $in: greens.map((row) => row.shop) }, status: 'active' })
    .select('owner demandMuted status')
    .lean();
  const shopById = new Map(shops.map((shop) => [String(shop._id), shop]));
  const now = new Date();
  const sent = [];

  for (const match of greens) {
    const shop = shopById.get(String(match.shop));
    if (!(await shopCanNotify(shop, live, now))) continue;

    const body = demandAlertText(event.query, match.distanceKm);
    const note = await Notification.create({
      user: shop.owner,
      type: 'system',
      title: 'Nearby demand',
      body,
      icon: 'flash-outline',
      route: 'LiveDemand',
      params: { matchId: String(match._id) },
    });
    sendUserPush({
      userId: shop.owner,
      title: 'Nearby demand',
      body,
      data: { type: 'live_demand', notificationId: String(note._id), route: 'LiveDemand', matchId: String(match._id) },
    }).catch(() => {});
    await DemandNotify.create({ shop: shop._id, event: event._id });
    sent.push(String(shop._id));
  }

  const all = await DemandMatch.find({ event: event._id }).lean();
  for (const match of all) {
    emitShopDemand(match.shop, safeCard(event, match));
  }
  return sent;
}

module.exports = {
  aboutKm,
  demandAlertText,
  nepalDayStart,
  notifyGreenStores,
  safeCard,
};
