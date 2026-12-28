const mongoose = require('mongoose');
const { geoReady, hasPoint, withinRadius, nearestListingIds } = require('../utils/listingGeo');
const { completedDeals } = require('../utils/dealHistory');
const Listing = require('../models/Listing');
const Shop = require('../models/Shop');
const Report = require('../models/Report');
const Chat = require('../models/Chat');
const User = require('../models/User');
const Notification = require('../models/Notification');
const FlaggedMedia = require('../models/FlaggedMedia');
const { sendUserPush } = require('../utils/callPush');
const { listingPayload, parsePrice, haversineDistanceKm, listingPoint, listingTrustBoost, statusChange } = require('../utils/listing');
const { parseVariantsFromBody } = require('../utils/listingVariants');
const { recordShopMetric, recordShopListingView, recordShopSale } = require('../utils/shopAnalytics');
const listingQueryCache = require('../utils/listingQueryCache');
const {
  evaluateListingModeration,
  evaluatePublicText,
  listingFieldBag,
  publicProhibitedBody,
} = require('../utils/listingModeration');

async function prohibitedListingBody(listingLike) {
  const check = await evaluatePublicText(listingFieldBag(listingLike), 'listing');
  return check.ok ? null : publicProhibitedBody(check);
}
const { estimateForListing, priceReviewReason } = require('../utils/priceCheck');
const { locationPriceRange } = require('../utils/locationPrice');
const { parseBulkFile } = require('../utils/bulkImport');
const { ensureShareCode, shareUrls } = require('../utils/shareLink');
const { notifyLowStock } = require('../utils/listingTrust');
const { assertListingNotSpam } = require('../utils/listingSpamGuard');
const { featureListingWithCredit, completeReferralSoon } = require('../utils/referral');
const { coordsForPlaceName } = require('../utils/nepalLocations');
const { getPlatformSettings } = require('../utils/platformSettings');
const { resolveProductCategory } = require('../utils/productCategory');
const { applyUnderstoodSearch, isRemembered, needsUnderstanding, understandSearch } = require('../utils/searchUnderstanding');
const { buildSearchLogic, compareByOrder } = require('../utils/searchLogic');
const { findRelatedListings } = require('../utils/relatedListings');
const { emitActivity } = require('../utils/realtime');
const { listingActivityEvent } = require('../utils/activityEvents');
const { notifyAdmins, whoLabel, clip } = require('../utils/adminNotify');
const { isAdminRole } = require('../utils/adminScopes');
const { onListingMarkedSold } = require('../utils/deals');
const { recordSale } = require('../utils/leaderboard');
const { confirmAvailable } = require('../utils/listingTrust');
const { MODE_PAUSE_REASON, modeAllowsListing } = require('../utils/sellerMode');
const { duplicatePhotoReason } = require('../utils/imageHash');
const { readUploadBuffer } = require('../utils/serveUploads');
const { forgetAiPhotos, readAiPhoto } = require('../utils/aiPhotoCache');
const { findOwnDuplicate, ownDuplicateAtPublish } = require('../utils/ownDuplicate');
const { compareProductPhotos, SIMILAR_MIN_SCORE } = require('../utils/aiSuggest');
const { queueListingAlerts } = require('../utils/interestAlerts');
const { queuePriceDrop } = require('../utils/priceDropAlerts');
const { parseScheduledAt, onScheduledPublish } = require('../utils/scheduledListings');
const {
  interestScore,
  loadInterestProfile,
  rankForUser,
  recordInterestSoon,
  topInterestCategories,
} = require('../utils/userInterest');
const {
  normalize, searchTokens, queryFilter, searchPhrases, phrasesFilter, scoreName, scoreListing, hasWordMatch,
} = require('../utils/searchMatch');

const SELLER_POPULATE = 'name phone avatarUrl soldCount boughtCount location bio preferences coordinates rankBoost trustTier replyMinutes dealsCompleted ratingAverage reviewCount lastActiveAt createdAt';
const SHOP_POPULATE = 'name logo coverImage tagline phone ratingAverage reviewCount isVerified coordinates location openDays openingHours';
const LISTING_PAGE_DEFAULT = 20;
const LISTING_PAGE_MAX = 50;
const HELD_NOTE = 'Held for manual review.';
const PHOTO_ISSUE_LABELS = {
  nudity: 'nudity or adult content',
  violence: 'violence',
  weapon: 'a weapon',
  drugs: 'drugs',
  person: "a real person's face",
  revealing: 'private body areas highlighted',
  off_topic: 'no clear item for sale',
  qr_code: 'only a QR code or barcode',
  blurry: 'a blurry photo',
  too_dark: 'a photo too dark to see',
  blank: 'a blank photo',
  unclear: 'a photo where the item cannot be made out',
  other: 'content that breaks KinBech rules',
};

function notifyListingHeld(listing, seller) {
  const reason = clip(String(listing.moderationReason || '').replace(HELD_NOTE, ''), 80);
  notifyAdmins({
    scope: 'listings',
    title: 'Listing needs review',
    body: `"${clip(listing.title, 50)}" by ${whoLabel(seller)}${reason ? ` — ${reason}` : ''}`,
    icon: 'hourglass-outline',
    route: 'AdminListings',
    params: { listingId: String(listing._id) },
  });
}

function sentence(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  return /[.!?]$/.test(value) ? value : `${value}.`;
}

/** `imageFlag` comes from the AI photo check on the sell form: { issue, reason }. */
function photoReviewReason(flag) {
  if (!flag || typeof flag !== 'object') return '';
  const label = PHOTO_ISSUE_LABELS[String(flag.issue || '').trim().toLowerCase()];
  if (!label) return '';
  const detail = sentence(String(flag.reason || '').slice(0, 200));
  return `Photo may show ${label}.${detail ? ` ${detail}` : ''}`;
}

/**
 * Every check that can send a listing to manual review: restricted words, category
 * pre-approval, an unsafe photo, and a price of 0 or far from similar items.
 */
const UPLOAD_ISSUE_LABELS = {
  NSFW_BLOCKED: 'nudity or adult content',
  ADULT_IMAGE_TEXT: 'adult text',
  WEAPON_IMAGE: 'a weapon',
  STOCK_OR_WATERMARK: 'a stock or watermarked photo',
  SUSPECT_WATERMARK: 'a watermarked or fake photo',
  FRAUD_IMAGE_TEXT: 'misleading text',
};

/** Photos the upload safety check flagged (they were stored, not rejected). */
async function flaggedPhotoReason(photos) {
  const filenames = (Array.isArray(photos) ? photos : [])
    .map((url) => String(url || '').split('?')[0].split('/').pop())
    .filter(Boolean);
  if (!filenames.length) return '';
  const flagged = await FlaggedMedia.find({ filename: { $in: filenames } }).select('code').lean();
  if (!flagged.length) return '';
  const labels = [...new Set(flagged.map((item) => UPLOAD_ISSUE_LABELS[item.code] || 'content that breaks KinBech rules'))];
  return `Photo may show ${labels.join(', ')}.`;
}

async function collectReviewReasons({ moderation, listingLike, price, excludeId, priceEstimate, imageFlag }) {
  const reasons = [];
  if (moderation.status === 'pending' && moderation.reason) reasons.push(sentence(moderation.reason));
  const photoReason = photoReviewReason(imageFlag);
  if (photoReason) reasons.push(photoReason);
  const uploadReason = await flaggedPhotoReason(listingLike.photos);
  if (uploadReason && uploadReason !== photoReason) reasons.push(uploadReason);
  const duplicateReason = await duplicatePhotoReason(listingLike.photos, listingLike.seller, {
    excludeListingId: excludeId || null,
    createdBefore: listingLike.createdAt || new Date(),
  });
  if (duplicateReason) reasons.push(duplicateReason);
  let priceHeld = false;
  if (!listingLike.hasVariants) {
    const estimate = await estimateForListing({
      title: listingLike.title,
      category: listingLike.category,
      excludeId,
      clientEstimate: priceEstimate,
    });
    const priceReason = priceReviewReason(price, estimate);
    if (priceReason) {
      reasons.push(sentence(priceReason));
      priceHeld = true;
    }
  }
  return { reasons, priceHeld, photoHeld: Boolean(photoReason || uploadReason) };
}

function normalizeSearchWords(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const words = [];
  value.forEach((raw) => {
    const word = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const key = word.toLowerCase();
    if (!word || seen.has(key) || words.length >= 20) return;
    seen.add(key);
    words.push(word);
  });
  return words;
}

function presentListings(payload, userLat, userLng) {
  if (!payload?.listings) return payload;
  let listings = payload.listings.map((listing) => {
    const point = listingPoint(listing);
    let distanceKm = null;
    if (point && userLat != null && userLng != null) {
      const km = haversineDistanceKm(userLat, userLng, point.lat, point.lng);
      distanceKm = Number.isFinite(km) ? Math.round(km * 10) / 10 : null;
    }
    return { ...listing, coordinates: point, distanceKm };
  });
  if (payload.appliedSort === 'distance' && userLat != null && userLng != null) {
    listings = [...listings].sort((a, b) => {
      const da = a.distanceKm == null ? Infinity : a.distanceKm;
      const db = b.distanceKm == null ? Infinity : b.distanceKm;
      return da - db;
    });
  }
  return { ...payload, listings };
}

/** Pagination is mandatory: always coerce page/limit (default 20, max 50). */
function parsePagination(req) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(
    LISTING_PAGE_MAX,
    Math.max(1, parseInt(req.query.limit, 10) || LISTING_PAGE_DEFAULT)
  );
  return { page, limit, skip: (page - 1) * limit };
}

function paginateItems(items, page, limit) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit) || 1);
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    total,
    page: safePage,
    limit,
    totalPages,
    hasMore: safePage < totalPages,
  };
}

function buildListResponse(listings, page, limit, total, appliedSort) {
  const totalPages = Math.max(1, Math.ceil(total / limit) || 1);
  const safePage = Math.min(page, totalPages);
  return {
    listings,
    total,
    page: safePage,
    limit,
    totalPages,
    hasMore: safePage < totalPages,
    appliedSort,
  };
}

function attachDistances(docs, userLat, userLng) {
  return docs.map((doc) => {
    const point = listingPoint(doc);
    if (userLat != null && userLng != null && point) {
      const km = haversineDistanceKm(userLat, userLng, point.lat, point.lng);
      return { doc, distance: km };
    }
    return { doc, distance: null };
  });
}

const LISTING_TEXT_FIELDS = ['title', 'searchWords', 'category', 'description', 'location'];

function isFeaturedQuery(req) {
  const value = String(req.query.featured || '').toLowerCase();
  return value === '1' || value === 'true';
}

