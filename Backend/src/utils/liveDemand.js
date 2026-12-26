const DemandEvent = require('../models/DemandEvent');
const { evaluatePublicText } = require('./listingModeration');
const { understandSearch } = require('./searchUnderstanding');

const LIVE_DEMAND_DEFAULTS = {
  enabled: false,
  radiusKm: 5,
  notifyCount: 3,
  cooldownMinutes: 30,
  dailyLimit: 10,
};

const LIVE_DEMAND_LIMITS = {
  radiusKm: [1, 50],
  notifyCount: [1, 10],
  cooldownMinutes: [0, 1440],
  dailyLimit: [1, 100],
};

const DEDUPE_MS = 24 * 60 * 60 * 1000;
const MAX_QUERY = 80;

function presentLiveDemand(raw = {}) {
  const out = { ...LIVE_DEMAND_DEFAULTS, enabled: raw.enabled === true };
  for (const [key, [min, max]] of Object.entries(LIVE_DEMAND_LIMITS)) {
    const value = Number(raw[key]);
    if (Number.isInteger(value) && value >= min && value <= max) out[key] = value;
  }
  return out;
}

function cleanQuery(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
}

function queryKeyOf(value) {
  return cleanQuery(value).toLowerCase();
}

/** About 1 km. Two decimal places is roughly 1.1 km. */
function approximateCoord(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.round(number * 100) / 100;
}

function digitCount(value) {
  return String(value || '').replace(/\D/g, '').length;
}

function hasPersonalDetails(query) {
  const text = String(query || '');
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(text)) return true;
  if (digitCount(text) >= 10) return true;
  if (/\b(?:my name is|call me|whats?app|phone number|mobile number)\b/i.test(text)) return true;
  return false;
}

function cleanCategory(value) {
  const category = String(value || '').trim();
  if (!category || category === 'All' || category === 'More') return '';
  return category.slice(0, 80);
}

async function resolveCategory(query, category, userId) {
  const chosen = cleanCategory(category);
  if (chosen) return chosen;
  const understood = await understandSearch(query, userId).catch(() => null);
  return cleanCategory(understood?.category);
}

/**
 * Save one anonymous demand event for a submitted search.
 * Repeats by the same buyer for the same item are ignored for 24 hours.
 */
async function recordDemandEvent({ userId, query, category, lat, lng, settings }) {
  const live = presentLiveDemand(settings);
  if (!live.enabled) return { recorded: false, reason: 'off' };
  if (!userId) return { recorded: false, reason: 'guest' };

  const cleaned = cleanQuery(query);
  const queryKey = queryKeyOf(cleaned);
  if (queryKey.length < 2) return { recorded: false, reason: 'empty' };
  if (hasPersonalDetails(cleaned)) return { recorded: false, reason: 'private' };

  const safety = await evaluatePublicText({ title: cleaned }, 'listing');
  if (!safety.ok) return { recorded: false, reason: 'private' };

  const since = new Date(Date.now() - DEDUPE_MS);
  const recent = await DemandEvent.findOne({ buyer: userId, queryKey, createdAt: { $gte: since } })
    .select('_id')
    .lean();
  if (recent) return { recorded: false, reason: 'duplicate' };

  const approxLat = approximateCoord(lat);
  const approxLng = approximateCoord(lng);
  const event = await DemandEvent.create({
    buyer: userId,
    query: cleaned,
    queryKey,
    category: await resolveCategory(cleaned, category, userId),
    approxLat: approxLat != null && approxLng != null ? approxLat : null,
    approxLng: approxLat != null && approxLng != null ? approxLng : null,
  });

  return { recorded: true, id: String(event._id) };
}

module.exports = {
  LIVE_DEMAND_DEFAULTS,
  LIVE_DEMAND_LIMITS,
  presentLiveDemand,
  cleanQuery,
  queryKeyOf,
  approximateCoord,
  hasPersonalDetails,
  recordDemandEvent,
};
