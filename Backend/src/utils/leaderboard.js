const mongoose = require('mongoose');
const LeaderboardEvent = require('../models/LeaderboardEvent');
const LeaderboardPeriod = require('../models/LeaderboardPeriod');
const Badge = require('../models/Badge');
const UserBadge = require('../models/UserBadge');
const User = require('../models/User');
const Shop = require('../models/Shop');
const Review = require('../models/Review');
const Notification = require('../models/Notification');
const PlatformSettings = require('../models/PlatformSettings');
const callPush = require('./callPush');
const { scheduleJob } = require('./jobLock');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Months start and end at local midnight in Nepal (UTC+5:45). */
const NPT_OFFSET_MS = (5 * 60 + 45) * MINUTE;
const BOARD_SIZE = 50;
const SNAPSHOT_SIZE = 20;
const PODIUM = 3;
/** A finalize that crashed midway may be resumed after this long. */
const STALE_PROCESSING_MS = 10 * MINUTE;

const BOARDS = {
  sellers: ['sales', 'revenue', 'rating'],
  buyers: ['purchases', 'reviews'],
};

const LEADERBOARD_DEFAULTS = {
  enabled: true,
  autoReset: true,
  resetDay: 1,
  resetHour: 0,
  sellerRewards: [5, 3, 1],
  buyerRewards: [3, 2, 1],
  sellerMetric: 'sales',
  buyerMetric: 'purchases',
  minRatingReviews: 3,
  notifyWinners: true,
};
const LEADERBOARD_LIMITS = {
  resetDay: [1, 28],
  resetHour: [0, 23],
  minRatingReviews: [1, 20],
};
const REWARD_MAX = 30;

function fail(status, message, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

const id = (value) => String(value?._id || value || '');
const isDuplicate = (error) => error?.code === 11000;

// ---------------------------------------------------------------------------
// Settings

function validRewards(value) {
  return (
    Array.isArray(value) &&
    value.length === PODIUM &&
    value.every((n) => Number.isInteger(Number(n)) && Number(n) >= 0 && Number(n) <= REWARD_MAX)
  );
}

function presentLeaderboardSettings(raw = {}) {
  const out = { ...LEADERBOARD_DEFAULTS };
  for (const key of ['enabled', 'autoReset', 'notifyWinners']) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  }
  for (const [key, [min, max]] of Object.entries(LEADERBOARD_LIMITS)) {
    const value = Number(raw[key]);
    if (Number.isInteger(value) && value >= min && value <= max) out[key] = value;
  }
  if (validRewards(raw.sellerRewards)) out.sellerRewards = raw.sellerRewards.map(Number);
  if (validRewards(raw.buyerRewards)) out.buyerRewards = raw.buyerRewards.map(Number);
  if (BOARDS.sellers.includes(raw.sellerMetric)) out.sellerMetric = raw.sellerMetric;
  if (BOARDS.buyers.includes(raw.buyerMetric)) out.buyerMetric = raw.buyerMetric;
  return out;
}

async function getLeaderboardSettings() {
  const doc = await PlatformSettings.findOne({ key: 'platform' }).select('leaderboard').lean();
  return presentLeaderboardSettings(doc?.leaderboard || {});
}

/** Saves only the fields sent; anything out of range is a 400 instead of being silently clamped. */
async function saveLeaderboardSettings(input = {}) {
  const next = { ...(await getLeaderboardSettings()) };
  for (const key of ['enabled', 'autoReset', 'notifyWinners']) {
    if (input[key] !== undefined) next[key] = Boolean(input[key]);
  }
  for (const [key, [min, max]] of Object.entries(LEADERBOARD_LIMITS)) {
    if (input[key] === undefined) continue;
    const value = Number(input[key]);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw fail(400, `${key} must be a whole number from ${min} to ${max}`);
    }
    next[key] = value;
  }
  for (const key of ['sellerRewards', 'buyerRewards']) {
    if (input[key] === undefined) continue;
    if (!validRewards(input[key])) {
      throw fail(400, `${key} needs ${PODIUM} whole numbers from 0 to ${REWARD_MAX}`);
    }
    next[key] = input[key].map(Number);
  }
  if (input.sellerMetric !== undefined) {
    if (!BOARDS.sellers.includes(input.sellerMetric)) throw fail(400, 'sellerMetric must be sales, revenue or rating');
    next.sellerMetric = input.sellerMetric;
  }
  if (input.buyerMetric !== undefined) {
    if (!BOARDS.buyers.includes(input.buyerMetric)) throw fail(400, 'buyerMetric must be purchases or reviews');
    next.buyerMetric = input.buyerMetric;
  }
  await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: { key: 'platform', leaderboard: next } },
    { upsert: true, setDefaultsOnInsert: true }
  );
  return next;
}

// ---------------------------------------------------------------------------
// Months (Nepal time)

function periodKey(now = new Date()) {
  const local = new Date(now.getTime() + NPT_OFFSET_MS);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}

function parsePeriod(period) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(period || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12 || year < 2020 || year > 2100) return null;
  return { year, month };
}

function monthRange(period) {
  const parsed = parsePeriod(period);
  if (!parsed) throw fail(400, 'Period must look like 2026-12');
  const start = new Date(Date.UTC(parsed.year, parsed.month - 1, 1) - NPT_OFFSET_MS);
  const end = new Date(Date.UTC(parsed.year, parsed.month, 1) - NPT_OFFSET_MS);
  return { start, end };
}