function buildBaseFilter(req, { matchMode = 'all' } = {}) {
  const {
    q,
    category,
    status = 'active',
    seller,
    sellerType,
    minPrice,
    maxPrice,
    condition,
  } = req.query;

  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (category && category !== 'All' && category !== 'More') {
    filter.category = category;
  }
  if (condition && condition !== 'All') filter.condition = condition;
  if (sellerType && sellerType !== 'all') filter.sellerType = sellerType;
  if (seller) filter.seller = seller;
  if (req.query.shopId) filter.shopId = req.query.shopId;
  if (isFeaturedQuery(req)) filter.featuredUntil = { $gt: new Date() };
  if (minPrice || maxPrice) {
    filter.price = {};
    if (minPrice) filter.price.$gte = Number(minPrice);
    if (maxPrice) filter.price.$lte = Number(maxPrice);
  }
  const phrases = q && String(q).trim() ? searchPhrases(q, req.query.alt) : [];
  if (phrases.length) {
    filter.$and = [...(filter.$and || []), phrasesFilter(phrases, LISTING_TEXT_FIELDS, matchMode)];
  }
  return filter;
}

async function withPlatformWindow(filter, req) {
  const requested = req.query.status;
  const status = requested ? requested : 'active';
  if (status !== 'active') return filter;
  const settings = await getPlatformSettings();
  const days = Number(settings.listingExpiryDays) || 0;
  if (days > 0) {
    // Global expiry applies to individual items only; a seller confirmation restarts the clock.
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    filter.$and = [
      ...(filter.$and || []),
      { $or: [{ sellerType: 'shop' }, { createdAt: { $gte: cutoff } }, { availabilityConfirmedAt: { $gte: cutoff } }] },
    ];
  }
  return filter;
}

/** How many listings a search finds and the cheapest price, with the same matching as `/listings/search`. */
async function searchSummary(query) {
  const req = { query: { ...query, status: 'active' } };
  let filter = await withPlatformWindow(buildBaseFilter(req), req);
  let count = await Listing.countDocuments(filter);
  const multiWord = searchPhrases(query.q, query.alt).some((phrase) => searchTokens(phrase).length > 1);
  if (!count && multiWord) {
    filter = await withPlatformWindow(buildBaseFilter(req, { matchMode: 'any' }), req);
    count = await Listing.countDocuments(filter);
  }
  if (!count) return { count: 0, cheapest: null };
  const cheapest = await Listing.findOne({ ...filter, price: { ...(filter.price || {}), $gt: 0 } })
    .sort({ price: 1 })
    .select('price')
    .lean();
  return { count, cheapest: cheapest?.price || null };
}

function parseListingKind(value) {
  const kind = String(value || '').trim().toLowerCase();
  return ['single', 'stock', 'always'].includes(kind) ? kind : '';
}

async function ownListing(req, res) {
  const listing = await Listing.findById(req.params.id);
  if (!listing) {
    res.status(404).json({ message: 'Listing not found' });
    return null;
  }
  if (String(listing.seller) !== String(req.user._id)) {
    res.status(403).json({ message: 'You can only update your own listing' });
    return null;
  }
  if (listing.status === 'hidden' && listing.autoHidden?.reason === 'account_suspended') {
    res.status(403).json({ message: 'This listing was hidden by KinBech and cannot be restored yet' });
    return null;
  }
  if (listing.status === 'hidden' && listing.autoHidden?.reason === MODE_PAUSE_REASON) {
    const mode = listing.sellerType === 'shop' ? 'Store or Both' : 'Individual or Both';
    res.status(403).json({ message: `Paused while you sell in another mode. Switch to ${mode} in Seller Preference to show it again.` });
    return null;
  }
  return listing;
}

/** "Still available" — one tap from a push, My Listings, or a hidden listing. Restores auto-hidden items. */
async function confirmListingAvailable(req, res, next) {
  try {
    const listing = await ownListing(req, res);
    if (!listing) return;
    const autoSold = listing.status === 'sold' && listing.trust?.autoSoldAt;
    if (!['active', 'hidden'].includes(listing.status) && !autoSold) {
      return res.status(400).json({ message: 'Only live, auto-hidden or auto-sold listings can be confirmed' });
    }
    const { restored } = await confirmAvailable(listing, { stock: req.body?.stock });
    const fresh = await Listing.findById(listing._id).populate('seller', SELLER_POPULATE).populate('shopId', SHOP_POPULATE);
    res.json({ restored, listing: listingPayload(fresh) });
  } catch (error) {
    next(error);
  }
}

/** One-tap stock for store items: { stock } sets it, { delta } adds or removes. */
async function updateListingStock(req, res, next) {
  try {
    const listing = await ownListing(req, res);
    if (!listing) return;
    if (listing.sellerType !== 'shop') {
      return res.status(400).json({ message: 'Stock applies to store listings only' });
    }
    if (listing.hasVariants) {
      return res.status(400).json({ message: 'Edit the listing to change stock per option' });
    }
    const current = Number(listing.stock) || 0;
    let nextStock = current;
    if (req.body?.stock !== undefined) nextStock = Number(req.body.stock);
    else if (req.body?.delta !== undefined) nextStock = current + Number(req.body.delta);
    if (!Number.isFinite(nextStock)) return res.status(400).json({ message: 'Stock must be a number' });
    nextStock = Math.max(0, Math.floor(nextStock));
    const wasHidden = listing.status === 'hidden';
    if (nextStock > 0 && (wasHidden || listing.status === 'active')) {
      await confirmAvailable(listing, { stock: nextStock });
    } else {
      await Listing.updateOne({ _id: listing._id }, { $set: { stock: nextStock, stockConfirmedAt: new Date() } });
    }
    notifyLowStock({ ...listing.toObject(), stock: nextStock }, current).catch(() => {});
    listingQueryCache.invalidateAll();
    const fresh = await Listing.findById(listing._id).populate('seller', SELLER_POPULATE).populate('shopId', SHOP_POPULATE);
    res.json({ listing: listingPayload(fresh) });
  } catch (error) {
    next(error);
  }
}

/** "All stock is correct" for every store item at once. */
async function confirmAllStock(req, res, next) {
  try {
    const now = new Date();
    const result = await Listing.updateMany(
      { seller: req.user._id, sellerType: 'shop', status: 'active' },
      { $set: { stockConfirmedAt: now, availabilityConfirmedAt: now, 'trust.confirmBy': null } }
    );
    listingQueryCache.invalidateAll();
    res.json({ confirmed: result.modifiedCount || 0 });
  } catch (error) {
    next(error);
  }
}

async function minPriceError(parsedPrice) {
  const settings = await getPlatformSettings();
  const min = Number(settings.minListingPrice) || 0;
  if (min > 0 && parsedPrice < min) {
    return `Minimum listing price is ${min} ${settings.defaultCurrency || 'NPR'}`;
  }
  return '';
}

const useGeo = (lat, lng) => geoReady() && hasPoint(lat, lng);

async function loadListingsByIds(ids) {
  if (!ids.length) return [];
  const docs = await Listing.find({ _id: { $in: ids } })
    .populate('seller', SELLER_POPULATE)
    .populate('shopId', SHOP_POPULATE)
    .lean();
  const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
}

/** One page ordered by distance in the database; listings without a location come last. */
async function nearestPage(filter, lat, lng, { skip, limit, radiusKm }) {
  const scope = radiusKm ? withinRadius(filter, lat, lng, radiusKm) : filter;
  const located = radiusKm ? scope : { ...filter, $and: [...(filter.$and || []), { geo: { $exists: true } }] };
  const [total, locatedTotal, ids] = await Promise.all([
    Listing.countDocuments(scope),
    radiusKm ? null : Listing.countDocuments(located),
    nearestListingIds(filter, lat, lng, { skip, limit, radiusKm }),
  ]);
  const docs = await loadListingsByIds(ids);
  if (!radiusKm && docs.length < limit) {
    const rest = await Listing.find({ ...filter, $and: [...(filter.$and || []), { geo: { $exists: false } }] })
      .populate('seller', SELLER_POPULATE)
      .populate('shopId', SHOP_POPULATE)
      .sort({ createdAt: -1 })
      .skip(Math.max(0, skip - locatedTotal))
      .limit(limit - docs.length)
      .lean();
    docs.push(...rest);
  }
  return { docs, total };
}

const PERSONAL_POOL = 300;

/** Default feed for a signed-in buyer: the newest pool ranked by their interest, then the rest by date. */
async function personalizedListings(req, filter, profile, { page, limit, userLat, userLng, radiusKm }) {
  const { page: _page, limit: _limit, sort: _sort, ...poolQuery } = req.query;
  const poolKey = listingQueryCache.buildListingCacheKey('listings-pool', poolQuery);
  let pool = listingQueryCache.get(poolKey);
  if (!pool) {
    const scoped = radiusKm && useGeo(userLat, userLng) ? withinRadius(filter, userLat, userLng, radiusKm) : filter;
    const docs = await Listing.find(scoped)
      .populate('seller', SELLER_POPULATE)
      .populate('shopId', SHOP_POPULATE)
      .sort({ createdAt: -1 })
      .limit(PERSONAL_POOL)
      .lean();
    const full = docs.length >= PERSONAL_POOL && (!radiusKm || scoped !== filter);
    pool = { docs, total: full ? await Listing.countDocuments(scoped) : docs.length, full };
    listingQueryCache.set(poolKey, pool);
  }

  let entries = attachDistances(pool.docs, userLat, userLng);
  if (radiusKm && !useGeo(userLat, userLng)) entries = entries.filter(({ distance }) => distance != null && distance <= radiusKm);
  const ranked = rankForUser(entries, profile, { userId: req.user._id, diversify: !req.query.category });
  const total = pool.full ? pool.total : ranked.length;
  const start = (page - 1) * limit;
  let items = ranked.slice(start, start + limit);

  if (pool.full && items.length < limit && start + items.length < total) {
    const restScope = radiusKm && useGeo(userLat, userLng) ? withinRadius(filter, userLat, userLng, radiusKm) : filter;
    const rest = await Listing.find({ ...restScope, _id: { $nin: pool.docs.map((doc) => doc._id) } })
      .populate('seller', SELLER_POPULATE)
      .populate('shopId', SHOP_POPULATE)
      .sort({ createdAt: -1 })
      .skip(Math.max(0, start - ranked.length))
      .limit(limit - items.length)
      .lean();
    items = items.concat(attachDistances(rest, userLat, userLng));
  }

  const totalPages = Math.max(1, Math.ceil(total / limit) || 1);
  return presentListings(
    {
      listings: items.map(({ doc, distance }) => listingPayload(doc, distance)),
      total,
      page,
      limit,
      totalPages,
      hasMore: start + items.length < total,
      appliedSort: 'recommended',
      personalized: true,
    },
    userLat,
    userLng,
  );
}

