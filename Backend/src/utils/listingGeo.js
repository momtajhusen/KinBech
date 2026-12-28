const mongoose = require('mongoose');
const { scheduleJob } = require('./jobLock');
const { audienceMatch } = require('./audience');

const EARTH_KM = 6378.1;
let ready = false;

const idOf = (value) => value?._id || value;

function toGeo(point) {
  return point ? { type: 'Point', coordinates: [point.lng, point.lat] } : null;
}

async function geoForListing(doc) {
  // eslint-disable-next-line global-require
  const { listingPoint } = require('./listing');
  const User = mongoose.model('User');
  const Shop = mongoose.model('Shop');
  const sellerId = idOf(doc.seller);
  const shopId = idOf(doc.shopId);
  const [seller, shop] = await Promise.all([
    sellerId ? User.findById(sellerId).select('coordinates location').lean() : null,
    shopId ? Shop.findById(shopId).setOptions({ skipAudience: true }).select('coordinates location').lean() : null,
  ]);
  return toGeo(listingPoint({
    coordinates: doc.coordinates,
    location: doc.location,
    sellerType: doc.sellerType,
    seller,
    shopId: shop,
  }));
}

/** Fills or refreshes geo points for listings in batches. */
async function backfillListingGeo() {
  // eslint-disable-next-line global-require
  const { listingPoint } = require('./listing');
  const Listing = mongoose.model('Listing');
  let lastId = null;
  for (;;) {
    const rows = await Listing.find(lastId ? { _id: { $gt: lastId } } : {})
      .setOptions({ skipAudience: true })
      .sort({ _id: 1 })
      .limit(500)
      .select('coordinates location sellerType seller shopId +geo')
      .populate('seller', 'coordinates location')
      .populate({ path: 'shopId', select: 'coordinates location', options: { skipAudience: true } })
      .lean();
    if (!rows.length) break;
    const ops = [];
    for (const row of rows) {
      const next = toGeo(listingPoint(row));
      const prev = row.geo?.coordinates;
      if (next && prev && prev[0] === next.coordinates[0] && prev[1] === next.coordinates[1]) continue;
      if (!next && !prev) continue;
      ops.push({ updateOne: { filter: { _id: row._id }, update: next ? { $set: { geo: next } } : { $unset: { geo: '' } } } });
    }
    if (ops.length) await Listing.collection.bulkWrite(ops, { ordered: false });
    lastId = rows[rows.length - 1]._id;
  }
  if (!ready) await Listing.collection.createIndex({ geo: '2dsphere', status: 1 });
  ready = true;
}

function startListingGeoJob() {
  backfillListingGeo().catch((error) => console.error('[listingGeo]', error.message));
  // Picks up sellers and shops that moved.
  scheduleJob('listing-geo', 30 * 60 * 1000, backfillListingGeo, { delayMs: 30 * 60 * 1000 });
}

function hasPoint(lat, lng) {
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function geoReady() {
  return ready;
}

function withinRadius(filter, lat, lng, radiusKm) {
  const clause = { geo: { $geoWithin: { $centerSphere: [[lng, lat], radiusKm / EARTH_KM] } } };
  return { ...filter, $and: [...(filter.$and || []), clause] };
}

/** Ids of matching listings ordered by distance, using the 2dsphere index. */
async function nearestListingIds(filter, lat, lng, { skip = 0, limit, radiusKm } = {}) {
  const Listing = mongoose.model('Listing');
  const query = Listing.find(filter).cast(Listing);
  const near = {
    near: { type: 'Point', coordinates: [lng, lat] },
    distanceField: '_distanceM',
    spherical: true,
    key: 'geo',
    query: { ...query, ...(audienceMatch() || {}) },
  };
  if (radiusKm) near.maxDistance = radiusKm * 1000;
  const rows = await Listing.collection.aggregate([
    { $geoNear: near },
    { $skip: skip },
    { $limit: limit },
    { $project: { _id: 1 } },
  ]).toArray();
  return rows.map((row) => row._id);
}

module.exports = { geoForListing, backfillListingGeo, startListingGeoJob, geoReady, hasPoint, withinRadius, nearestListingIds };
