const Shop = require('../models/Shop');
const DemandEvent = require('../models/DemandEvent');
const DemandMatch = require('../models/DemandMatch');
const DemandReply = require('../models/DemandReply');
const Notification = require('../models/Notification');
const { sendUserPush } = require('../utils/callPush');
const { getPlatformSettings } = require('../utils/platformSettings');
const { presentLiveDemand } = require('../utils/liveDemand');
const { aboutKm } = require('../utils/demandNotify');

const LIVE_MS = 6 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LITTLE_LIVE = 3;

const COLOR_LABEL = {
  green: 'In stock',
  yellow: 'Similar item',
  red: 'Not in shop',
};

async function ownedShop(userId) {
  return Shop.findOne({ owner: userId, status: 'active' });
}

function leakKeys(value) {
  const text = JSON.stringify(value);
  return ['buyer', 'phone', 'userId', 'approxLat', 'approxLng'].some((key) => text.includes(`"${key}"`));
}

async function weeklyCount(queryKey) {
  const since = new Date(Date.now() - WEEK_MS);
  const rows = await DemandEvent.aggregate([
    { $match: { queryKey, createdAt: { $gte: since } } },
    { $group: { _id: '$buyer' } },
    { $count: 'people' },
  ]);
  return rows[0]?.people || 0;
}

async function presentBoardCard(match, event, { past, replied }) {
  const card = {
    id: String(match._id),
    query: event.query,
    category: match.category || event.category || '',
    color: match.color,
    label: COLOR_LABEL[match.color] || match.color,
    distanceKm: Math.round(Number(match.distanceKm) * 10) / 10,
    distanceLabel: aboutKm(match.distanceKm),
    createdAt: event.createdAt,
    past: Boolean(past),
    itemTitle: match.itemTitle || '',
    itemPrice: match.itemPrice == null ? null : Number(match.itemPrice),
    replied: Boolean(replied),
  };
  if (match.color === 'red') card.weeklyCount = await weeklyCount(event.queryKey);
  return card;
}

async function cardsForShop(shopId, { liveOnly }) {
  const since = new Date(Date.now() - (liveOnly ? LIVE_MS : WEEK_MS));
  const matches = await DemandMatch.find({ shop: shopId, createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .limit(80)
    .lean();
  if (!matches.length) return [];
  const events = await DemandEvent.find({ _id: { $in: matches.map((row) => row.event) } }).lean();
  const eventById = new Map(events.map((event) => [String(event._id), event]));
  const replies = await DemandReply.find({ match: { $in: matches.map((row) => row._id) } }).select('match').lean();
  const replied = new Set(replies.map((row) => String(row.match)));
  const liveCut = Date.now() - LIVE_MS;
  const cards = [];
  for (const match of matches) {
    const event = eventById.get(String(match.event));
    if (!event) continue;
    const past = new Date(event.createdAt).getTime() < liveCut;
    if (liveOnly && past) continue;
    cards.push(await presentBoardCard(match, event, { past, replied: replied.has(String(match._id)) }));
  }
  return cards;
}

function sortCards(cards) {
  return [...cards].sort((a, b) => {
    if (a.past !== b.past) return a.past ? 1 : -1;
    if (a.color === 'red' || b.color === 'red') {
      if (a.color === 'red' && b.color === 'red') return (b.weeklyCount || 0) - (a.weeklyCount || 0);
    }
    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}

/** GET /shops/mine/demand */
async function getMyDemandBoard(req, res, next) {
  try {
    const settings = presentLiveDemand((await getPlatformSettings()).liveDemand);
    const shop = await ownedShop(req.user._id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    if (!settings.enabled) {
      return res.json({ enabled: false, muted: Boolean(shop.demandMuted), cards: [] });
    }

    const live = await cardsForShop(shop._id, { liveOnly: true });
    let cards = live;
    if (live.length < LITTLE_LIVE) {
      const recent = await cardsForShop(shop._id, { liveOnly: false });
      const seen = new Set(live.map((card) => card.id));
      cards = [...live, ...recent.filter((card) => card.past && !seen.has(card.id))];
    }
    const payload = { enabled: true, muted: Boolean(shop.demandMuted), cards: sortCards(cards) };
    if (leakKeys(payload)) return res.status(500).json({ message: 'Demand board could not be loaded' });
    return res.json(payload);
  } catch (error) {
    return next(error);
  }
}

/** PUT /shops/mine/demand-mute */
async function setMyDemandMute(req, res, next) {
  try {
    const shop = await ownedShop(req.user._id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    shop.demandMuted = req.body?.muted === true;
    await shop.save();
    return res.json({ muted: shop.demandMuted });
  } catch (error) {
    return next(error);
  }
}

/** POST /shops/mine/demand/:matchId/come-over */
async function replyComeOver(req, res, next) {
  try {
    const settings = presentLiveDemand((await getPlatformSettings()).liveDemand);
    if (!settings.enabled) return res.status(404).json({ message: 'Live demand is off' });
    const shop = await ownedShop(req.user._id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });

    const match = await DemandMatch.findOne({ _id: req.params.matchId, shop: shop._id }).lean();
    if (!match || !['green', 'yellow'].includes(match.color)) {
      return res.status(404).json({ message: 'Demand card not found' });
    }
    const event = await DemandEvent.findById(match.event).lean();
    if (!event) return res.status(404).json({ message: 'Demand card not found' });

    const existing = await DemandReply.findOne({ match: match._id }).lean();
    if (existing) return res.json({ replied: true });

    await DemandReply.create({
      match: match._id,
      event: event._id,
      shop: shop._id,
      buyer: event.buyer,
    });

    const price = match.itemPrice == null ? '' : `Rs ${Number(match.itemPrice).toLocaleString('en-IN')}`;
    const body = `${shop.name} has ${match.itemTitle || event.query}${price ? ` for ${price}` : ''}, ${aboutKm(match.distanceKm)} away. Come over.`;
    const note = await Notification.create({
      user: event.buyer,
      type: 'system',
      title: 'A store replied',
      body,
      icon: 'storefront-outline',
      route: 'DemandReply',
      params: {
        shopName: shop.name,
        itemTitle: match.itemTitle || event.query,
        price: match.itemPrice == null ? null : Number(match.itemPrice),
        distanceLabel: aboutKm(match.distanceKm),
        shopId: String(shop._id),
      },
    });
    sendUserPush({
      userId: event.buyer,
      title: 'A store replied',
      body,
      data: { type: 'system', notificationId: String(note._id), route: 'DemandReply' },
    }).catch(() => {});

    return res.json({ replied: true });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getMyDemandBoard,
  setMyDemandMute,
  replyComeOver,
};