async function getListings(req, res, next) {
  try {
    const filter = await withPlatformWindow(buildBaseFilter(req), req);
    const {
      lat, lng, radius, sort,
    } = req.query;

    const userLat = lat != null && lat !== '' ? Number(lat) : null;
    const userLng = lng != null && lng !== '' ? Number(lng) : null;
    const radiusKm = radius && Number(radius) > 0 ? Number(radius) : null;
    const sortMode = String(sort || 'newest').toLowerCase();
    const { page, limit, skip } = parsePagination(req);

    if (req.user && req.query.category && page === 1) {
      recordInterestSoon(req.user._id, {
        kind: 'category',
        category: req.query.category,
        coords: { lat: userLat, lng: userLng },
        radiusKm,
      });
    }
    if (req.user && (!sort || sortMode === 'recommended')) {
      const profile = await loadInterestProfile(req.user._id);
      if (profile) {
        return res.json(await personalizedListings(req, filter, profile, { page, limit, userLat, userLng, radiusKm }));
      }
    }

    const cacheKey = listingQueryCache.buildListingCacheKey('listings-geo2', {
      ...req.query,
      page,
      limit,
    });
    // Boosts expire by the minute, so boosted-only lists skip the cache.
    const useCache = !isFeaturedQuery(req);
    const cached = useCache ? listingQueryCache.get(cacheKey) : null;
    if (cached) {
      return res.json(presentListings(cached, userLat, userLng));
    }

    const mongoSort = {};
    if (sortMode === 'price-low') {
      mongoSort.price = 1;
    } else if (sortMode === 'price-high') {
      mongoSort.price = -1;
    } else {
      mongoSort.createdAt = -1;
    }

    const geo = useGeo(userLat, userLng);
    if (geo && sortMode === 'distance') {
      const { docs, total } = await nearestPage(filter, userLat, userLng, { skip, limit, radiusKm });
      const listings = attachDistances(docs, userLat, userLng).map(({ doc, distance }) => listingPayload(doc, distance));
      const payload = buildListResponse(listings, page, limit, total, sortMode);
      if (useCache) listingQueryCache.set(cacheKey, payload);
      return res.json(presentListings(payload, userLat, userLng));
    }
    const scoped = geo && radiusKm ? withinRadius(filter, userLat, userLng, radiusKm) : filter;

    // Fast path: DB-level skip/limit when we don't need in-memory distance/radius sorting
    const needsMemoryPath = !geo && (Boolean(radiusKm) || sortMode === 'distance');
    if (!needsMemoryPath) {
      const [total, docs] = await Promise.all([
        Listing.countDocuments(scoped),
        Listing.find(scoped)
          .populate('seller', SELLER_POPULATE)
          .populate('shopId', SHOP_POPULATE)
          .sort(mongoSort)
          .skip(skip)
          .limit(limit)
          .lean(),
      ]);

      const listings = attachDistances(docs, userLat, userLng).map(({ doc, distance }) =>
        listingPayload(doc, distance)
      );
      // Soft boost: verified sellers float up within the page for browse/newest
      if (sortMode !== 'price-low' && sortMode !== 'price-high') {
        listings.sort((a, b) => {
          const score = (item) =>
            item.verificationKind === 'business' ? 2 : item.verificationKind === 'phone' ? 1 : 0;
          const diff = score(b) - score(a);
          if (diff !== 0) return diff;
          return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
        });
      }
      const payload = buildListResponse(listings, page, limit, total, sortMode);
      if (useCache) listingQueryCache.set(cacheKey, payload);
      return res.json(presentListings(payload, userLat, userLng));
    }

    const docs = await Listing.find(filter)
      .populate('seller', SELLER_POPULATE)
      .populate('shopId', SHOP_POPULATE)
      .sort(mongoSort)
      .limit(200)
      .lean();

    const withDistance = attachDistances(docs, userLat, userLng);

    const filteredByRadius = withDistance.filter(({ distance }) => {
      if (!radiusKm) return true;
      if (distance == null) return false;
      return distance <= radiusKm;
    });

    let final;
    if (sortMode === 'distance' && userLat != null && userLng != null) {
      final = filteredByRadius.slice().sort((a, b) => {
        const da = a.distance == null ? Infinity : a.distance;
        const db = b.distance == null ? Infinity : b.distance;
        const diff = da - db;
        if (Math.abs(diff) > 5) return diff;
        return listingTrustBoost(b.doc) - listingTrustBoost(a.doc);
      });
    } else if (sortMode === 'price-low') {
      final = filteredByRadius.slice().sort((a, b) => {
        const diff = a.doc.price - b.doc.price;
        if (diff !== 0) return diff;
        return listingTrustBoost(b.doc) - listingTrustBoost(a.doc);
      });
    } else if (sortMode === 'price-high') {
      final = filteredByRadius.slice().sort((a, b) => {
        const diff = b.doc.price - a.doc.price;
        if (diff !== 0) return diff;
        return listingTrustBoost(b.doc) - listingTrustBoost(a.doc);
      });
    } else {
      // newest — verified sellers slightly above peers of similar age
      final = filteredByRadius.slice().sort((a, b) => {
        const trustDiff = listingTrustBoost(b.doc) - listingTrustBoost(a.doc);
        if (trustDiff !== 0) return trustDiff;
        const ta = new Date(a.doc.createdAt || 0).getTime();
        const tb = new Date(b.doc.createdAt || 0).getTime();
        return tb - ta;
      });
    }

    const paged = paginateItems(final, page, limit);
    const payload = {
      listings: paged.items.map(({ doc, distance }) => listingPayload(doc, distance)),
      total: paged.total,
      page: paged.page,
      limit: paged.limit,
      totalPages: paged.totalPages,
      hasMore: paged.hasMore,
      appliedSort: sortMode,
    };
    if (useCache) listingQueryCache.set(cacheKey, payload);
    return res.json(presentListings(payload, userLat, userLng));
  } catch (error) {
    next(error);
  }
}

/** Replaces the request's search with what the AI understood from `typed`; true when it understood something. */
async function understandInto(req, typed) {
  req.searchUnderstood = true;
  const search = await understandSearch(typed, req.user?._id).catch(() => null);
  if (!search) {
    req.searchUnderstood = false;
    return false;
  }
  // Express 5 parses `req.query` on every read, so the new query replaces it on this request.
  Object.defineProperty(req, 'query', { value: applyUnderstoodSearch(req.query, search), writable: true, configurable: true });
  const { q, alt, category, minPrice, maxPrice, condition, sort } = req.query;
  req.searchUnderstood = {
    english: search.english || '', items: search.items || [], q, alt: alt || null, category: category || null,
    minPrice: minPrice || null, maxPrice: maxPrice || null, condition: condition || null, sort,
    where: search.where || [], order: search.order || [],
  };
  return true;
}