function shiftPeriod(period, months) {
  const { year, month } = parsePeriod(period);
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** When `period` gets closed and paid: its month end + (resetDay - 1) days + resetHour, Nepal time. */
function resetDueAt(period, settings = LEADERBOARD_DEFAULTS) {
  const { end } = monthRange(period);
  return new Date(end.getTime() + (settings.resetDay - 1) * DAY + settings.resetHour * HOUR);
}

const MONTH_LOCALES = { en: 'en-US', ne: 'ne-NP', hi: 'hi-IN' };
function monthLabel(period, lang = 'en') {
  const { year, month } = parsePeriod(period);
  try {
    return new Intl.DateTimeFormat(MONTH_LOCALES[lang] || 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(Date.UTC(year, month - 1, 15))
    );
  } catch {
    return period;
  }
}

// ---------------------------------------------------------------------------
// Event log (written from the sale / purchase / review code paths)

async function insertEvent(doc) {
  try {
    await LeaderboardEvent.create(doc);
    return true;
  } catch (error) {
    if (!isDuplicate(error)) console.warn('[leaderboard] event not recorded:', error.message);
    return false;
  }
}

/** A seller's counted sale. `chatId` for deal completions, else keyed by the listing and its soldAt. */
async function recordSale({ sellerId, listing, chatId = null, amount, at = new Date() }) {
  if (!sellerId) return false;
  const listingId = id(listing);
  const ref = chatId ? `sale:chat:${id(chatId)}` : `sale:listing:${listingId}:${new Date(at).getTime()}`;
  const value = Number(amount ?? listing?.price);
  const ok = await insertEvent({
    kind: 'sale',
    user: sellerId,
    listing: listingId || null,
    amount: Number.isFinite(value) && value > 0 ? value : 0,
    ref,
    at,
  });
  checkBadgesSoon(sellerId, ['sales']);
  return ok;
}

async function recordPurchase({ buyerId, listing, chatId, amount, at = new Date() }) {
  if (!buyerId || !chatId) return false;
  const value = Number(amount ?? listing?.price);
  const ok = await insertEvent({
    kind: 'purchase',
    user: buyerId,
    listing: id(listing) || null,
    amount: Number.isFinite(value) && value > 0 ? value : 0,
    ref: `purchase:chat:${id(chatId)}`,
    at,
  });
  checkBadgesSoon(buyerId, ['purchases']);
  return ok;
}

async function recordReview(review) {
  if (!review?._id || !review.reviewer) return false;
  const ok = await insertEvent({
    kind: 'review',
    user: review.reviewer,
    target: review.seller || null,
    listing: review.listing || null,
    rating: Number(review.rating) || null,
    ref: `review:${id(review)}`,
    at: review.createdAt || new Date(),
  });
  checkBadgesSoon(review.reviewer, ['reviews']);
  return ok;
}

/** Seller said an auto-sold item is still available: the last counted sale for it no longer counts. */
async function undoSale(listingId) {
  const last = await LeaderboardEvent.findOne({ kind: 'sale', listing: listingId }).sort({ at: -1 }).select('_id').lean();
  if (last) await LeaderboardEvent.deleteOne({ _id: last._id });
  return Boolean(last);
}

/** A rejected review stops counting for both the reviewer and the seller's rating. */
async function removeReview(reviewId) {
  await LeaderboardEvent.deleteOne({ ref: `review:${id(reviewId)}` });
}

// ---------------------------------------------------------------------------
// Rankings

const ELIGIBLE_USER = { role: 'user', status: 'active', isTester: { $ne: true }, deletedAt: null };

function maskName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'KinBech user';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

const round1 = (n) => Math.round(n * 10) / 10;

const SORTS = {
  sales: (a, b) => b.sales - a.sales || b.revenue - a.revenue || b.rating - a.rating || a.firstAt - b.firstAt,
  revenue: (a, b) => b.revenue - a.revenue || b.sales - a.sales || a.firstAt - b.firstAt,
  rating: (a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount || b.sales - a.sales || a.firstAt - b.firstAt,
  purchases: (a, b) => b.purchases - a.purchases || b.reviews - a.reviews || a.firstAt - b.firstAt,
  reviews: (a, b) => b.reviews - a.reviews || b.purchases - a.purchases || a.firstAt - b.firstAt,
};

async function sellerStats(range) {
  const match = { at: { $gte: range.start, $lt: range.end } };
  const [sales, ratings] = await Promise.all([
    LeaderboardEvent.aggregate([
      { $match: { kind: 'sale', ...match } },
      { $group: { _id: '$user', sales: { $sum: 1 }, revenue: { $sum: '$amount' }, firstAt: { $min: '$at' } } },
    ]),
    LeaderboardEvent.aggregate([
      { $match: { kind: 'review', target: { $ne: null }, ...match } },
      { $group: { _id: '$target', rating: { $avg: '$rating' }, ratingCount: { $sum: 1 }, firstAt: { $min: '$at' } } },
    ]),
  ]);
  const rows = new Map();
  const row = (userId) => {
    const key = String(userId);
    if (!rows.has(key)) rows.set(key, { userId: key, sales: 0, revenue: 0, rating: 0, ratingCount: 0, firstAt: Infinity });
    return rows.get(key);
  };
  for (const s of sales) Object.assign(row(s._id), { sales: s.sales, revenue: s.revenue, firstAt: s.firstAt.getTime() });
  for (const r of ratings) {
    const target = row(r._id);
    target.rating = round1(r.rating || 0);
    target.ratingCount = r.ratingCount;
    target.firstAt = Math.min(target.firstAt, r.firstAt.getTime());
  }
  return [...rows.values()];
}

async function buyerStats(range) {
  const match = { at: { $gte: range.start, $lt: range.end } };
  const grouped = await LeaderboardEvent.aggregate([
    { $match: { kind: { $in: ['purchase', 'review'] }, ...match } },
    {
      $group: {
        _id: '$user',
        purchases: { $sum: { $cond: [{ $eq: ['$kind', 'purchase'] }, 1, 0] } },
        reviews: { $sum: { $cond: [{ $eq: ['$kind', 'review'] }, 1, 0] } },
        firstAt: { $min: '$at' },
      },
    },
  ]);
  return grouped.map((g) => ({ userId: String(g._id), purchases: g.purchases, reviews: g.reviews, firstAt: g.firstAt.getTime() }));
}

/**
 * Full ordering for one board and metric in a month. Staff, testers, suspended and deleted accounts
 * never rank. Rating needs `minRatingReviews` reviews that month so one 5-star cannot win.
 */
async function computeRanking(board, metric, period, settings) {
  const range = monthRange(period);
  let rows = board === 'sellers' ? await sellerStats(range) : await buyerStats(range);
  if (metric === 'rating') rows = rows.filter((r) => r.ratingCount >= settings.minRatingReviews);
  else rows = rows.filter((r) => r[metric] > 0);
  if (!rows.length) return [];

  const users = await User.find({ _id: { $in: rows.map((r) => r.userId) }, ...ELIGIBLE_USER })
    .select('name avatarUrl')
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  rows = rows.filter((r) => byId.has(r.userId)).sort(SORTS[metric]);
  rows.forEach((r, index) => {
    r.rank = index + 1;
    r.user = byId.get(r.userId);
  });
  return rows;
}

async function shopNames(userIds) {
  if (!userIds.length) return new Map();
  const shops = await Shop.find({ owner: { $in: userIds }, status: 'active' }).select('owner name logo').lean();
  return new Map(shops.map((s) => [String(s.owner), s]));
}

function presentRow(board, row, { viewerId = '', shop = null } = {}) {
  const isMe = viewerId && row.userId === String(viewerId);
  const base = {
    rank: row.rank,
    userId: row.userId,
    name: board === 'buyers' && !isMe ? maskName(row.user?.name) : row.user?.name || 'KinBech user',
    avatarUrl: row.user?.avatarUrl || '',
    isMe: Boolean(isMe),
  };
  if (board === 'sellers') {
    return {
      ...base,
      shopName: shop?.name || '',
      shopLogo: shop?.logo || '',
      sales: row.sales,
      revenue: row.revenue,
      rating: row.rating,
      ratingCount: row.ratingCount,
    };
  }
  return { ...base, purchases: row.purchases, reviews: row.reviews };
}

async function presentRows(board, rows, viewerId) {
  const shops = board === 'sellers' ? await shopNames(rows.map((r) => r.userId)) : new Map();
  return rows.map((row) => presentRow(board, row, { viewerId, shop: shops.get(row.userId) }));
}

async function getLeaderboard({ board = 'sellers', metric, period, viewerId = '', now = new Date() } = {}) {
  if (!BOARDS[board]) throw fail(400, 'Board must be sellers or buyers');
  const settings = await getLeaderboardSettings();
  const chosen = metric || (board === 'sellers' ? settings.sellerMetric : settings.buyerMetric);
  if (!BOARDS[board].includes(chosen)) throw fail(400, `Metric for ${board} must be ${BOARDS[board].join(', ')}`);
  const current = periodKey(now);
  const month = period && period !== 'current' ? period : current;
  if (!parsePeriod(month)) throw fail(400, 'Period must look like 2026-12');
  if (month > current) throw fail(400, 'That month has not started yet');

  const ranked = settings.enabled ? await computeRanking(board, chosen, month, settings) : [];
  const top = ranked.slice(0, BOARD_SIZE);
  const mine = viewerId ? ranked.find((r) => r.userId === String(viewerId)) : null;
  const closed = month < current ? await LeaderboardPeriod.findOne({ period: month, status: 'done' }).lean() : null;

  return {
    enabled: settings.enabled,
    board,
    metric: chosen,
    metrics: BOARDS[board],
    rewardMetric: board === 'sellers' ? settings.sellerMetric : settings.buyerMetric,
    period: month,
    isCurrent: month === current,
    finalized: Boolean(closed),
    endsAt: monthRange(month).end,
    resetAt: resetDueAt(month, settings),
    rewards: board === 'sellers' ? settings.sellerRewards : settings.buyerRewards,
    minRatingReviews: settings.minRatingReviews,
    totalRanked: ranked.length,
    rows: await presentRows(board, top, viewerId),
    me: mine ? (await presentRows(board, [mine], viewerId))[0] : null,
    winners: closed
      ? closed.winners.filter((w) => w.board === board).map((w) => ({ rank: w.rank, userId: id(w.user), credits: w.credits }))
      : [],
  };
}

/** Closed months, newest first, with the podium for each board. */
async function listPeriods({ limit = 12 } = {}) {
  const docs = await LeaderboardPeriod.find({ status: 'done' })
    .sort({ period: -1 })
    .limit(Math.min(Math.max(Number(limit) || 12, 1), 24))
    .lean();
  return docs.map((doc) => ({
    period: doc.period,
    finalizedAt: doc.finalizedAt,
    sellers: (doc.sellers || []).slice(0, PODIUM).map((r) => ({ rank: r.rank, name: r.name, avatarUrl: r.avatarUrl, shopName: r.shopName })),
    buyers: (doc.buyers || []).slice(0, PODIUM).map((r) => ({ rank: r.rank, name: r.name, avatarUrl: r.avatarUrl })),
  }));
}

// ---------------------------------------------------------------------------
// Badges

const T = (en, ne, hi) => ({ en, ne, hi });
const DEFAULT_BADGES = [
  {
    key: 'first_sale', audience: 'seller', metric: 'sales', threshold: 1, icon: 'pricetag', color: '#F97316', tier: 'bronze', sortOrder: 10,
    name: T('First Sale', 'पहिलो बिक्री', 'पहली बिक्री'),
    description: T('Sold your first item on KinBech', 'KinBech मा पहिलो सामान बेच्नुभयो', 'KinBech पर पहला सामान बेचा'),
  },
  {
    key: 'sales_10', audience: 'seller', metric: 'sales', threshold: 10, icon: 'trending-up', color: '#0EA5E9', tier: 'silver', sortOrder: 20,
    name: T('Rising Seller', 'उदाउँदो बिक्रेता', 'उभरता विक्रेता'),
    description: T('Completed {{n}} sales', '{{n}} वटा बिक्री पूरा गर्नुभयो', '{{n}} बिक्री पूरी कीं'),
  },
  {
    key: 'sales_50', audience: 'seller', metric: 'sales', threshold: 50, icon: 'trophy', color: '#EAB308', tier: 'gold', sortOrder: 30,
    name: T('Star Seller', 'स्टार बिक्रेता', 'स्टार विक्रेता'),
    description: T('Completed {{n}} sales', '{{n}} वटा बिक्री पूरा गर्नुभयो', '{{n}} बिक्री पूरी कीं'),
  },
  {
    key: 'sales_100', audience: 'seller', metric: 'sales', threshold: 100, icon: 'diamond', color: '#8B5CF6', tier: 'platinum', sortOrder: 40,
    name: T('Legend Seller', 'लिजेन्ड बिक्रेता', 'लीजेंड विक्रेता'),
    description: T('Completed {{n}} sales', '{{n}} वटा बिक्री पूरा गर्नुभयो', '{{n}} बिक्री पूरी कीं'),
  },
  {
    key: 'seller_champion', audience: 'seller', metric: 'champion', threshold: 1, icon: 'medal', color: '#F59E0B', tier: 'gold', sortOrder: 50,
    name: T('Seller of the Month', 'महिनाको बिक्रेता', 'महीने का विक्रेता'),
    description: T('Finished in the monthly top 3 sellers', 'मासिक शीर्ष ३ बिक्रेतामा पर्नुभयो', 'मासिक टॉप 3 विक्रेताओं में रहे'),
  },
  {
    key: 'first_purchase', audience: 'buyer', metric: 'purchases', threshold: 1, icon: 'bag-check', color: '#10B981', tier: 'bronze', sortOrder: 110,
    name: T('First Buy', 'पहिलो खरिद', 'पहली खरीद'),
    description: T('Completed your first purchase', 'पहिलो खरिद पूरा गर्नुभयो', 'पहली खरीदारी पूरी की'),
  },
  {
    key: 'purchases_10', audience: 'buyer', metric: 'purchases', threshold: 10, icon: 'bag-handle', color: '#14B8A6', tier: 'silver', sortOrder: 120,
    name: T('Smart Shopper', 'स्मार्ट खरिदकर्ता', 'स्मार्ट खरीदार'),
    description: T('Completed {{n}} purchases', '{{n}} वटा खरिद पूरा गर्नुभयो', '{{n}} खरीदारी पूरी कीं'),
  },
  {
    key: 'first_review', audience: 'buyer', metric: 'reviews', threshold: 1, icon: 'chatbubble-ellipses', color: '#3B82F6', tier: 'bronze', sortOrder: 130,
    name: T('First Review', 'पहिलो समीक्षा', 'पहली समीक्षा'),
    description: T('Wrote your first review', 'पहिलो समीक्षा लेख्नुभयो', 'पहली समीक्षा लिखी'),
  },
  {
    key: 'reviews_10', audience: 'buyer', metric: 'reviews', threshold: 10, icon: 'star', color: '#F59E0B', tier: 'silver', sortOrder: 140,
    name: T('Trusted Reviewer', 'विश्वसनीय समीक्षक', 'भरोसेमंद समीक्षक'),
    description: T('Wrote {{n}} reviews', '{{n}} वटा समीक्षा लेख्नुभयो', '{{n}} समीक्षाएँ लिखीं'),
  },
  {
    key: 'reviews_50', audience: 'buyer', metric: 'reviews', threshold: 50, icon: 'ribbon', color: '#EC4899', tier: 'gold', sortOrder: 150,
    name: T('Top Reviewer', 'शीर्ष समीक्षक', 'टॉप समीक्षक'),
    description: T('Wrote {{n}} reviews', '{{n}} वटा समीक्षा लेख्नुभयो', '{{n}} समीक्षाएँ लिखीं'),
  },
  {
    key: 'buyer_champion', audience: 'buyer', metric: 'champion', threshold: 1, icon: 'medal', color: '#22C55E', tier: 'gold', sortOrder: 160,
    name: T('Buyer of the Month', 'महिनाको खरिदकर्ता', 'महीने का खरीदार'),
    description: T('Finished in the monthly top 3 buyers', 'मासिक शीर्ष ३ खरिदकर्तामा पर्नुभयो', 'मासिक टॉप 3 खरीदारों में रहे'),
  },
];
const CHAMPION_KEY = { sellers: 'seller_champion', buyers: 'buyer_champion' };

let seeded = null;
/** Inserts missing default badges once per process; admin edits are never overwritten. */
function ensureDefaultBadges() {
  if (!seeded) {
    seeded = Badge.bulkWrite(
      DEFAULT_BADGES.map((badge) => ({
        updateOne: { filter: { key: badge.key }, update: { $setOnInsert: badge }, upsert: true },
      })),
      { ordered: false }
    ).catch((error) => {
      seeded = null;
      if (!isDuplicate(error)) throw error;
    });
  }
  return seeded;
}

function fill(text, n) {
  return String(text || '').replace(/\{\{n\}\}/g, String(n));
}

function presentBadge(badge) {
  const desc = badge.description || {};
  return {
    key: badge.key,
    audience: badge.audience,
    metric: badge.metric,
    threshold: badge.threshold,
    name: { en: badge.name?.en || badge.key, ne: badge.name?.ne || badge.name?.en || badge.key, hi: badge.name?.hi || badge.name?.en || badge.key },
    description: {
      en: fill(desc.en, badge.threshold),
      ne: fill(desc.ne || desc.en, badge.threshold),
      hi: fill(desc.hi || desc.en, badge.threshold),
    },
    icon: badge.icon,
    color: badge.color,
    tier: badge.tier,
    active: badge.active,
    sortOrder: badge.sortOrder,
  };
}

async function metricValues(userId, metrics) {
  const out = {};
  if (metrics.includes('sales') || metrics.includes('purchases')) {
    const user = await User.findById(userId).select('soldCount boughtCount').lean();
    out.sales = Number(user?.soldCount) || 0;
    out.purchases = Number(user?.boughtCount) || 0;
  }
  if (metrics.includes('reviews')) {
    out.reviews = await Review.countDocuments({ reviewer: userId, status: 'approved' });
  }
  return out;
}

function languageOf(user) {
  const lang = user?.preferences?.language;
  if (lang === 'Nepali') return 'ne';
  if (lang === 'Hindi') return 'hi';
  return 'en';
}

const COPY = {
  badge: {
    en: (name) => ({ title: 'New badge unlocked!', body: `You earned "${name}". See it on your profile.` }),
    ne: (name) => ({ title: 'नयाँ ब्याज खुल्यो!', body: `तपाईंले "${name}" ब्याज पाउनुभयो। प्रोफाइलमा हेर्नुहोस्।` }),
    hi: (name) => ({ title: 'नया बैज मिला!', body: `आपने "${name}" बैज जीता। अपनी प्रोफ़ाइल पर देखें।` }),
  },
  winner: {
    en: ({ rank, board, month, credits }) => ({
      title: `You're #${rank} ${board === 'sellers' ? 'seller' : 'buyer'} of ${month}!`,
      body: credits > 0
        ? `Congrats! ${credits} free boost credit${credits === 1 ? '' : 's'} added to your account.`
        : 'Congrats! Your champion badge is on your profile.',
    }),
    ne: ({ rank, board, month, credits }) => ({
      title: `${month} को #${rank} ${board === 'sellers' ? 'बिक्रेता' : 'खरिदकर्ता'} तपाईं!`,
      body: credits > 0 ? `बधाई छ! तपाईंको खातामा ${credits} निःशुल्क बुस्ट क्रेडिट थपियो।` : 'बधाई छ! तपाईंको च्याम्पियन ब्याज प्रोफाइलमा छ।',
    }),
    hi: ({ rank, board, month, credits }) => ({
      title: `${month} के #${rank} ${board === 'sellers' ? 'विक्रेता' : 'खरीदार'} आप हैं!`,
      body: credits > 0 ? `बधाई! आपके खाते में ${credits} मुफ़्त बूस्ट क्रेडिट जोड़े गए।` : 'बधाई! आपका चैंपियन बैज प्रोफ़ाइल पर है।',
    }),
  },
};

async function notifyUser(userId, build, { route, params, icon, push = true }) {
  try {
    const user = await User.findById(userId).select('preferences').lean();
    const lang = languageOf(user);
    const { title, body } = build(lang);
    const note = await Notification.create({ user: userId, type: 'system', title, body, icon, route, params });
    if (push) {
      await callPush
        .sendUserPush({
          userId,
          title,
          body,
          data: {
            type: 'system',
            notificationId: String(note._id),
            route,
            ...Object.fromEntries(Object.entries(params || {}).map(([k, v]) => [k, String(v)])),
          },
        })
        .catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Awards every active milestone badge the user now qualifies for. The unique index on
 * (user, key, period) means two concurrent triggers can never award the same badge twice.
 */
async function checkBadges(userId, metrics = ['sales', 'purchases', 'reviews'], { notify = true, push = true } = {}) {
  if (!userId || !mongoose.isValidObjectId(String(userId))) return [];
  await ensureDefaultBadges();
  const wanted = metrics.filter((m) => m !== 'champion');
  const badges = await Badge.find({ metric: { $in: wanted }, active: true }).sort({ sortOrder: 1 }).lean();
  if (!badges.length) return [];
  const values = await metricValues(userId, wanted);
  const awarded = [];
  for (const badge of badges) {
    const value = values[badge.metric] || 0;
    if (value < badge.threshold) continue;
    try {
      await UserBadge.create({ user: userId, badge: badge._id, key: badge.key, period: '', value });
      awarded.push(badge);
    } catch (error) {
      if (!isDuplicate(error)) throw error;
    }
  }
  if (notify && awarded.length) {
    const top = awarded[awarded.length - 1];
    await notifyUser(userId, (lang) => COPY.badge[lang](top.name?.[lang] || top.name?.en || top.key), {
      route: 'Badges',
      params: { badge: top.key },
      icon: 'ribbon-outline',
      push,
    });
  }
  return awarded.map((b) => b.key);
}

function checkBadgesSoon(userId, metrics) {
  setImmediate(() => {
    checkBadges(userId, metrics).catch((error) => console.warn('[leaderboard] badge check failed:', error.message));
  });
}

async function awardChampion(userId, board, period, rank) {
  await ensureDefaultBadges();
  const badge = await Badge.findOne({ key: CHAMPION_KEY[board], active: true }).lean();
  if (!badge) return false;
  try {
    await UserBadge.create({ user: userId, badge: badge._id, key: badge.key, period, rank, value: rank });
    return true;
  } catch (error) {
    if (isDuplicate(error)) return false;
    throw error;
  }
}

/** Earned badges for a profile; champion wins collapse into one entry with a count. */
async function userBadges(userId) {
  if (!mongoose.isValidObjectId(String(userId))) return [];
  await ensureDefaultBadges();
  const earned = await UserBadge.find({ user: userId }).sort({ awardedAt: -1 }).lean();
  if (!earned.length) return [];
  const defs = await Badge.find({ _id: { $in: earned.map((e) => e.badge) }, active: true }).lean();
  const byId = new Map(defs.map((d) => [String(d._id), d]));
  const grouped = new Map();
  for (const entry of earned) {
    const def = byId.get(String(entry.badge));
    if (!def) continue;
    const current = grouped.get(def.key);
    if (current) {
      current.count += 1;
      if (entry.rank && (!current.bestRank || entry.rank < current.bestRank)) current.bestRank = entry.rank;
      continue;
    }
    grouped.set(def.key, {
      ...presentBadge(def),
      awardedAt: entry.awardedAt,
      period: entry.period || '',
      count: 1,
      bestRank: entry.rank || null,
    });
  }
  return [...grouped.values()].sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Every active badge with this user's progress toward it. */
async function badgeShowcase(userId) {
  await ensureDefaultBadges();
  const [defs, earned, values] = await Promise.all([
    Badge.find({ active: true }).sort({ sortOrder: 1 }).lean(),
    userBadges(userId),
    metricValues(userId, ['sales', 'purchases', 'reviews']),
  ]);
  const earnedByKey = new Map(earned.map((b) => [b.key, b]));
  const badges = defs.map((def) => {
    const won = earnedByKey.get(def.key);
    const value = def.metric === 'champion' ? won?.count || 0 : values[def.metric] || 0;
    return {
      ...presentBadge(def),
      earned: Boolean(won),
      awardedAt: won?.awardedAt || null,
      count: won?.count || 0,
      bestRank: won?.bestRank || null,
      progress: def.metric === 'champion' ? null : { value: Math.min(value, def.threshold), target: def.threshold },
    };
  });
  return { badges, earnedCount: earned.length, totalCount: defs.length, stats: values };
}

async function updateBadge(key, input = {}) {
  await ensureDefaultBadges();
  const badge = await Badge.findOne({ key: String(key || '') });
  if (!badge) throw fail(404, 'Badge not found');
  if (input.threshold !== undefined) {
    if (badge.metric === 'champion') throw fail(400, 'Champion badges have no threshold');
    const value = Number(input.threshold);
    if (!Number.isInteger(value) || value < 1 || value > 100000) throw fail(400, 'Threshold must be a whole number from 1 to 100000');
    badge.threshold = value;
  }
  if (input.active !== undefined) badge.active = Boolean(input.active);
  if (input.name && typeof input.name === 'object') {
    for (const lang of ['en', 'ne', 'hi']) {
      if (input.name[lang] === undefined) continue;
      const text = String(input.name[lang]).trim().slice(0, 40);
      if (lang === 'en' && !text) throw fail(400, 'English name is required');
      badge.name[lang] = text;
    }
  }
  await badge.save();
  return presentBadge(badge.toObject());
}

/**
 * After an admin lowers a threshold, awards badges users already qualify for. In-app only, so a
 * recheck never fires a wave of pushes.
 */
async function recheckAllBadges({ limit = 5000 } = {}) {
  const [active, reviewers] = await Promise.all([
    User.find({ $or: [{ soldCount: { $gt: 0 } }, { boughtCount: { $gt: 0 } }] }).select('_id').limit(limit).lean(),
    Review.distinct('reviewer', { status: 'approved' }),
  ]);
  const ids = [...new Set([...active.map((u) => String(u._id)), ...reviewers.map(String)])].slice(0, limit);
  let awarded = 0;
  for (const userId of ids) {
    awarded += (await checkBadges(userId, ['sales', 'purchases', 'reviews'], { push: false })).length;
  }
  return { checked: ids.length, awarded };
}

// ---------------------------------------------------------------------------
// Monthly reset

function snapshotRow(board, row, shop) {
  return {
    rank: row.rank,
    user: row.userId,
    name: board === 'buyers' ? maskName(row.user?.name) : row.user?.name || '',
    avatarUrl: row.user?.avatarUrl || '',
    shopName: shop?.name || '',
    sales: row.sales,
    revenue: row.revenue,
    rating: row.rating,
    ratingCount: row.ratingCount,
    purchases: row.purchases,
    reviews: row.reviews,
  };
}

/**
 * Closes a month: freezes the top lists, pays boost credits to the top 3 sellers and buyers, gives
 * champion badges and notifies winners. Safe to run twice or from two servers: the period insert
 * claims the month, and each winner's credit flips a per-winner flag before the $inc.
 */
async function finalizeMonth(period, { trigger = 'auto', now = new Date() } = {}) {
  if (!parsePeriod(period)) throw fail(400, 'Period must look like 2026-12');
  if (period >= periodKey(now)) throw fail(400, 'That month is not over yet', 'MONTH_OPEN');
  const settings = await getLeaderboardSettings();

  let doc;
  try {
    doc = await LeaderboardPeriod.create({ period, trigger, startedAt: now });
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    doc = await LeaderboardPeriod.findOne({ period });
    if (doc.status === 'done') return { period, already: true, winners: doc.winners };
    const claimed = await LeaderboardPeriod.findOneAndUpdate(
      { period, status: 'processing', startedAt: { $lt: new Date(now.getTime() - STALE_PROCESSING_MS) } },
      { $set: { startedAt: now } },
      { new: true }
    );
    if (!claimed) return { period, busy: true, winners: [] };
    doc = claimed;
  }

  if (!doc.winners?.length) {
    const [sellers, buyers] = await Promise.all([
      computeRanking('sellers', settings.sellerMetric, period, settings),
      computeRanking('buyers', settings.buyerMetric, period, settings),
    ]);
    const shops = await shopNames(sellers.slice(0, SNAPSHOT_SIZE).map((r) => r.userId));
    const winners = [];
    sellers.slice(0, PODIUM).forEach((r, i) =>
      winners.push({ board: 'sellers', rank: r.rank, user: r.userId, metric: settings.sellerMetric, value: r[settings.sellerMetric], credits: settings.sellerRewards[i] })
    );
    buyers.slice(0, PODIUM).forEach((r, i) =>
      winners.push({ board: 'buyers', rank: r.rank, user: r.userId, metric: settings.buyerMetric, value: r[settings.buyerMetric], credits: settings.buyerRewards[i] })
    );
    doc = await LeaderboardPeriod.findOneAndUpdate(
      { _id: doc._id, 'winners.0': { $exists: false } },
      {
        $set: {
          sellerMetric: settings.sellerMetric,
          buyerMetric: settings.buyerMetric,
          sellers: sellers.slice(0, SNAPSHOT_SIZE).map((r) => snapshotRow('sellers', r, shops.get(r.userId))),
          buyers: buyers.slice(0, SNAPSHOT_SIZE).map((r) => snapshotRow('buyers', r)),
          winners,
        },
      },
      { new: true }
    ) || (await LeaderboardPeriod.findById(doc._id));
  }

  for (let i = 0; i < doc.winners.length; i += 1) {
    const winner = doc.winners[i];
    if (!winner.credited) {
      const flipped = await LeaderboardPeriod.updateOne(
        { _id: doc._id, [`winners.${i}.credited`]: false },
        { $set: { [`winners.${i}.credited`]: true } }
      );
      if (flipped.modifiedCount && winner.credits > 0) {
        await User.updateOne({ _id: winner.user }, { $inc: { featuredCredits: winner.credits } });
      }
    }
    await awardChampion(winner.user, winner.board, period, winner.rank);
    if (!winner.notified && settings.notifyWinners) {
      const flipped = await LeaderboardPeriod.updateOne(
        { _id: doc._id, [`winners.${i}.notified`]: false },
        { $set: { [`winners.${i}.notified`]: true } }
      );
      if (flipped.modifiedCount) {
        await notifyUser(
          winner.user,
          (lang) => COPY.winner[lang]({ rank: winner.rank, board: winner.board, month: monthLabel(period, lang), credits: winner.credits }),
          { route: 'Leaderboard', params: { board: winner.board, period }, icon: 'trophy-outline' }
        );
      }
    }
  }

  const done = await LeaderboardPeriod.findOneAndUpdate(
    { _id: doc._id },
    { $set: { status: 'done', finalizedAt: new Date() } },
    { new: true }
  ).lean();
  return { period, already: false, winners: done.winners };
}

/** Hourly tick: once the reset moment for last month passes, close it (if auto-reset is on). */
async function leaderboardTick(now = new Date()) {
  const settings = await getLeaderboardSettings();
  if (!settings.enabled || !settings.autoReset) return null;
  const previous = shiftPeriod(periodKey(now), -1);
  if (now < resetDueAt(previous, settings)) return null;
  const existing = await LeaderboardPeriod.findOne({ period: previous }).select('status').lean();
  if (existing?.status === 'done') return null;
  return finalizeMonth(previous, { trigger: 'auto', now });
}

/**
 * First run only (empty log): rebuilds events since the start of last month from sold listings,
 * completed deals and approved reviews, so the first leaderboard is not blank.
 */
async function backfillEvents({ now = new Date() } = {}) {
  if (await LeaderboardEvent.exists({})) return { skipped: true };
  const Listing = require('../models/Listing');
  const Chat = require('../models/Chat');
  const since = monthRange(shiftPeriod(periodKey(now), -1)).start;
  const [sold, deals, reviews] = await Promise.all([
    Listing.find({ status: 'sold', soldAt: { $gte: since } }).select('seller price soldAt').lean(),
    Chat.find({ 'deal.state': 'completed', 'deal.completedAt': { $gte: since }, buyer: { $ne: null } })
      .select('buyer listing offer deal.completedAt')
      .populate('listing', 'seller price status')
      .lean(),
    Review.find({ status: 'approved', createdAt: { $gte: since } }).select('reviewer seller listing rating createdAt').lean(),
  ]);
  const docs = [];
  for (const l of sold) {
    docs.push({ kind: 'sale', user: l.seller, listing: l._id, amount: Number(l.price) || 0, ref: `sale:listing:${l._id}:${new Date(l.soldAt).getTime()}`, at: l.soldAt });
  }
  for (const c of deals) {
    if (!c.listing) continue;
    const amount = c.offer?.status === 'accepted' && Number(c.offer.amount) > 0 ? Number(c.offer.amount) : Number(c.listing.price) || 0;
    const at = c.deal.completedAt;
    docs.push({ kind: 'purchase', user: c.buyer, listing: c.listing._id, amount, ref: `purchase:chat:${c._id}`, at });
    // Single items that sold are already counted from the listing above.
    if (c.listing.status !== 'sold') {
      docs.push({ kind: 'sale', user: c.listing.seller, listing: c.listing._id, amount, ref: `sale:chat:${c._id}`, at });
    }
  }
  for (const r of reviews) {
    docs.push({ kind: 'review', user: r.reviewer, target: r.seller || null, listing: r.listing || null, rating: r.rating, ref: `review:${r._id}`, at: r.createdAt });
  }
  if (docs.length) await LeaderboardEvent.insertMany(docs, { ordered: false }).catch((error) => {
    if (!isDuplicate(error) && !error.writeErrors) throw error;
  });
  return { inserted: docs.length };
}

function startLeaderboardJobs() {
  ensureDefaultBadges().catch((error) => console.warn('[leaderboard] badge seed failed:', error.message));
  backfillEvents().catch((error) => console.warn('[leaderboard] backfill failed:', error.message));
  scheduleJob('leaderboard-reset', 30 * MINUTE, () => leaderboardTick(), { delayMs: 90 * 1000 });
}

// ---------------------------------------------------------------------------
// Admin

async function adminOverview({ now = new Date() } = {}) {
  await ensureDefaultBadges();
  const settings = await getLeaderboardSettings();
  const current = periodKey(now);
  const previous = shiftPeriod(current, -1);
  const range = monthRange(current);
  const [badges, earnedCounts, periods, sellers, buyers, eventCounts, previousDoc] = await Promise.all([
    Badge.find({}).sort({ sortOrder: 1 }).lean(),
    UserBadge.aggregate([{ $group: { _id: '$key', count: { $sum: 1 }, users: { $addToSet: '$user' } } }]),
    LeaderboardPeriod.find({}).sort({ period: -1 }).limit(12).populate('winners.user', 'name phone').lean(),
    computeRanking('sellers', settings.sellerMetric, current, settings),
    computeRanking('buyers', settings.buyerMetric, current, settings),
    LeaderboardEvent.aggregate([
      { $match: { at: { $gte: range.start, $lt: range.end } } },
      { $group: { _id: '$kind', count: { $sum: 1 } } },
    ]),
    LeaderboardPeriod.findOne({ period: previous }).select('status').lean(),
  ]);
  const earned = new Map(earnedCounts.map((e) => [e._id, { count: e.count, users: e.users.length }]));
  const counts = Object.fromEntries(eventCounts.map((e) => [e._id, e.count]));
  const top = async (board, rows) =>
    (await presentRows(board, rows.slice(0, 5), '')).map((r, i) => ({ ...r, name: rows[i].user?.name || r.name }));

  return {
    settings,
    limits: { ...LEADERBOARD_LIMITS, reward: [0, REWARD_MAX] },
    metrics: BOARDS,
    period: current,
    previousPeriod: previous,
    previousFinalized: previousDoc?.status === 'done',
    nextResetAt: resetDueAt(previousDoc?.status === 'done' ? current : previous, settings),
    month: {
      sales: counts.sale || 0,
      purchases: counts.purchase || 0,
      reviews: counts.review || 0,
      rankedSellers: sellers.length,
      rankedBuyers: buyers.length,
    },
    preview: { sellers: await top('sellers', sellers), buyers: await top('buyers', buyers) },
    badges: badges.map((b) => ({ ...presentBadge(b), earnedCount: earned.get(b.key)?.count || 0, holders: earned.get(b.key)?.users || 0 })),
    periods: periods.map((p) => ({
      period: p.period,
      status: p.status,
      trigger: p.trigger,
      finalizedAt: p.finalizedAt,
      winners: (p.winners || []).map((w) => ({
        board: w.board,
        rank: w.rank,
        name: w.user?.name || '',
        phone: w.user?.phone || '',
        value: w.value,
        metric: w.metric,
        credits: w.credits,
        credited: w.credited,
      })),
    })),
  };
}

module.exports = {
  BOARDS,
  LEADERBOARD_DEFAULTS,
  DEFAULT_BADGES,
  presentLeaderboardSettings,
  getLeaderboardSettings,
  saveLeaderboardSettings,
  periodKey,
  monthRange,
  shiftPeriod,
  resetDueAt,
  recordSale,
  recordPurchase,
  recordReview,
  undoSale,
  removeReview,
  computeRanking,
  getLeaderboard,
  listPeriods,
  ensureDefaultBadges,
  checkBadges,
  userBadges,
  badgeShowcase,
  updateBadge,
  recheckAllBadges,
  finalizeMonth,
  leaderboardTick,
  backfillEvents,
  startLeaderboardJobs,
  adminOverview,
};
