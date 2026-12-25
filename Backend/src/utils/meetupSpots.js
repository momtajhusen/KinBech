const mongoose = require('mongoose');
const MeetupSpot = require('../models/MeetupSpot');
const MeetupSpotFeedback = require('../models/MeetupSpotFeedback');
const { SEED_SPOTS } = require('./meetupSpotSeeds');
const { haversineDistanceKm } = require('./listing');

const SITE_BASE = String(process.env.PUBLIC_SITE_URL || 'https://kinbech.com.np').replace(/\/+$/, '');
/** The admin rating counts as this many votes, so a few answers move the score but do not swing it. */
const PRIOR_VOTES = 5;
/** Below this the spot is called out to admins once anyone has said it felt unsafe. */
const LOW_SCORE = 60;
const UNSAFE_ALERT = 2;
const MAX_RADIUS_KM = 50;

function safetyScore({ adminRating = 4, safe = 0, unsafe = 0 }) {
  const prior = Math.min(5, Math.max(1, Number(adminRating) || 4)) / 5;
  return Math.round((100 * (PRIOR_VOTES * prior + safe)) / (PRIOR_VOTES + safe + unsafe));
}

function needsReviewFor(score, unsafeSinceReview) {
  return unsafeSinceReview >= UNSAFE_ALERT || (unsafeSinceReview >= 1 && score < LOW_SCORE);
}