async function searchListings(req, res, next) {
  try {
    // Hindi/Nepali (any script) and whole sentences never match English titles as text; the AI first turns them into
    // every item named, the category, price range, condition and order. A single plain word is tried as text first.
    const typed = String(req.query.q || '').trim();
    const canUnderstand = typed && !req.query.alt && !req.searchUnderstood;
    if (canUnderstand && (needsUnderstanding(typed) || isRemembered(typed))) await understandInto(req, typed);
    const logic = await buildSearchLogic(req.query.where, req.query.order);
    const searchFilter = (options) => {
      const base = buildBaseFilter(req, options);
      if (logic.clauses.length) base.$and = [...(base.$and || []), ...logic.clauses];
      return withPlatformWindow(base, req);
    };
    const filter = await searchFilter();
    const {
      lat, lng, radius, sort,
    } = req.query;

    const userLat = lat != null && lat !== '' ? Number(lat) : null;
    const userLng = lng != null && lng !== '' ? Number(lng) : null;
    const radiusKm = radius && Number(radius) > 0 ? Number(radius) : null;
    const queryText = (req.query.q || '').toString().trim();
    const sortMode = String(sort || (queryText ? 'relevance' : 'distance')).toLowerCase();
    const { page, limit } = parsePagination(req);

    if (req.user && queryText && page === 1) {
      recordInterestSoon(req.user._id, {
        kind: 'search',
        query: queryText,
        category: req.query.category,
        coords: { lat: userLat, lng: userLng },
        radiusKm,
      });
    }
    const wantsProfile = (queryText && sortMode === 'relevance') || sortMode === 'recommended';
    const profile = req.user && wantsProfile ? await loadInterestProfile(req.user._id) : null;

    const cacheKey = listingQueryCache.buildListingCacheKey('listings-search-geo3', {
      ...req.query,
      page,
      limit,
    });
    const useCache = !profile && !isFeaturedQuery(req);
    const cached = useCache ? listingQueryCache.get(cacheKey) : null;
    if (cached) {
      return res.json(presentListings(cached, userLat, userLng));
    }

    const geo = useGeo(userLat, userLng);
    const geoRadius = [radiusKm];
    for (const row of logic.where) {
      if (row.field !== 'distanceKm') continue;
      if (row.op === '<' || row.op === '<=') geoRadius.push(Number(row.value));
      if (row.op === 'between') geoRadius.push(Number(row.value[1]));
    }
    const radii = geoRadius.filter((km) => km > 0);
    const scopeKm = geo && radii.length ? Math.min(...radii) : null;
    const firstOrder = logic.order[0];
    const knownSorts = ['recommended', 'relevance', 'price-low', 'price-high', 'newest', 'trending'];
    const byDistance = geo && (firstOrder
      ? firstOrder.field === 'distanceKm' && firstOrder.dir === 'asc'
      : !knownSorts.includes(sortMode));
    const orderPath = { price: 'price', views: 'views', stock: 'stock', postedDaysAgo: 'createdAt' }[firstOrder?.field];
    const orderDir = (firstOrder?.dir === 'desc') !== (firstOrder?.field === 'postedDaysAgo') ? -1 : 1;
    const candidateSort = orderPath
      ? { [orderPath]: orderDir }
      : { 'price-low': { price: 1 }, 'price-high': { price: -1 }, trending: { views: -1 } }[sortMode] || { createdAt: -1 };
    // Grow the candidate set with the page so later pages are not cut off.
    const candidateLimit = Math.min(1000, Math.max(250, page * limit + 100));
    let matchedTotal = 0;
    const fetchDocs = async (query) => {
      const scoped = scopeKm ? withinRadius(query, userLat, userLng, scopeKm) : query;
      if (byDistance) {
        const { docs, total } = await nearestPage(query, userLat, userLng, { skip: 0, limit: candidateLimit, radiusKm: scopeKm });
        matchedTotal = total;
        return docs;
      }
      const [docs, total] = await Promise.all([
        Listing.find(scoped)
          .populate('seller', SELLER_POPULATE)
          .populate('shopId', SHOP_POPULATE)
          .sort(candidateSort)
          .limit(candidateLimit)
          .lean(),
        Listing.countDocuments(scoped),
      ]);
      matchedTotal = total;
      return docs;
    };

    const phrases = queryText ? searchPhrases(queryText, req.query.alt).map((phrase) => [phrase, searchTokens(phrase)]) : [];
    const tokens = [...new Set(phrases.flatMap(([, words]) => words))];
    const relevanceOf = (doc) => Math.max(0, ...phrases.map(([phrase, words]) => scoreListing(doc, phrase, words)));
    const rankDocs = (docs) => docs.map((doc) => {
      const point = listingPoint(doc);
      let distance = null;
      if (userLat != null && userLng != null && point) {
        distance = haversineDistanceKm(userLat, userLng, point.lat, point.lng);
      }
      const trust = listingTrustBoost(doc);
      const personal = profile ? interestScore(doc, profile) * 20 : 0;
      const relevance = queryText ? relevanceOf(doc) + trust + personal : trust;
      return { doc, distance, relevance, trust };
    }).filter((row) => {
      if (!logic.checks.every((check) => check(row))) return false;
      if (!radiusKm || scopeKm) return true;
      if (row.distance == null) return false;
      return row.distance <= radiusKm;
    });

    let matchMode = 'all';
    let sorted = rankDocs(await fetchDocs(filter));
    if (!sorted.length && phrases.some(([, words]) => words.length > 1)) {
      matchMode = 'partial';
      const looseDocs = await fetchDocs(await searchFilter({ matchMode: 'any' }));
      sorted = rankDocs(looseDocs.filter((doc) => hasWordMatch(doc, tokens)));
    }

    if (sortMode === 'recommended') {
      if (profile) {
        sorted = rankForUser(sorted, profile, { userId: req.user._id, diversify: !req.query.category });
      } else {
        sorted.sort((a, b) => new Date(b.doc.createdAt || 0) - new Date(a.doc.createdAt || 0));
      }
    } else if (sortMode === 'relevance') {
      sorted.sort((a, b) => {
        const diff = b.relevance - a.relevance;
        if (diff !== 0) return diff;
        const trustDiff = b.trust - a.trust;
        if (trustDiff !== 0) return trustDiff;
        const da = a.distance == null ? Infinity : a.distance;
        const db = b.distance == null ? Infinity : b.distance;
        return da - db;
      });
    } else if (sortMode === 'distance' && userLat != null && userLng != null) {
      sorted.sort((a, b) => {
        const da = a.distance == null ? Infinity : a.distance;
        const db = b.distance == null ? Infinity : b.distance;
        const diff = da - db;
        if (Math.abs(diff) > 5) return diff;
        const trustDiff = b.trust - a.trust;
        if (trustDiff !== 0) return trustDiff;
        return b.relevance - a.relevance;
      });
    } else if (sortMode === 'price-low') {
      sorted.sort((a, b) => {
        const diff = a.doc.price - b.doc.price;
        if (diff !== 0) return diff;
        return b.trust - a.trust;
      });
    } else if (sortMode === 'price-high') {
      sorted.sort((a, b) => {
        const diff = b.doc.price - a.doc.price;
        if (diff !== 0) return diff;
        return b.trust - a.trust;
      });
    } else if (sortMode === 'newest') {
      sorted.sort((a, b) => {
        const trustDiff = b.trust - a.trust;
        if (trustDiff !== 0) return trustDiff;
        const ta = new Date(a.doc.createdAt || 0).getTime();
        const tb = new Date(b.doc.createdAt || 0).getTime();
        return tb - ta;
      });
    } else if (sortMode === 'trending') {
      sorted.sort((a, b) => {
        const viewDiff = (Number(b.doc.views) || 0) - (Number(a.doc.views) || 0);
        if (a.distance != null && b.distance != null && Math.abs(a.distance - b.distance) > 2) {
          return a.distance - b.distance;
        }
        if (viewDiff !== 0) return viewDiff;
        const da = a.distance == null ? Infinity : a.distance;
        const db = b.distance == null ? Infinity : b.distance;
        return da - db;
      });
    } else {
      sorted.sort((a, b) => {
        const da = a.distance == null ? Infinity : a.distance;
        const db = b.distance == null ? Infinity : b.distance;
        const diff = da - db;
        if (Math.abs(diff) > 5) return diff;
        const trustDiff = b.trust - a.trust;
        if (trustDiff !== 0) return trustDiff;
        return b.relevance - a.relevance;
      });
    }

    // The order the buyer asked for comes first; the usual ranking above settles ties.
    if (logic.order.length) sorted.sort(compareByOrder(logic.order));

    if (!sorted.length && canUnderstand && !req.searchUnderstood && await understandInto(req, typed)) {
      return searchListings(req, res, next);
    }

    const paged = paginateItems(sorted, page, limit);
    const exactTotal = matchMode === 'all' && !logic.checks.length && (!radiusKm || scopeKm) && sorted.length >= candidateLimit;
    if (exactTotal && matchedTotal > paged.total) {
      paged.total = Math.min(matchedTotal, 1000);
      paged.totalPages = Math.ceil(paged.total / limit);
      paged.hasMore = paged.page < paged.totalPages;
    }
    const payload = {
      listings: paged.items.map(({ doc, distance }) => listingPayload(doc, distance)),
      total: paged.total,
      page: paged.page,
      limit: paged.limit,
      totalPages: paged.totalPages,
      hasMore: paged.hasMore,
      appliedSort: sortMode,
      matchMode,
      understood: req.searchUnderstood || null,
    };
    if (useCache) listingQueryCache.set(cacheKey, payload);
    return res.json(presentListings(payload, userLat, userLng));
  } catch (error) {
    next(error);
  }
}

const SUGGESTION_LIMIT = 8;

async function getSearchSuggestions(req, res, next) {
  try {
    const q = String(req.query.q || '').trim().slice(0, 60);
    const tokens = searchTokens(q);
    if (!q) return res.json({ suggestions: [], categories: [], stores: [] });

    const cacheKey = listingQueryCache.buildListingCacheKey('listings-suggest', { q: normalize(q) });
    const cached = listingQueryCache.get(cacheKey);
    if (cached) return res.json(cached);

    const nameFilter = queryFilter(q, ['name'], 'all');
    const [docs, shops] = await Promise.all([
      Listing.find({ status: 'active', ...queryFilter(q, ['title', 'searchWords', 'category'], 'all') })
        .select('title searchWords category photos')
        .sort({ createdAt: -1 })
        .limit(120)
        .lean(),
      Shop.find({ status: 'active', ...nameFilter })
        .select('name logo category isVerified')
        .limit(12)
        .lean(),
    ]);

    const phrases = new Map();
    const addPhrase = (text, type, photo) => {
      const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 70);
      const score = scoreName(clean, q, tokens);
      if (!clean || score <= 0) return;
      const key = clean.toLowerCase();
      const prev = phrases.get(key);
      if (prev) {
        prev.count += 1;
        if (!prev.photo && photo) prev.photo = photo;
        return;
      }
      phrases.set(key, { text: clean, type, photo: photo || '', count: 1, score });
    };

    const categoryCounts = new Map();
    docs.forEach((doc) => {
      addPhrase(doc.title, 'listing', doc.photos?.[0]);
      (doc.searchWords || []).forEach((word) => addPhrase(word, 'keyword'));
      if (doc.category && scoreName(doc.category, q, tokens) > 0) {
        categoryCounts.set(doc.category, (categoryCounts.get(doc.category) || 0) + 1);
      }
    });

    const suggestions = [...phrases.values()]
      .sort((a, b) => (b.score - a.score) || (b.count - a.count) || (a.text.length - b.text.length))
      .slice(0, SUGGESTION_LIMIT)
      .map(({ text, type, photo, count }) => ({ text, type, photo, count }));

    const categories = [...categoryCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count }));

    const stores = shops
      .map((shop) => ({ shop, score: scoreName(shop.name, q, tokens) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ shop }) => ({
        id: shop._id,
        name: shop.name,
        logo: shop.logo || '',
        category: shop.category || '',
        isVerified: Boolean(shop.isVerified),
      }));

    const payload = { suggestions, categories, stores };
    listingQueryCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (error) {
    return next(error);
  }
}

/** Categories this buyer browses most, strongest first (used to order category chips). */
async function getMyInterests(req, res, next) {
  try {
    res.json({ categories: await topInterestCategories(req.user._id) });
  } catch (error) {
    next(error);
  }
}

async function getMyCategoryUsage(req, res, next) {
  try {
    const rows = await Listing.aggregate([
      {
        $match: {
          seller: req.user._id,
          status: { $in: ['active', 'pending', 'sold'] },
        },
      },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
    ]);
    res.json({
      categories: rows
        .filter((row) => row._id)
        .map((row) => ({ name: row._id, count: row.count })),
    });
  } catch (error) {
    next(error);
  }
}

async function getMyListings(req, res, next) {
  try {
    const listings = await Listing.find({ seller: req.user._id })
      .populate('seller', 'name phone avatarUrl soldCount boughtCount location bio preferences')
      .populate('shopId', 'name logo ratingAverage reviewCount')
      .sort({ createdAt: -1 })
      .lean();

    const listingIds = listings.map((l) => l._id);
    let chatCountMap = {};
    if (listingIds.length) {
      const chatCounts = await Chat.aggregate([
        { $match: { listing: { $in: listingIds } } },
        { $group: { _id: '$listing', count: { $sum: 1 } } },
      ]);
      chatCountMap = Object.fromEntries(
        chatCounts.map((row) => [String(row._id), row.count]),
      );
    }

    res.json({
      listings: listings.map((listing) =>
        listingPayload(listing, null, {
          chats: chatCountMap[String(listing._id)] || 0,
        }),
      ),
    });
  } catch (error) {
    next(error);
  }
}

async function getMyPurchases(req, res, next) {
  try {
    const { purchases } = await completedDeals(req.user._id, {
      path: 'listing',
      populate: [
        { path: 'seller', select: 'name phone avatarUrl soldCount boughtCount' },
        { path: 'shopId', select: 'name logo ratingAverage reviewCount isVerified' },
      ],
    });
    const listings = purchases.map(({ chatId, listing, amount, at }) => ({
      ...listingPayload(listing),
      purchase: { chatId, amount, at },
    }));
    res.json({ listings });
  } catch (error) {
    next(error);
  }
}

