const Shop = require('../models/Shop');
const Listing = require('../models/Listing');
const DemandMatch = require('../models/DemandMatch');
const { haversineDistanceKm, pickCoords } = require('./listing');
const { normalize, searchTokens } = require('./searchMatch');
const { presentLiveDemand } = require('./liveDemand');

function shopPoint(shop, listings) {
  const own = pickCoords(shop);
  if (own) return own;
  for (const listing of listings || []) {
    const point = pickCoords(listing);
    if (point) return point;
  }
  return null;
}

function listingTexts(listing) {
  return [listing?.title, ...(Array.isArray(listing?.searchWords) ? listing.searchWords : [])]
    .map(normalize)
    .filter(Boolean);
}

function inStock(listing) {
  if (listing?.listingKind === 'always') return true;
  return Number(listing?.stock) > 0;
}

function sameCategory(listing, category) {
  if (!category) return false;
  return normalize(listing?.category) === normalize(category);
}

/** Title or search words contain every query word. Category alone is not an item match. */
function itemMatches(listing, query) {
  const tokens = searchTokens(query);
  const texts = listingTexts(listing);
  if (!texts.length) return false;
  if (!tokens.length) {
    const phrase = normalize(query);
    return Boolean(phrase) && texts.some((text) => text.includes(phrase));
  }
  return tokens.every((token) => texts.some((text) => text.includes(token)));
}

/** Same category, and at least one query word in the title or search words. */
function similarItem(listing, query, category) {
  if (!sameCategory(listing, category) || itemMatches(listing, query)) return false;
  const tokens = searchTokens(query);
  const texts = listingTexts(listing);
  if (!tokens.length) return false;
  return tokens.some((token) => texts.some((text) => text.includes(token)));
}

function classifyShopListings(listings, query, category) {
  const active = (listings || []).filter((listing) => listing && listing.status === 'active');
  const green = active.find((listing) => inStock(listing) && itemMatches(listing, query));
  if (green) return { color: 'green', listing: green };

  const yellow = active.find((listing) => inStock(listing) && similarItem(listing, query, category));
  if (yellow) return { color: 'yellow', listing: yellow };

  const sellsCategory = category && active.some((listing) => sameCategory(listing, category));
  if (sellsCategory) return { color: 'red', listing: null };
  return null;
}

function presentMatch(match) {
  return {
    shopId: String(match.shop),
    color: match.color,
    distanceKm: Math.round(Number(match.distanceKm) * 10) / 10,
    category: match.category || '',
    itemTitle: match.itemTitle || '',
    itemPrice: match.itemPrice == null ? null : Number(match.itemPrice),
  };
}

/**
 * Classify active shops inside the live-demand radius.
 * GREEN in stock, YELLOW similar item in the same category, RED sells the category without the item.
 */
async function matchDemandEvent(event, settings) {
  const live = presentLiveDemand(settings);
  if (!live.enabled || !event?._id) return [];
  const lat = Number(event.approxLat);
  const lng = Number(event.approxLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

  const shops = await Shop.find({ status: 'active' }).select('name coordinates location address status').lean();
  if (!shops.length) return [];

  const listings = await Listing.find({
    sellerType: 'shop',
    shopId: { $in: shops.map((shop) => shop._id) },
    status: 'active',
  }).select('shopId title searchWords category stock status listingKind price coordinates').lean();

  const byShop = new Map();
  for (const listing of listings) {
    const key = String(listing.shopId);
    if (!byShop.has(key)) byShop.set(key, []);
    byShop.get(key).push(listing);
  }

  const category = String(event.category || '').trim();
  const rows = [];
  for (const shop of shops) {
    const shopListings = byShop.get(String(shop._id)) || [];
    const point = shopPoint(shop, shopListings);
    if (!point) continue;
    const distanceKm = haversineDistanceKm(lat, lng, point.lat, point.lng);
    if (distanceKm == null || distanceKm > live.radiusKm) continue;
    const classified = classifyShopListings(shopListings, event.query, category);
    if (!classified) continue;
    rows.push({
      event: event._id,
      shop: shop._id,
      color: classified.color,
      distanceKm,
      listing: classified.listing?._id || null,
      itemTitle: classified.listing?.title || '',
      itemPrice: classified.listing?.price == null ? null : Number(classified.listing.price),
      category: category || classified.listing?.category || '',
    });
  }

  await DemandMatch.deleteMany({ event: event._id });
  if (rows.length) await DemandMatch.insertMany(rows);
  return rows.map(presentMatch);
}

module.exports = {
  itemMatches,
  similarItem,
  classifyShopListings,
  matchDemandEvent,
  presentMatch,
};