function coordsOf(spot) {
  const [lng, lat] = spot?.location?.coordinates || [];
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

function directionsUrl(point) {
  return point ? `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}` : '';
}

function shareUrlOf(spot) {
  return `${SITE_BASE}/meet/${spot._id}`;
}

/** What the app and website see. `origin` ({lat,lng}) adds distanceKm. */
function presentSpot(spot, { origin = null, admin = false } = {}) {
  const point = coordsOf(spot);
  const distanceKm = origin && point ? Math.round(haversineDistanceKm(origin.lat, origin.lng, point.lat, point.lng) * 10) / 10 : null;
  const out = {
    id: String(spot._id),
    name: spot.name,
    area: spot.area,
    district: spot.district,
    address: spot.address || '',
    type: spot.type,
    lat: point?.lat ?? null,
    lng: point?.lng ?? null,
    hours: spot.hours || '',
    open24h: Boolean(spot.open24h),
    safetyScore: spot.safetyScore,
    votes: { safe: spot.votes?.safe || 0, unsafe: spot.votes?.unsafe || 0 },
    flagged: Boolean(spot.flagged),
    flagReason: spot.flagged ? spot.flagReason || '' : '',
    distanceKm,
    directionsUrl: directionsUrl(point),
    shareUrl: shareUrlOf(spot),
  };
  if (admin) {
    Object.assign(out, {
      adminRating: spot.adminRating,
      status: spot.status,
      needsReview: Boolean(spot.needsReview),
      unsafeSinceReview: spot.unsafeSinceReview || 0,
      reviewedAt: spot.reviewedAt || null,
      flaggedAt: spot.flaggedAt || null,
      timesShared: spot.timesShared || 0,
      seeded: Boolean(spot.seedKey),
      pinVerified: Boolean(spot.pinVerified),
      pinVerifiedAt: spot.pinVerifiedAt || null,
      createdAt: spot.createdAt,
      updatedAt: spot.updatedAt,
    });
  }
  return out;
}

function validPoint(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (lat == null || lng == null || lat === '' || lng === '') return null;
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180 || (la === 0 && ln === 0)) return null;
  return { lat: la, lng: ln };
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Spots people can pick: active and not flagged. Nearest first when `lat/lng` are given
 * (within `radiusKm`, default 10); otherwise grouped by area, safest first.
 */
async function listSpots({ lat, lng, radiusKm, area, q, type, limit } = {}) {
  const origin = validPoint(lat, lng);
  const filter = { status: 'active', flagged: false };
  if (area) filter.area = String(area).slice(0, 60);
  if (type && MeetupSpot.SPOT_TYPES.includes(type)) filter.type = type;
  const text = String(q || '').trim().slice(0, 60);
  if (text) {
    const re = new RegExp(escapeRegex(text), 'i');
    filter.$or = [{ name: re }, { area: re }, { address: re }];
  }
  const max = Math.min(200, Math.max(1, Number(limit) || 100));
  let docs;
  if (origin && !area && !text) {
    const km = Math.min(MAX_RADIUS_KM, Math.max(1, Number(radiusKm) || 10));
    docs = await MeetupSpot.find({
      ...filter,
      location: { $nearSphere: { $geometry: { type: 'Point', coordinates: [origin.lng, origin.lat] }, $maxDistance: km * 1000 } },
    })
      .limit(max)
      .lean();
  } else {
    docs = await MeetupSpot.find(filter).sort({ area: 1, safetyScore: -1, name: 1 }).limit(max).lean();
    if (origin) docs.sort((a, b) => distanceTo(origin, a) - distanceTo(origin, b));
  }
  return docs.map((doc) => presentSpot(doc, { origin }));
}

function distanceTo(origin, spot) {
  const point = coordsOf(spot);
  return point ? haversineDistanceKm(origin.lat, origin.lng, point.lat, point.lng) : Infinity;
}

/** Areas with how many pickable spots each has, for the area chips. */
async function listAreas() {
  const rows = await MeetupSpot.aggregate([
    { $match: { status: 'active', flagged: false } },
    {
      $group: {
        _id: '$area',
        district: { $first: '$district' },
        count: { $sum: 1 },
        lat: { $avg: { $arrayElemAt: ['$location.coordinates', 1] } },
        lng: { $avg: { $arrayElemAt: ['$location.coordinates', 0] } },
      },
    },
    { $sort: { district: 1, _id: 1 } },
  ]);
  return rows.map((row) => ({
    area: row._id,
    district: row.district,
    count: row.count,
    lat: Math.round(row.lat * 1e5) / 1e5,
    lng: Math.round(row.lng * 1e5) / 1e5,
  }));
}

/** Recounts answers for one spot and updates its score and review state. */
async function refreshSpotScore(spotId) {
  const spot = await MeetupSpot.findById(spotId).select('adminRating reviewedAt');
  if (!spot) return null;
  const since = spot.reviewedAt || new Date(0);
  const [counts] = await MeetupSpotFeedback.aggregate([
    { $match: { spot: spot._id } },
    {
      $group: {
        _id: null,
        safe: { $sum: { $cond: ['$safe', 1, 0] } },
        unsafe: { $sum: { $cond: ['$safe', 0, 1] } },
        unsafeSince: { $sum: { $cond: [{ $and: [{ $not: ['$safe'] }, { $gt: ['$updatedAt', since] }] }, 1, 0] } },
      },
    },
  ]);
  const safe = counts?.safe || 0;
  const unsafe = counts?.unsafe || 0;
  const unsafeSinceReview = counts?.unsafeSince || 0;
  const score = safetyScore({ adminRating: spot.adminRating, safe, unsafe });
  return MeetupSpot.findByIdAndUpdate(
    spot._id,
    {
      $set: {
        'votes.safe': safe,
        'votes.unsafe': unsafe,
        unsafeSinceReview,
        safetyScore: score,
        needsReview: needsReviewFor(score, unsafeSinceReview),
      },
    },
    { new: true }
  ).lean();
}

/** Adds the built-in spots that are missing (by seedKey). Admin edits to existing ones are kept. */
async function seedMeetupSpots() {
  let added = 0;
  for (const row of SEED_SPOTS) {
    const { lat, lng, ...fields } = row;
    const result = await MeetupSpot.updateOne(
      { seedKey: row.seedKey },
      {
        $setOnInsert: {
          ...fields,
          location: { type: 'Point', coordinates: [lng, lat] },
          safetyScore: safetyScore({ adminRating: fields.adminRating }),
          pinVerified: false,
        },
      },
      { upsert: true }
    );
    if (result.upsertedCount) added += 1;
  }
  return { added, total: SEED_SPOTS.length };
}

/** First start only: an empty collection gets the built-in list. Deleting spots later does not bring them back. */
async function ensureMeetupSpots() {
  if (await MeetupSpot.exists({})) return { added: 0 };
  return seedMeetupSpots();
}

function isValidId(value) {
  return mongoose.isValidObjectId(value);
}

module.exports = {
  LOW_SCORE,
  safetyScore,
  needsReviewFor,
  presentSpot,
  validPoint,
  listSpots,
  listAreas,
  refreshSpotScore,
  seedMeetupSpots,
  ensureMeetupSpots,
  coordsOf,
  directionsUrl,
  escapeRegex,
  isValidId,
};