/** Pending/removed listings: only the seller, admins, and buyers already chatting about it. */
async function canViewListing(doc, user) {
  if (doc.status === 'active' || doc.status === 'sold') return true;
  if (!user) return false;
  if (String(doc.seller?._id || doc.seller) === String(user._id) || isAdminRole(user.role)) return true;
  return Boolean(await Chat.exists({ listing: doc._id, participants: user._id }));
}

async function getListing(req, res, next) {
  try {
    const { lat, lng } = req.query;
    const userLat = lat != null && lat !== '' ? Number(lat) : null;
    const userLng = lng != null && lng !== '' ? Number(lng) : null;

    const doc = await Listing.findById(req.params.id)
      .populate('seller', SELLER_POPULATE)
      .populate('shopId', SHOP_POPULATE);

    if (!doc || !(await canViewListing(doc, req.user))) {
      return res.status(404).json({ message: 'Listing not found' });
    }

    if (req.user && String(doc.seller?._id || doc.seller) !== String(req.user._id)) {
      recordInterestSoon(req.user._id, { kind: 'view', listing: doc, coords: { lat: userLat, lng: userLng } });
    }

    try {
      doc.views = (Number(doc.views) || 0) + 1;
      await doc.save();
      if (doc.shopId?._id || doc.shopId) {
        const shopId = doc.shopId._id || doc.shopId;
        const isOwner = req.user && String(doc.seller?._id || doc.seller) === String(req.user._id);
        if (!isOwner) {
          recordShopMetric(shopId, 'listingViews').catch(() => {});
          recordShopListingView(shopId, doc._id).catch(() => {});
        }
      }
    } catch (e) {
      // Ignore increment failures
    }

    let distance = null;
    const point = listingPoint(doc);
    if (userLat != null && userLng != null && point) {
      distance = haversineDistanceKm(userLat, userLng, point.lat, point.lng);
    }

    const presented = presentListings({ listings: [listingPayload(doc, distance)] }, userLat, userLng);
    res.json({ listing: presented.listings[0] });
  } catch (error) {
    next(error);
  }
}

async function incrementView(req, res, next) {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ message: 'Listing id required' });
    }
    const listing = await Listing.findById(id).select('shopId seller').lean();
    await Listing.updateOne({ _id: id }, { $inc: { views: 1 } }).exec();
    if (listing?.shopId) {
      const isOwner = req.user && String(listing.seller) === String(req.user._id);
      if (!isOwner) {
        recordShopMetric(listing.shopId, 'listingViews').catch(() => {});
        recordShopListingView(listing.shopId, listing._id).catch(() => {});
      }
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function createListing(req, res, next) {
  try {
    const {
      title,
      description,
      price,
      category,
      condition,
      photos,
      location,
      coordinates,
      meetupOption,
      sellerType = 'individual',
      shopId,
      // Shop-specific fields
      stock,
      brand,
      sku,
      originalPrice,
      isOnSale,
      hasVariants,
      variantOptions,
      variants,
    } = req.body;

    const parsedPrice = parsePrice(price);
    if (!title || Number.isNaN(parsedPrice) || !category) {
      return res.status(400).json({ message: 'Title, price, and category are required' });
    }
    const schedule = parseScheduledAt(req.body.scheduledAt);
    if (!schedule.ok) {
      return res.status(400).json({ message: schedule.message, code: 'BAD_SCHEDULE' });
    }
    const priceError = await minPriceError(parsedPrice);
    if (priceError) {
      return res.status(400).json({ message: priceError });
    }
    const platform = await getPlatformSettings();

    const variantResult = parseVariantsFromBody(
      { hasVariants, variantOptions, variants },
      parsedPrice,
      sellerType,
    );
    if (!variantResult.ok) {
      return res.status(400).json({ message: variantResult.message });
    }

    // Validate seller type
    if (!['individual', 'shop'].includes(sellerType)) {
      return res.status(400).json({ message: 'Invalid seller type' });
    }
    if (!modeAllowsListing(req.user, sellerType)) {
      return res.status(403).json({
        code: 'seller_mode',
        message: sellerType === 'shop'
          ? 'Switch to Store or Both in Seller Preference to post store products.'
          : 'Switch to Individual or Both in Seller Preference to post personal items.',
      });
    }

    let shopRecord = null;
    if (sellerType === 'shop') {
      if (!shopId) {
        return res.status(400).json({ message: 'Shop ID is required for shop listings' });
      }

      shopRecord = await Shop.findById(shopId);
      if (!shopRecord) {
        return res.status(404).json({ message: 'Shop not found' });
      }

      if (String(shopRecord.owner) !== String(req.user._id)) {
        return res.status(403).json({ message: 'You can only create listings for your own shop' });
      }
    }

    let resolvedLocation = location || '';
    let resolvedCoordinates =
      coordinates && (coordinates.lat != null || coordinates.lng != null)
        ? { lat: Number(coordinates.lat) || null, lng: Number(coordinates.lng) || null }
        : { lat: null, lng: null };

    if (shopRecord) {
      if (!resolvedLocation && shopRecord.location) {
        resolvedLocation = shopRecord.location;
      }
      if (
        resolvedCoordinates.lat == null &&
        resolvedCoordinates.lng == null &&
        shopRecord.coordinates
      ) {
        resolvedCoordinates = shopRecord.coordinates;
      }
    }

    if (
      (resolvedCoordinates.lat == null || resolvedCoordinates.lng == null) &&
      resolvedLocation
    ) {
      const named = coordsForPlaceName(resolvedLocation);
      if (named) resolvedCoordinates = named;
    }

    const spamCheck = await assertListingNotSpam(req.user, {
      title,
      price: parsedPrice,
      sellerType,
      shop: shopRecord,
    });
    if (!spamCheck.ok) {
      return res.status(spamCheck.httpStatus || 400).json({
        message: spamCheck.message,
        code: spamCheck.code,
        ...(spamCheck.meta || {}),
      });
    }

    const confirmDuplicate = req.body.confirmDuplicate === true;
    const repeat = await ownDuplicateAtPublish({ userId: req.user._id, title, category, price: parsedPrice });
    if (repeat && !confirmDuplicate) {
      await Listing.populate(repeat.doc, [{ path: 'seller', select: SELLER_POPULATE }, { path: 'shopId', select: SHOP_POPULATE }]);
      return res.status(409).json({
        code: 'POSSIBLE_DUPLICATE',
        message: 'You already posted this item. Edit the existing listing instead of posting it again.',
        existing: listingPayload(repeat.doc),
      });
    }

    const prohibited = await prohibitedListingBody({
      title,
      description,
      category,
      brand,
      sku,
      location: resolvedLocation,
      searchWords: normalizeSearchWords(req.body.searchWords),
      variantOptions: variantResult.variantOptions,
      variants: variantResult.variants,
    });
    if (prohibited) {
      return res.status(400).json(prohibited);
    }

    const resolvedCategory = await resolveProductCategory({
      name: category,
      title,
      description,
      createIfMissing: true,
    });

    const listingData = {
      seller: req.user._id,
      isTest: Boolean(req.user.isTester),
      sellerType,
      title: String(title).trim(),
      description: description || '',
      price: parsedPrice,
      currency: req.body.currency || platform.defaultCurrency || 'NPR',
      category: resolvedCategory?.name || String(category).trim(),
      condition: condition || 'Good',
      photos: Array.isArray(photos) ? photos : [],
      location: resolvedLocation,
      coordinates: resolvedCoordinates,
      meetupOption: meetupOption || 'Public place',
      searchWords: normalizeSearchWords(req.body.searchWords),
    };

    // Add shop-specific fields
    if (sellerType === 'shop') {
      listingData.shopId = shopId;
      listingData.brand = brand || '';
      listingData.sku = sku || '';
      listingData.originalPrice = originalPrice || null;
      listingData.isOnSale = isOnSale || false;
      listingData.hasVariants = variantResult.hasVariants;
      listingData.variantOptions = variantResult.variantOptions;
      listingData.variants = variantResult.variants;
      listingData.stock = variantResult.hasVariants
        ? variantResult.stock
        : Math.max(0, Number(stock) || 1);
      listingData.listingKind = parseListingKind(req.body.listingKind) || 'stock';
      listingData.lowStockLimit = req.body.lowStockLimit !== undefined
        ? Math.max(0, Math.floor(Number(req.body.lowStockLimit) || 0))
        : 5;
      listingData.stockConfirmedAt = new Date();
    } else {
      listingData.listingKind = 'single';
    }

    const moderation = await evaluateListingModeration(listingData);
    if (!moderation.ok) {
      return res.status(moderation.httpStatus || 400).json(publicProhibitedBody(moderation));
    }
    const { reasons, priceHeld, photoHeld } = await collectReviewReasons({
      moderation,
      listingLike: listingData,
      price: parsedPrice,
      priceEstimate: req.body.priceEstimate,
      imageFlag: req.body.imageFlag,
    });
    if (req.user.trustTier === 'restricted') {
      reasons.push('New listings from this account are checked by our team first.');
    }
    if (repeat && confirmDuplicate) {
      reasons.push(`Looks like a repeat of your listing "${repeat.doc.title}".`);
    }
    if (reasons.length) {
      moderation.status = 'pending';
      moderation.reason = `${reasons.join(' ')} ${HELD_NOTE}`;
    }

    listingData.status = moderation.status;
    listingData.statusChange = moderation.status === 'active'
      ? statusChange('active', 'seller', 'posted')
      : statusChange(moderation.status, 'auto', moderation.status === 'pending' ? 'review' : 'blocked');
    if (schedule.date) {
      // A held listing keeps its time; approval then schedules it instead of publishing.
      listingData.scheduledAt = schedule.date;
      if (moderation.status === 'active') {
        listingData.status = 'scheduled';
        listingData.statusChange = statusChange('scheduled', 'seller', 'scheduled');
      }
    }
    listingData.moderationReason = moderation.reason || '';
    listingData.matchedKeywords = moderation.matchedKeywords || [];
    listingData.heldAt = moderation.status === 'pending' ? new Date() : null;

    const listing = await Listing.create(listingData);
    if (listing.sellerType === 'shop') {
      ensureShareCode(listing).catch(() => {});
      if (stock !== undefined && stock !== null && String(stock).trim() !== '') {
        notifyLowStock(listing, 5).catch(() => {});
      }
    }
    emitActivity(listingActivityEvent(listing));
    if (listing.status === 'pending') notifyListingHeld(listing, req.user);
    if (listing.status === 'active') {
      queueListingAlerts(listing);
      completeReferralSoon(listing.seller, 'listing');
      require('./showroomController').notifyShowroomFollowers(listing);
    }

    await listing.populate('seller', 'name phone avatarUrl soldCount boughtCount location bio preferences');
    if (listing.shopId) {
      await listing.populate('shopId', 'name logo ratingAverage reviewCount');
    }

    listingQueryCache.invalidateAll();
    if (req.body.aiPhotoKeys) forgetAiPhotos({ userId: req.user._id, keys: req.body.aiPhotoKeys }).catch(() => {});
    res.status(201).json({
      listing: listingPayload(listing),
      moderation: {
        status: moderation.status,
        reason: moderation.reason || '',
        matchedKeywords: moderation.matchedKeywords || [],
        requiresPreApproval: moderation.requiresPreApproval,
        priceReview: priceHeld,
        photoReview: photoHeld,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function updateListing(req, res, next) {
  try {
    const listing = await Listing.findById(req.params.id);
    if (!listing) {
      return res.status(404).json({ message: 'Listing not found' });
    }

    if (String(listing.seller) !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only edit your own listing' });
    }

    const previousStatus = listing.status;
    const previousPrice = Number(listing.price);
    const previousStock = Number(listing.stock) || 0;
    const wasSold = listing.status === 'sold';
    const wasRejected = listing.status === 'removed';
    const wasPending = listing.status === 'pending';
    const wasScheduled = listing.status === 'scheduled';
    const previousReason = listing.moderationReason || '';
    let schedule = { ok: true, date: listing.scheduledAt || null };
    if ((wasScheduled || wasPending) && (req.body.scheduledAt !== undefined || req.body.publishNow)) {
      schedule = req.body.publishNow ? { ok: true, date: null } : parseScheduledAt(req.body.scheduledAt);
      if (!schedule.ok) {
        return res.status(400).json({ message: schedule.message, code: 'BAD_SCHEDULE' });
      }
    }

    // For shop listings, ensure user still owns the shop
    if (listing.sellerType === 'shop' && listing.shopId) {
      const shop = await Shop.findById(listing.shopId);
      if (!shop || String(shop.owner) !== String(req.user._id)) {
        return res.status(403).json({ message: 'You can only edit listings for your own shop' });
      }
    }

    const fields = [
      'title',
      'description',
      'category',
      'condition',
      'photos',
      'location',
      'meetupOption',
      // Shop-specific fields
      'brand',
      'sku',
      'originalPrice',
      'isOnSale',
    ];

    const markingSoldOnly = Boolean(req.body.markSold || req.body.status === 'sold');
    if (!markingSoldOnly) {
      const pick = (key) => (req.body[key] !== undefined ? req.body[key] : listing[key]);
      const prohibited = await prohibitedListingBody({
        title: pick('title'),
        description: pick('description'),
        category: pick('category'),
        brand: pick('brand'),
        sku: pick('sku'),
        location: pick('location'),
        searchWords:
          req.body.searchWords !== undefined
            ? normalizeSearchWords(req.body.searchWords)
            : listing.searchWords,
        variantOptions: pick('variantOptions'),
        variants: pick('variants'),
      });
      if (prohibited) {
        return res.status(400).json(prohibited);
      }
    }

    for (const field of fields) {
      if (req.body[field] === undefined) continue;
      if (field === 'category') {
        const resolvedCategory = await resolveProductCategory({
          name: req.body.category,
          title: req.body.title || listing.title,
          description: req.body.description || listing.description,
          createIfMissing: true,
        });
        listing.category = resolvedCategory?.name || String(req.body.category).trim();
        continue;
      }
      listing[field] = req.body[field];
    }

    if (req.body.searchWords !== undefined) {
      listing.searchWords = normalizeSearchWords(req.body.searchWords);
    }

    // Sellers may only mark sold — not self-publish past moderation
    if (req.body.markSold || req.body.status === 'sold') {
      listing.status = 'sold';
    }

    if (listing.sellerType === 'shop') {
      const nextPrice =
        req.body.price !== undefined ? parsePrice(req.body.price) : listing.price;
      const variantTouched =
        req.body.hasVariants !== undefined ||
        req.body.variantOptions !== undefined ||
        req.body.variants !== undefined;

      if (variantTouched) {
        const variantResult = parseVariantsFromBody(req.body, nextPrice, listing.sellerType);
        if (!variantResult.ok) {
          return res.status(400).json({ message: variantResult.message });
        }
        listing.hasVariants = variantResult.hasVariants;
        listing.variantOptions = variantResult.variantOptions;
        listing.variants = variantResult.variants;
        listing.stock = variantResult.hasVariants
          ? variantResult.stock
          : Math.max(0, Number(req.body.stock ?? listing.stock) || 0);
      } else if (req.body.stock !== undefined && !listing.hasVariants) {
        listing.stock = Math.max(0, Number(req.body.stock) || 0);
      }
      const kind = parseListingKind(req.body.listingKind);
      if (kind) listing.listingKind = kind;
      if (req.body.lowStockLimit !== undefined) listing.lowStockLimit = Math.max(0, Math.floor(Number(req.body.lowStockLimit) || 0));
    }

    // Any edit by the seller counts as "still available / stock checked".
    listing.availabilityConfirmedAt = new Date();
    listing.stockConfirmedAt = new Date();
    listing.set('trust.soldWordAt', null);
    listing.set('trust.promptedAt', null);
    listing.set('trust.confirmBy', null);
    listing.set('trust.rankPenalty', 0);

    if (req.body.coordinates) {
      const c = req.body.coordinates;
      listing.coordinates = {
        lat: c.lat != null ? Number(c.lat) || null : listing.coordinates?.lat,
        lng: c.lng != null ? Number(c.lng) || null : listing.coordinates?.lng,
      };
    }

    if (req.body.price !== undefined) {
      const parsedPrice = parsePrice(req.body.price);
      if (Number.isNaN(parsedPrice)) {
        return res.status(400).json({ message: 'Invalid price' });
      }
      const priceError = await minPriceError(parsedPrice);
      if (priceError) {
        return res.status(400).json({ message: priceError });
      }
      listing.price = parsedPrice;
    }

    if (req.body.markSold) {
      listing.status = 'sold';
    }

    if (listing.status !== 'sold') {
      const moderation = await evaluateListingModeration(
        {
          title: listing.title,
          description: listing.description,
          brand: listing.brand,
          sku: listing.sku,
          location: listing.location,
          category: listing.category,
          searchWords: listing.searchWords,
          variantOptions: listing.variantOptions,
          variants: listing.variants,
        },
        { currentStatus: wasScheduled ? 'active' : listing.status }
      );
      if (!moderation.ok) {
        return res.status(moderation.httpStatus || 400).json(publicProhibitedBody(moderation));
      }
      const { reasons } = await collectReviewReasons({
        moderation,
        listingLike: listing,
        price: listing.price,
        excludeId: listing._id,
        priceEstimate: req.body.priceEstimate,
        imageFlag: req.body.imageFlag,
      });
      if (reasons.length) {
        moderation.status = 'pending';
        moderation.reason = `${reasons.join(' ')} ${HELD_NOTE}`;
      } else if (wasRejected) {
        moderation.status = 'pending';
        moderation.reason = `Edited after rejection. ${HELD_NOTE}`;
      } else if (wasPending) {
        // Only an admin can publish a held listing; editing it never self-publishes.
        moderation.status = 'pending';
        moderation.reason = previousReason || `Edited while in review. ${HELD_NOTE}`;
      }
      listing.status = moderation.status;
      listing.moderationReason = moderation.reason || '';
      listing.matchedKeywords = moderation.matchedKeywords || [];
      listing.heldAt = moderation.status === 'pending' ? listing.heldAt || new Date() : null;
    }

    if (wasScheduled || wasPending) {
      listing.scheduledAt = listing.status === 'sold' ? null : schedule.date;
      if (listing.status === 'active' && schedule.date) listing.status = 'scheduled';
    }

    if (previousStatus === 'hidden' && listing.autoHidden?.reason === MODE_PAUSE_REASON && listing.status === 'active') {
      // Editing never brings back a listing paused by a seller-mode switch; switching back does.
      listing.status = 'hidden';
    }
    if (!wasSold && listing.status === 'sold' && !listing.soldAt) {
      listing.soldAt = new Date();
    }
    if (listing.status !== previousStatus) {
      const sellerReason = { sold: 'marked_sold', scheduled: 'scheduled' }[listing.status]
        || (wasScheduled ? 'published' : 'edited');
      listing.statusChange = listing.status === 'pending'
        ? statusChange('pending', 'auto', 'review')
        : statusChange(listing.status, 'seller', sellerReason);
    }

    await listing.save();
    if (listing.sellerType === 'shop') notifyLowStock(listing, previousStock).catch(() => {});
    if (wasScheduled && listing.status === 'active') await onScheduledPublish(listing);
    if (listing.status === 'pending' && previousStatus !== 'pending') notifyListingHeld(listing, req.user);
    if (listing.status === 'active' && Number(listing.price) < previousPrice) {
      queuePriceDrop(listing._id, previousPrice);
    }
    if (!wasSold && listing.status === 'sold') {
      onListingMarkedSold(listing);
      await User.findByIdAndUpdate(listing.seller, { $inc: { soldCount: 1 } });
      recordSale({ sellerId: listing.seller, listing, amount: listing.price }).catch(() => {});
      if (listing.sellerType === 'shop' && listing.shopId) {
        recordShopSale(listing.shopId, listing.price).catch(() => {});
      }
    }
    await listing.populate('seller', 'name phone avatarUrl rating soldCount boughtCount location bio preferences');
    listingQueryCache.invalidateAll();
    if (req.body.aiPhotoKeys) forgetAiPhotos({ userId: req.user._id, keys: req.body.aiPhotoKeys }).catch(() => {});
    res.json({
      listing: listingPayload(listing),
      moderation: {
        status: listing.status,
        reason: listing.moderationReason || '',
        matchedKeywords: listing.matchedKeywords || [],
      },
    });
  } catch (error) {
    next(error);
  }
}

async function deleteListing(req, res, next) {
  try {
    const listing = await Listing.findById(req.params.id);
    if (!listing) {
      return res.status(404).json({ message: 'Listing not found' });
    }
    if (String(listing.seller) !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only delete your own listing' });
    }
    await listing.deleteOne();
    listingQueryCache.invalidateAll();
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function getCategoryCounts(req, res, next) {
  try {
    const filter = await withPlatformWindow(buildBaseFilter(req), req);
    const cacheKey = listingQueryCache.buildListingCacheKey('category-counts', {
      ...req.query,
    });
    const cached = listingQueryCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const rows = await Listing.aggregate([
      { $match: filter },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);

    const counts = {};
    let total = 0;
    for (const row of rows) {
      const key = row._id || 'Other';
      counts[key] = row.count;
      total += row.count;
    }

    const payload = { counts, total };
    listingQueryCache.set(cacheKey, payload);
    res.json(payload);
  } catch (error) {
    next(error);
  }
}

async function getAllListingsAdmin(req, res, next) {
  try {
    const { status, q } = req.query;
    const filter = {};

    if (status && status !== 'all') {
      if (status === 'reported') {
        const reportedIds = await Report.distinct('reportedListing', {
          reportedListing: { $ne: null },
        });
        filter._id = { $in: reportedIds };
      } else {
        filter.status = status;
      }
    }

    const search = String(q || '').trim();
    if (search) {
      const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { title: re },
        { description: re },
        { category: re },
        { location: re },
        { brand: re },
        { sku: re },
      ];
    }

    const { page, limit, skip } = parsePagination(req);

    const [total, listings] = await Promise.all([
      Listing.countDocuments(filter),
      Listing.find(filter)
        .populate('seller', 'name phone avatarUrl location bio preferences')
        .populate('shopId', 'name logo')
        .sort(req.query.sort === 'oldest' ? { heldAt: 1, createdAt: 1 } : { createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    // Add report counts
    const listingIds = listings.map(l => l._id);
    const reportCounts = await Report.aggregate([
      { $match: { reportedListing: { $in: listingIds } } },
      { $group: { _id: '$reportedListing', count: { $sum: 1 } } }
    ]);

    const reportCountMap = {};
    reportCounts.forEach(item => {
      reportCountMap[item._id.toString()] = item.count;
    });

    const listingsWithReports = listings.map(listing => ({
      ...listingPayload(listing),
      reportsCount: reportCountMap[listing._id.toString()] || 0
    }));

    res.json({
      listings: listingsWithReports,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    });
  } catch (error) {
    next(error);
  }
}

async function notifyReviewResult(listing) {
  const scheduled = listing.status === 'scheduled';
  const approved = listing.status === 'active' || scheduled;
  const note = await Notification.create({
    user: listing.seller,
    type: 'listing',
    title: approved ? 'Listing approved' : 'Listing rejected',
    body: approved
      ? scheduled
        ? `"${listing.title}" passed review and will go live at the time you scheduled.`
        : `"${listing.title}" passed review and is now live.`
      : `"${listing.title}" was not approved. Reason: ${listing.moderationReason || 'Did not meet KinBech rules.'}`,
    icon: approved ? 'checkmark-circle-outline' : 'close-circle-outline',
    route: 'MyListings',
    params: { listingTitle: listing.title, listingImage: listing.photos?.[0] || '' },
    relatedListing: listing._id,
  });
  sendUserPush({
    userId: note.user,
    title: note.title,
    body: note.body,
    data: {
      type: note.type,
      notificationId: String(note._id),
      route: note.route,
      listingTitle: listing.title,
      listingImage: listing.photos?.[0] || '',
      listingId: String(listing._id),
    },
    image: listing.photos?.[0] || '',
  }).catch(() => {});
}

async function updateListingStatusAdmin(req, res, next) {
  try {
    const { listingId } = req.params;
    const { status } = req.body;

    const listing = await Listing.findById(listingId);
    if (!listing) {
      return res.status(404).json({ message: 'Listing not found' });
    }

    let nextStatus = status || listing.status;
    if (nextStatus === 'rejected') nextStatus = 'removed';
    if (!['active', 'pending', 'sold', 'removed'].includes(nextStatus)) {
      return res.status(400).json({
        message: 'Status must be active, pending, sold, or removed',
      });
    }

    const wasPending = listing.status === 'pending';
    if (listing.status !== nextStatus) {
      const reasons = { active: wasPending ? 'approved' : 'restored', pending: 'held', sold: 'marked_sold', removed: 'rejected' };
      listing.statusChange = statusChange(nextStatus, 'admin', reasons[nextStatus]);
    }
    listing.status = nextStatus;
    const scheduledAtMs = listing.scheduledAt ? new Date(listing.scheduledAt).getTime() : 0;
    const shopSchedule = listing.sellerType === 'shop' && scheduledAtMs > 0;
    // Store listings keep the seller's time through review. A late approval must not publish early,
    // and if that time already passed the listing goes live as soon as it is approved.
    const approvedForLater = wasPending && nextStatus === 'active' && (
      shopSchedule
        ? scheduledAtMs > Date.now()
        : Boolean(listing.scheduledAt) && new Date(listing.scheduledAt) > new Date()
    );
    const shopScheduleDue = wasPending && nextStatus === 'active' && shopSchedule && scheduledAtMs <= Date.now();
    if (approvedForLater) {
      listing.status = 'scheduled';
      listing.statusChange = statusChange('scheduled', 'seller', 'scheduled');
    }
    if (nextStatus === 'active') {
      listing.moderationReason = '';
      listing.matchedKeywords = [];
      listing.heldAt = null;
    } else if (nextStatus === 'pending' || nextStatus === 'removed') {
      if (!listing.heldAt) listing.heldAt = new Date();
      const reason = String(req.body.reason || '').trim();
      const heldReason = String(listing.moderationReason || '').replace(/\s*Held for manual review\.?\s*$/i, '').trim();
      if (reason) listing.moderationReason = reason;
      else if (nextStatus === 'removed') {
        listing.moderationReason =
          heldReason || (status === 'rejected' ? 'Rejected by admin' : 'Removed by admin');
      }
    }

    await listing.save();
    listingQueryCache.invalidateAll();

    if (nextStatus === 'active') {
      // An admin has seen these photos; later edits should not hold the listing for them again.
      const filenames = (listing.photos || []).map((url) => String(url || '').split('?')[0].split('/').pop()).filter(Boolean);
      if (filenames.length) await FlaggedMedia.deleteMany({ filename: { $in: filenames } }).catch(() => {});
    }

    if (wasPending && (nextStatus === 'active' || nextStatus === 'removed')) {
      notifyReviewResult(listing).catch(() => {});
    }
    // A held listing goes live for buyers only now, so this is its "new listing" moment.
    if (wasPending && nextStatus === 'active' && !approvedForLater) {
      if (listing.scheduledAt) {
        listing.scheduledAt = null;
        await Listing.updateOne({ _id: listing._id }, { $set: { scheduledAt: null } });
      }
      if (shopScheduleDue) {
        await onScheduledPublish(listing);
      } else {
        queueListingAlerts(listing);
        completeReferralSoon(listing.seller, 'listing');
      }
    }

    res.json({ 
      message: 'Listing status updated successfully',
      listing: listingPayload(listing)
    });
  } catch (error) {
    next(error);
  }
}

async function featureListing(req, res, next) {
  try {
    const listing = await Listing.findById(req.params.id);
    if (!listing) {
      return res.status(404).json({ message: 'Listing not found' });
    }
    if (req.user.trustTier === 'restricted') {
      return res.status(403).json({ message: 'Featuring is not available for this account right now.', code: 'TRUST_RESTRICTED' });
    }

    const result = await featureListingWithCredit(req.user, listing);
    if (!result.ok) {
      return res.status(result.httpStatus || 400).json({
        message: result.message,
        code: result.code,
        featuredUntil: result.featuredUntil || null,
      });
    }

    listingQueryCache.invalidateAll();
    await listing.populate('seller', SELLER_POPULATE);
    if (listing.shopId) {
      await listing.populate('shopId', SHOP_POPULATE);
    }

    res.json({
      message: result.message,
      featuredUntil: result.featuredUntil,
      featuredCredits: result.featuredCredits,
      listing: listingPayload(listing),
    });
  } catch (error) {
    next(error);
  }
}

async function getRelatedListings(req, res, next) {
  try {
    const exclude = String(req.query.exclude || '');
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 8));
    let source = mongoose.isValidObjectId(exclude)
      ? await Listing.findById(exclude).select('title description category relatedAi').lean()
      : null;
    if (!source) {
      source = { title: String(req.query.title || ''), description: '', category: String(req.query.category || '') };
    }
    if (!String(source.title || '').trim()) {
      return res.json({ listings: [] });
    }

    const { listings } = await findRelatedListings(source, {
      keyword: req.query.q,
      limit,
      excludeId: mongoose.isValidObjectId(exclude) ? exclude : '',
    });
    await Listing.populate(listings, [
      { path: 'seller', select: SELLER_POPULATE },
      { path: 'shopId', select: SHOP_POPULATE },
    ]);
    return res.json({ listings: listings.map((doc) => listingPayload(doc)) });
  } catch (error) {
    return next(error);
  }
}

const SIMILAR_CANDIDATES = 16;
const SIMILAR_CACHE_MS = 30 * 60 * 1000;
const similarCache = new Map();

/** A small copy of a listing's cover photo for the AI, or null when it cannot be read. */
async function coverForAi(url) {
  const buffer = await readUploadBuffer(url).catch(() => null);
  if (!buffer) return null;
  const sharp = require('sharp');
  const small = await sharp(buffer)
    .rotate()
    .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 70 })
    .toBuffer()
    .catch(() => null);
  return small ? small.toString('base64') : null;
}

function priceSummary(prices) {
  const sorted = prices.filter((p) => p > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  return {
    count: sorted.length,
    low: sorted[0],
    high: sorted[sorted.length - 1],
    median,
    average: Math.round(sorted.reduce((sum, p) => sum + p, 0) / sorted.length),
  };
}

/**
 * POST /listings/similar { photoKey | photoUrl | image, mimeType, title, category, description, excludeId }
 * `photoKey` is the cover the AI already read in the post form (POST /ai/listing-suggest).
 * Before posting: listings of the same product as the seller's cover photo, each with an AI
 * match score, plus the price range other sellers sell at. The seller's own come back as `own`.
 */
async function getSimilarProducts(req, res, next) {
  try {
    let data = String(req.body?.image || '');
    let mimeType = String(req.body?.mimeType || 'image/jpeg').toLowerCase();
    const dataUrl = data.match(/^data:([^;]+);base64,(.+)$/i);
    if (dataUrl) {
      mimeType = dataUrl[1].toLowerCase();
      data = dataUrl[2];
    }
    data = data.replace(/\s/g, '');
    const photoKey = String(req.body?.photoKey || '');
    if (!data && photoKey) {
      const analysed = await readAiPhoto({ userId: req.user._id, key: photoKey });
      if (!analysed) return res.status(410).json({ code: 'PHOTO_EXPIRED', message: 'Photo expired, send it again' });
      ({ data, mimeType } = analysed);
    }
    if (!data && req.body?.photoUrl) {
      const stored = await readUploadBuffer(String(req.body.photoUrl)).catch(() => null);
      if (stored) {
        data = stored.toString('base64');
        mimeType = /\.png$/i.test(String(req.body.photoUrl)) ? 'image/png' : /\.webp$/i.test(String(req.body.photoUrl)) ? 'image/webp' : 'image/jpeg';
      }
    }
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const category = String(req.body?.category || '').trim().slice(0, 60);
    const description = String(req.body?.description || '').trim().slice(0, 600);
    const excludeId = mongoose.isValidObjectId(req.body?.excludeId) ? String(req.body.excludeId) : '';
    if (!data) return res.status(400).json({ message: 'Add a cover photo first' });
    if (!title && !category) return res.status(400).json({ message: 'Add a title first' });

    const photoHash = require('crypto').createHash('md5').update(data).digest('hex');
    const cacheKey = `${req.user._id}|${photoHash}|${title}|${category}|${excludeId}`;
    const hit = similarCache.get(cacheKey);
    if (hit && Date.now() - hit.at < SIMILAR_CACHE_MS) return res.json(hit.body);

    const { listings: related } = await findRelatedListings({ title, description, category }, { limit: 40, excludeId });
    const pool = related.filter((doc) => doc.photos?.length).slice(0, SIMILAR_CANDIDATES);
    // The text match can miss (slow AI, vague title); the photo comparison below still drops
    // anything that is not the same product, so same-category listings only widen the net.
    if (pool.length < SIMILAR_CANDIDATES && category) {
      const more = await Listing.find({
        status: 'active',
        category,
        _id: { $nin: [...pool.map((doc) => doc._id), ...(excludeId ? [excludeId] : [])] },
        'photos.0': { $exists: true },
      })
        .sort({ createdAt: -1 })
        .limit(SIMILAR_CANDIDATES - pool.length)
        .lean();
      pool.push(...more);
    }
    const withPhotos = (
      await Promise.all(pool.map(async (doc) => {
        const cover = await coverForAi(doc.photos[0]);
        return cover ? { doc, data: cover } : null;
      }))
    ).filter(Boolean);

    let body = { source: null, listings: [], market: null, compared: withPhotos.length };
    if (withPhotos.length) {
      let result;
      try {
        result = await compareProductPhotos({
          source: { data, mimeType, title, category },
          candidates: withPhotos.map((row) => ({ data: row.data, title: row.doc.title })),
          userId: String(req.user._id),
        });
      } catch (error) {
        console.warn('[similar] AI compare failed:', error.message);
        return res.status(error.status || 503).json({
          message: error.status === 429 ? error.message : 'AI could not compare photos right now. Please try again in a minute.',
        });
      }
      const matched = withPhotos
        .map((row, index) => ({
          ...row,
          match: result.matches.get(index + 1),
          own: String(row.doc.seller) === String(req.user._id),
        }))
        .filter((row) => row.match && row.match.product !== false && row.match.score >= SIMILAR_MIN_SCORE)
        .sort((a, b) => b.match.score - a.match.score);
      const docs = matched.map((row) => row.doc);
      await Listing.populate(docs, [
        { path: 'seller', select: SELLER_POPULATE },
        { path: 'shopId', select: SHOP_POPULATE },
      ]);
      body = {
        source: result.source,
        listings: matched.map((row) => ({ ...listingPayload(row.doc), match: row.match, own: row.own })),
        // The seller's own listings are shown but are not the market.
        market: priceSummary(matched.filter((row) => !row.own).map((row) => Number(row.doc.price) || 0)),
        compared: withPhotos.length,
      };
    }
    similarCache.set(cacheKey, { at: Date.now(), body });
    if (similarCache.size > 200) similarCache.delete(similarCache.keys().next().value);
    return res.json(body);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    return next(error);
  }
}

/**
 * POST /listings/duplicate-check { title, category, price, photoKey | photoUrl }
 * Before the publish confirm: the seller's own recent listing this post would repeat, if any.
 */
async function checkOwnDuplicate(req, res, next) {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const category = String(req.body?.category || '').trim().slice(0, 60);
    const price = parsePrice(req.body?.price);
    if (!title || Number.isNaN(price)) return res.json({ duplicate: null });
    let photo = null;
    if (req.body?.photoKey) photo = await readAiPhoto({ userId: req.user._id, key: String(req.body.photoKey) });
    if (!photo && req.body?.photoUrl) {
      const stored = await readUploadBuffer(String(req.body.photoUrl)).catch(() => null);
      if (stored) photo = { data: stored.toString('base64'), mimeType: 'image/jpeg' };
    }
    const repeat = await findOwnDuplicate({ userId: req.user._id, title, category, price, photo });
    if (!repeat) return res.json({ duplicate: null });
    await Listing.populate(repeat.doc, [{ path: 'seller', select: SELLER_POPULATE }, { path: 'shopId', select: SHOP_POPULATE }]);
    return res.json({ duplicate: { ...listingPayload(repeat.doc), matchScore: repeat.score } });
  } catch (error) {
    return next(error);
  }
}

const IMAGE_TIER_FETCH = 250;

/**
 * Listings for an image search, in three tiers: the same product (title words), everything else
 * in the matched category, then similar product types. Each listing appears once, in its best tier.
 */
async function imageMatchListings({ terms = [], similar = [], category = null, lat = null, lng = null, limit = 60 }) {
  const userLat = lat != null && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null;
  const userLng = lng != null && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null;
  const textQuery = (words) => (words.length ? { q: words[0], alt: words.slice(1).join(',') } : null);
  const fetchTier = async (query) => {
    if (!query) return [];
    const req = { query: { ...query, status: 'active' } };
    const filter = await withPlatformWindow(buildBaseFilter(req), req);
    return Listing.find(filter)
      .populate('seller', SELLER_POPULATE)
      .populate('shopId', SHOP_POPULATE)
      .sort({ createdAt: -1 })
      .limit(IMAGE_TIER_FETCH)
      .lean();
  };
  const [exactDocs, categoryDocs, similarDocs] = await Promise.all([
    fetchTier(textQuery(terms)),
    fetchTier(category ? { category } : null),
    fetchTier(textQuery(similar)),
  ]);

  const phrases = terms.map((phrase) => [phrase, searchTokens(phrase)]);
  const rank = (docs, scored) => docs.map((doc) => {
    const point = listingPoint(doc);
    const distance = point && userLat != null && userLng != null ? haversineDistanceKm(userLat, userLng, point.lat, point.lng) : null;
    const relevance = scored ? Math.max(0, ...phrases.map(([phrase, words]) => scoreListing(doc, phrase, words))) : 0;
    return { doc, distance, relevance, trust: listingTrustBoost(doc) };
  }).sort((a, b) => {
    if (scored && b.relevance !== a.relevance) return b.relevance - a.relevance;
    const da = a.distance == null ? Infinity : a.distance;
    const db = b.distance == null ? Infinity : b.distance;
    if (Math.abs(da - db) > 5) return da - db;
    return b.trust - a.trust;
  });

  const seen = new Set();
  const tiers = [
    ['exact', rank(exactDocs, true)],
    ['category', rank(categoryDocs, false)],
    ['similar', rank(similarDocs, false)],
  ];
  const counts = { exact: 0, category: 0, similar: 0 };
  const rows = [];
  for (const [tier, ranked] of tiers) {
    for (const row of ranked) {
      const key = String(row.doc._id);
      if (seen.has(key)) continue;
      seen.add(key);
      counts[tier] += 1;
      rows.push({ ...row, tier });
    }
  }
  const payload = presentListings(
    { listings: rows.slice(0, limit).map(({ doc, distance, tier }) => ({ ...listingPayload(doc, distance), imageMatch: tier })) },
    userLat,
    userLng
  );
  return { listings: payload.listings, counts, total: rows.length };
}

async function requireShopOwner(req, res) {
  const shop = await Shop.findOne({ owner: req.user._id, status: 'active' }).select('_id location').lean();
  if (!shop) {
    res.status(403).json({ message: 'Store sellers only' });
    return null;
  }
  return shop;
}

/** Parse a store seller CSV or Excel file into draft rows. Photos are added later on the phone. */
async function bulkImportListings(req, res, next) {
  try {
    const shop = await requireShopOwner(req, res);
    if (!shop) return;
    const parsed = parseBulkFile({
      csv: req.body?.csv,
      fileBase64: req.body?.fileBase64,
      filename: req.body?.filename,
    });
    res.json({
      items: parsed.items,
      skipped: parsed.skipped,
      truncated: Boolean(parsed.truncated),
      count: parsed.items.length,
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
}

/** Price range of similar items, grouped by city. */
async function getLocationPriceRange(req, res, next) {
  try {
    const shop = await requireShopOwner(req, res);
    if (!shop) return;
    const title = String(req.query.title || '').trim();
    if (title.length < 3) return res.json({ count: 0, cities: [], overall: null, elsewhere: null });
    const range = await locationPriceRange({
      title,
      category: String(req.query.category || '').trim(),
      city: String(req.query.city || shop.location || '').trim(),
      excludeId: req.query.excludeId,
    });
    res.json(range);
  } catch (error) {
    next(error);
  }
}

/** Short public link for a store listing. Buyers open it on the website. */
async function getListingShareLink(req, res, next) {
  try {
    const listing = await Listing.findById(req.params.id).select('seller sellerType status shareCode title');
    if (!listing) return res.status(404).json({ message: 'Listing not found' });
    if (listing.sellerType !== 'shop') {
      return res.status(400).json({ message: 'Share links are for store listings' });
    }
    if (!['active', 'pending', 'sold'].includes(listing.status)) {
      return res.status(404).json({ message: 'Listing not found' });
    }
    const code = await ensureShareCode(listing);
    res.json({ ...shareUrls({ ...listing.toObject(), shareCode: code }), title: listing.title });
  } catch (error) {
    next(error);
  }
}

async function resolveShareCode(req, res, next) {
  try {
    const code = String(req.params.code || '').trim().toLowerCase();
    if (!/^[a-z0-9]{4,12}$/.test(code)) return res.status(404).json({ message: 'Link not found' });
    const listing = await Listing.findOne({ shareCode: code, sellerType: 'shop' })
      .select('_id status title')
      .lean();
    if (!listing || !['active', 'pending', 'sold'].includes(listing.status)) {
      return res.status(404).json({ message: 'Link not found' });
    }
    res.json({ id: String(listing._id), title: listing.title });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  bulkImportListings,
  getLocationPriceRange,
  getListingShareLink,
  resolveShareCode,
  imageMatchListings,
  checkOwnDuplicate,
  getSimilarProducts,
  getListings,
  searchListings,
  searchSummary,
  getSearchSuggestions,
  getRelatedListings,
  getCategoryCounts,
  getMyCategoryUsage,
  getMyInterests,
  getMyListings,
  getMyPurchases,
  getListing,
  incrementView,
  createListing,
  updateListing,
  deleteListing,
  featureListing,
  getAllListingsAdmin,
  updateListingStatusAdmin,
  confirmListingAvailable,
  updateListingStock,
  confirmAllStock,
};
