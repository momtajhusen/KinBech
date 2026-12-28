const mongoose = require('mongoose');
const Shop = require('../models/Shop');
const User = require('../models/User');
const Listing = require('../models/Listing');
const { haversineDistanceKm } = require('../utils/listing');
const { coordsForPlaceName } = require('../utils/nepalLocations');
const { mapShopCategory } = require('../utils/shopCategory');
const { scoreSeller, searchPhrases, sellerMatches, searchTokens, normalize, escapeRegex } = require('../utils/searchMatch');
const { geoReady, hasPoint, withinRadius } = require('../utils/listingGeo');
const { phoneVisible, sellerSignals } = require('../utils/token');
const { currentAudience, sameAudienceUser } = require('../utils/audience');
const { publicSocialLinks } = require('../utils/shopSocial');

function readCoords(entity) {
  const c = entity?.coordinates || {};
  const lat = Number(c.lat != null ? c.lat : c.latitude);
  const lng = Number(c.lng != null ? c.lng : c.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return { lat: null, lng: null };
}

function galleryFromListings(listings = []) {
  const photos = [];
  for (const listing of listings) {
    for (const photo of listing.photos || []) {
      if (photo && !photos.includes(photo)) photos.push(photo);
      if (photos.length >= 4) return photos;
    }
  }
  return photos;
}

function hasUserPoint(lat, lng) {
  return lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
}

function sellerPoint(entity, locationText) {
  const coords = readCoords(entity);
  if (Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) return coords;
  return coordsForPlaceName(locationText);
}

function toShopSeller(shop, listings = [], userLat, userLng, showPhone = false) {
  const coords = sellerPoint(shop, shop.location || shop.address || '');
  const distance = coords && hasUserPoint(userLat, userLng)
    ? haversineDistanceKm(userLat, userLng, coords.lat, coords.lng)
    : null;
  return {
    _id: shop._id,
    id: shop._id,
    name: shop.name,
    avatarUrl: shop.logo || '',
    coverImage: shop.coverImage || '',
    tagline: shop.tagline || '',
    rating: Number(shop.ratingAverage) || 0,
    reviewsCount: Number(shop.reviewCount) || 0,
    listingCount: listings.length,
    distance: distance == null ? null : Math.round(distance * 10) / 10,
    location: shop.location || shop.address || '',
    verified: Boolean(shop.isVerified),
    verificationKind: shop.isVerified ? 'business' : null,
    verificationLabel: shop.isVerified ? 'Business Verified' : null,
    productGallery: galleryFromListings(listings),
    sellerType: 'shop',
    category: shop.category || 'Other',
    shopId: shop._id,
    userId: shop.owner,
    description: shop.description || '',
    phone: showPhone ? shop.phone || '' : '',
    openingHours: shop.openingHours || '',
    socialLinks: publicSocialLinks(shop.socialLinks),
    coordinates: coords,
  };
}

function toIndividualSeller(user, listings = [], userLat, userLng) {
  const location = user.preferences?.showLocation === false ? '' : user.location || '';
  const coords = sellerPoint(user, user.location || '');
  const distance = coords && hasUserPoint(userLat, userLng)
    ? haversineDistanceKm(userLat, userLng, coords.lat, coords.lng)
    : null;
  const primaryCategory = listings.find((l) => l.category)?.category || 'General';
  return {
    _id: user._id,
    id: user._id,
    name: user.name || 'Seller',
    avatarUrl: user.avatarUrl || '',
    coverImage: user.avatarUrl || '',
    rating: 0,
    reviewsCount: 0,
    listingCount: listings.length,
    distance: distance == null ? null : Math.round(distance * 10) / 10,
    location,
    verified: Boolean(user.phone),
    verificationKind: user.phone ? 'phone' : null,
    verificationLabel: user.phone ? 'Phone Verified' : null,
    productGallery: galleryFromListings(listings),
    sellerType: 'individual',
    category: primaryCategory,
    shopId: null,
    userId: user._id,
    description: user.bio || '',
    phone: user.preferences?.showPhone ? user.phone || '' : '',
    coordinates: coords,
  };
}

function parseLocation(req) {
  const lat = req.query.lat != null && req.query.lat !== '' ? Number(req.query.lat) : null;
  const lng = req.query.lng != null && req.query.lng !== '' ? Number(req.query.lng) : null;
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}

function matchesQuery(seller, phrases) {
  if (!phrases.length) return true;
  return phrases.some((phrase) => sellerMatches(seller, phrase));
}

const SUMMARY_TTL_MS = 60 * 1000;
const summaryCache = new Map();
const RAIL_SIZE = 12;
const SELLER_PAGE_DEFAULT = 48;
const SELLER_PAGE_MAX = 100;
const SHOP_FIELDS = 'name logo coverImage tagline ratingAverage reviewCount location address isVerified category owner description phone openingHours socialLinks coordinates';
const USER_FIELDS = 'name avatarUrl location coordinates phone bio';
// Only what ranking and filtering need; full cards are loaded for the returned page.
const SHOP_RANK_FIELDS = 'ratingAverage location address isVerified category coordinates';
const USER_RANK_FIELDS = 'location coordinates phone';
const IS_SHOP_LISTING = { $and: [{ $eq: ['$sellerType', 'shop'] }, { $ne: [{ $ifNull: ['$shopId', null] }, null] }] };
const OWNER_KEY = { shop: IS_SHOP_LISTING, id: { $cond: [IS_SHOP_LISTING, '$shopId', '$seller'] } };

/** Active listing count and latest category per seller, computed in the database. */
function sellerSummary(category) {
  const key = `${currentAudience()}|${category}`;
  const hit = summaryCache.get(key);
  if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) return hit.value;
  const match = { status: 'active' };
  if (category) match.category = category;
  const value = Listing.aggregate([
    { $match: match },
    { $project: { seller: 1, sellerType: 1, shopId: 1, category: 1, createdAt: 1 } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: OWNER_KEY, count: { $sum: 1 }, category: { $first: '$category' } } },
  ]).allowDiskUse(true).then((rows) => {
    const shops = new Map();
    const users = new Map();
    for (const row of rows) {
      if (!row._id.id) continue;
      (row._id.shop ? shops : users).set(String(row._id.id), { id: row._id.id, count: row.count, category: row.category });
    }
    return { shops, users };
  });
  summaryCache.set(key, { at: Date.now(), value });
  value.catch(() => summaryCache.delete(key));
  if (summaryCache.size > 100) summaryCache.delete(summaryCache.keys().next().value);
  return value;
}

function topIds(map, n) {
  const rows = [...map.values()].sort((x, y) => y.count - x.count);
  const floor = rows[n - 1]?.count ?? 0;
  // Keep sellers tied with the cut-off so a rating tie-break still sees them.
  return rows.filter((row, i) => i < n || (row.count === floor && i < n * 4)).map((row) => row.id);
}

function box(lat, lng, km, latKey, lngKey) {
  const dLat = km / 111;
  const dLng = km / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return { [latKey]: { $gte: lat - dLat, $lte: lat + dLat }, [lngKey]: { $gte: lng - dLng, $lte: lng + dLng } };
}

/** Database filter matching `sellerMatches`; `extra(token)` adds clauses for values that are not stored fields. */
function sellerTextFilter(phrases, fields, extra = () => []) {
  const parts = phrases.map((phrase) => {
    const tokens = searchTokens(phrase);
    const words = tokens.length ? tokens : [normalize(phrase)].filter(Boolean);
    return {
      $and: words.map((word) => {
        const pattern = { $regex: escapeRegex(word), $options: 'i' };
        return { $or: [...fields.map((field) => ({ [field]: pattern })), ...extra(word)] };
      }),
    };
  }).filter((part) => part.$and.length);
  return parts.length ? { $or: parts } : null;
}

async function nearbyOwnerIds(category, lat, lng, km) {
  const base = { status: 'active', ...(category ? { category } : {}) };
  const rows = await Listing.aggregate([
    { $match: withinRadius(base, lat, lng, km) },
    { $group: { _id: OWNER_KEY } },
  ]);
  return {
    shops: rows.filter((row) => row._id.shop && row._id.id).map((row) => row._id.id),
    users: rows.filter((row) => !row._id.shop && row._id.id).map((row) => row._id.id),
  };
}

async function galleriesFor(cards, category) {
  const shopIds = cards.filter((c) => c.sellerType === 'shop' && c.listingCount).map((c) => c._id);
  const userIds = cards.filter((c) => c.sellerType !== 'shop' && c.listingCount).map((c) => c._id);
  if (!shopIds.length && !userIds.length) return new Map();
  const match = {
    status: 'active',
    ...(category ? { category } : {}),
    $or: [
      { sellerType: 'shop', shopId: { $in: shopIds } },
      { seller: { $in: userIds }, $or: [{ sellerType: { $ne: 'shop' } }, { shopId: null }] },
    ],
  };
  const rows = await Listing.aggregate([
    { $match: match },
    { $project: { seller: 1, sellerType: 1, shopId: 1, createdAt: 1, photos: { $slice: [{ $ifNull: ['$photos', []] }, 4] } } },
    { $unwind: { path: '$photos', includeArrayIndex: 'slot' } },
    { $match: { photos: { $nin: ['', null] } } },
    { $group: { _id: { owner: OWNER_KEY, photo: '$photos' }, at: { $max: '$createdAt' }, slot: { $min: '$slot' } } },
    { $sort: { at: -1, slot: 1 } },
    { $group: { _id: '$_id.owner', photos: { $firstN: { input: '$_id.photo', n: 4 } } } },
  ]);
  return new Map(rows.map((row) => [`${row._id.shop ? 's' : 'u'}${row._id.id}`, row.photos]));
}

function distanceOf(seller) {
  return seller.distance == null ? 9999 : seller.distance;
}

const byId = (a, b) => (Number(b.sellerType === 'shop') - Number(a.sellerType === 'shop')) || String(a._id).localeCompare(String(b._id));
const byDistance = (a, b) => (distanceOf(a) - distanceOf(b)) || byId(a, b);

async function collectSellers(req, { mode = '', rail = 0, km = 0 } = {}) {
  const { lat: userLat, lng: userLng } = parseLocation(req);
  const q = String(req.query.q || req.query.query || '').trim();
  const phrases = q ? searchPhrases(q, req.query.alt) : [];
  const type = String(req.query.type || 'all').toLowerCase();
  const rawCategory = String(req.query.category || '').trim();
  const category =
    rawCategory && rawCategory !== 'All' && rawCategory !== 'More' ? rawCategory : '';
  const verifiedOnly = req.query.verified === 'true' || req.query.verified === '1';
  const topRated = req.query.topRated === 'true' || req.query.topRated === '1';

  const summary = await sellerSummary(category);
  const sellers = [];
  const includeShops = type === 'all' || type === 'stores' || type === 'shop' || type === 'shops';
  const includeIndividuals =
    (type === 'all' || type === 'sellers' || type === 'individual' || type === 'seller') && !verifiedOnly && !topRated;
  const pool = rail * 3;
  const near = km ? await nearbyOwnerIds(category, userLat, userLng, km) : null;

  if (includeShops) {
    const and = [{ status: 'active' }];
    if (category) and.push({ $or: [{ category: mapShopCategory(category) }, { _id: { $in: [...summary.shops.values()].map((r) => r.id) } }] });
    if (verifiedOnly) and.push({ isVerified: true });
    if (topRated) and.push({ ratingAverage: { $gte: 4 } });
    const text = phrases.length && sellerTextFilter(
      phrases,
      ['name', 'tagline', 'category', 'description', 'location', 'address'],
      (word) => ('other'.includes(word) ? [{ category: { $in: ['', null] } }] : []),
    );
    if (text) and.push(text);
    const fields = phrases.length ? `${SHOP_RANK_FIELDS} name tagline description` : SHOP_RANK_FIELDS;
    let shops;
    if (near) {
      and.push({ $or: [box(userLat, userLng, km, 'coordinates.lat', 'coordinates.lng'), { _id: { $in: near.shops } }] });
      shops = await Shop.find({ $and: and }).select(fields).lean();
    } else if (mode === 'popular' && rail) {
      shops = await Shop.find({ $and: [...and, { _id: { $in: topIds(summary.shops, pool) } }] }).select(fields).lean();
      if (shops.length < rail) {
        const extra = await Shop.find({ $and: [...and, { _id: { $nin: shops.map((r) => r._id) } }] })
          .sort({ ratingAverage: -1, _id: 1 }).limit(pool).select(fields).lean();
        shops = shops.concat(extra);
      }
    } else if (mode === 'featured' && rail) {
      const [ranked, busy] = await Promise.all([
        Shop.find({ $and: and }).sort({ isVerified: -1, ratingAverage: -1, _id: 1 }).limit(pool).select(fields).lean(),
        Shop.find({ $and: [...and, { _id: { $in: topIds(summary.shops, pool) } }] }).select(fields).lean(),
      ]);
      shops = [...new Map([...ranked, ...busy].map((shop) => [String(shop._id), shop])).values()];
    } else {
      shops = await Shop.find({ $and: and }).select(fields).lean();
    }
    for (const shop of shops) {
      const stats = summary.shops.get(String(shop._id));
      if (category && !stats && shop.category !== mapShopCategory(category)) continue;
      const card = { ...toShopSeller(shop, [], userLat, userLng, false), listingCount: stats?.count || 0 };
      if (!matchesQuery(card, phrases)) continue;
      sellers.push(card);
    }
  }

  if (includeIndividuals) {
    let userIds = [...summary.users.values()].map((r) => r.id);
    if (mode === 'popular' && rail) userIds = topIds(summary.users, pool);
    if (userIds.length) {
      const and = [{ _id: { $in: userIds }, status: { $ne: 'suspended' } }];
      if (phrases.length) {
        const text = sellerTextFilter(phrases, ['name', 'bio', 'location'], (word) => {
          const ids = [...summary.users.values()]
            .filter((r) => normalize(r.category || 'General').includes(word))
            .map((r) => r.id);
          const clauses = ids.length ? [{ _id: { $in: ids } }] : [];
          if ('seller'.includes(word)) clauses.push({ name: { $in: ['', null] } });
          return clauses;
        });
        if (text) and.push(text);
      }
      if (near) and.push({ $or: [box(userLat, userLng, km, 'coordinates.latitude', 'coordinates.longitude'), { _id: { $in: near.users } }] });
      const fields = phrases.length ? `${USER_RANK_FIELDS} name bio` : USER_RANK_FIELDS;
      let users;
      if (mode === 'featured' && rail) {
        // Individuals rank by phone verification, then listing count.
        const busiest = topIds(summary.users, pool * 4);
        users = await User.find({ $and: [...and, { _id: { $in: busiest } }] }).select(fields).lean();
        if (users.filter((u) => u.phone).length < rail && userIds.length > busiest.length) {
          const more = await User.find({ $and: [...and, { _id: { $nin: busiest } }, { phone: { $nin: ['', null] } }] })
            .limit(pool).select(fields).lean();
          users = users.concat(more);
        }
      } else {
        users = await User.find({ $and: and }).select(fields).lean();
      }
      for (const user of users) {
        const stats = summary.users.get(String(user._id));
        const card = { ...toIndividualSeller(user, stats ? [stats] : [], userLat, userLng), listingCount: stats?.count || 0 };
        if (!matchesQuery(card, phrases)) continue;
        sellers.push(card);
      }
    }
  }

  if (q) {
    const scores = new Map(sellers.map((seller) => [seller, Math.max(0, ...phrases.map((phrase) => scoreSeller(seller, phrase)))]));
    sellers.sort((a, b) => (scores.get(b) - scores.get(a)) || byDistance(a, b));
  } else if (userLat != null && userLng != null) {
    // With a buyer location, closest sellers come first unless a search query ranked them.
    sellers.sort(byDistance);
  } else {
    sellers.sort(byId);
  }

  return { sellers, category, userLat, userLng };
}

/** Loads full cards, gallery photos and phone visibility only for the sellers being returned. */
async function presentSellers(cards, { category, userLat, userLng }) {
  if (!cards.length) return [];
  const shopIds = cards.filter((c) => c.sellerType === 'shop').map((c) => c._id);
  const userIds = cards.filter((c) => c.sellerType !== 'shop').map((c) => c._id);
  const [shops, users, galleries] = await Promise.all([
    shopIds.length ? Shop.find({ _id: { $in: shopIds } }).select(SHOP_FIELDS).lean() : [],
    userIds.length ? User.find({ _id: { $in: userIds } }).select(USER_FIELDS).lean() : [],
    galleriesFor(cards, category),
  ]);
  const ownerIds = shops.map((shop) => shop.owner).filter(Boolean);
  const owners = ownerIds.length ? await User.find({ _id: { $in: ownerIds } }).select('preferences').lean() : [];
  const phoneOwners = new Set(owners.filter(phoneVisible).map((owner) => String(owner._id)));
  const shopById = new Map(shops.map((shop) => [String(shop._id), shop]));
  const userById = new Map(users.map((user) => [String(user._id), user]));
  return cards.map((card) => {
    const id = String(card._id);
    if (card.sellerType === 'shop') {
      const shop = shopById.get(id);
      if (!shop) return null;
      return {
        ...toShopSeller(shop, [], userLat, userLng, phoneOwners.has(String(shop.owner))),
        listingCount: card.listingCount,
        productGallery: galleries.get(`s${id}`) || [],
      };
    }
    const user = userById.get(id);
    if (!user) return null;
    return {
      ...toIndividualSeller(user, [{ category: card.category }], userLat, userLng),
      listingCount: card.listingCount,
      productGallery: galleries.get(`u${id}`) || [],
    };
  }).filter(Boolean);
}

function sortFeatured(sellers) {
  return [...sellers].sort((a, b) => {
    if (Boolean(b.verified) !== Boolean(a.verified)) return Number(b.verified) - Number(a.verified);
    if (b.rating !== a.rating) return b.rating - a.rating;
    return b.listingCount - a.listingCount;
  });
}

function sortPopular(sellers) {
  return [...sellers].sort((a, b) => {
    if (b.listingCount !== a.listingCount) return b.listingCount - a.listingCount;
    return b.rating - a.rating;
  });
}

function sortNearby(sellers) {
  return [...sellers].sort(byDistance);
}

// `order` is separate from `sort`, which search screens send for listings.
const SELLER_ORDERS = {
  stocked: (a, b) => (Number(b.listingCount > 0) - Number(a.listingCount > 0))
    || (distanceOf(a) - distanceOf(b)) || (b.listingCount - a.listingCount) || byId(a, b),
  rating: (a, b) => (b.rating - a.rating) || byDistance(a, b),
};

async function getSellers(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(SELLER_PAGE_MAX, Math.max(1, parseInt(req.query.limit, 10) || SELLER_PAGE_DEFAULT));
    const radiusKm = Number(req.query.radius) > 0 ? Number(req.query.radius) : 0;
    const { lat, lng } = parseLocation(req);
    const found = await collectSellers(req, { km: radiusKm && geoReady() && hasPoint(lat, lng) ? radiusKm : 0 });
    let { sellers } = found;
    if (radiusKm && hasUserPoint(lat, lng)) sellers = sellers.filter((s) => s.distance != null && s.distance <= radiusKm);
    const order = SELLER_ORDERS[String(req.query.order || '')];
    if (typeof order === 'function') sellers = [...sellers].sort(order);
    const start = (page - 1) * limit;
    const items = await presentSellers(sellers.slice(start, start + limit), found);
    res.json({ sellers: items, total: sellers.length, page, limit, hasMore: start + limit < sellers.length });
  } catch (error) {
    next(error);
  }
}

const searchSellers = getSellers;

function railHandler(mode, sort) {
  return async (req, res, next) => {
    try {
      const found = await collectSellers(req, { mode, rail: RAIL_SIZE });
      const items = await presentSellers(sort(found.sellers).slice(0, RAIL_SIZE), found);
      res.json({ sellers: items, total: items.length });
    } catch (error) {
      next(error);
    }
  };
}

const getFeaturedSellers = railHandler('featured', sortFeatured);
const getPopularSellers = railHandler('popular', sortPopular);

async function getNearbySellers(req, res, next) {
  try {
    const { lat, lng } = parseLocation(req);
    let found = null;
    if (geoReady() && hasPoint(lat, lng)) {
      for (const km of [10, 50]) {
        const result = await collectSellers(req, { km });
        const inside = result.sellers.filter((s) => s.distance != null && s.distance <= km);
        if (inside.length >= RAIL_SIZE) {
          found = { ...result, sellers: inside };
          break;
        }
      }
    }
    found = found || (await collectSellers(req));
    const items = await presentSellers(sortNearby(found.sellers).slice(0, RAIL_SIZE), found);
    res.json({ sellers: items, total: items.length });
  } catch (error) {
    next(error);
  }
}

async function getSeller(req, res, next) {
  try {
    const { sellerId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sellerId)) {
      return res.status(400).json({ message: 'Invalid seller id' });
    }

    const { lat: userLat, lng: userLng } = parseLocation(req);

    const shop = await Shop.findOne({ _id: sellerId, status: 'active' }).lean();
    if (shop) {
      const listings = await Listing.find({
        shopId: shop._id,
        status: { $in: ['active', 'sold'] },
      })
        .select('photos category location coordinates createdAt status price title')
        .sort({ createdAt: -1 })
        .lean();
      const shopOwnerSignals = await User.findById(shop.owner).select('trustTier replyMinutes dealsCompleted ratingAverage reviewCount lastActiveAt preferences').lean();
      const activeCount = listings.filter((l) => l.status === 'active').length;
      const soldCount = listings.filter((l) => l.status === 'sold').length;
      return res.json({
        seller: {
          ...toShopSeller(shop, listings, userLat, userLng, phoneVisible(shopOwnerSignals)),
          activeCount,
          soldCount,
          memberSince: shop.createdAt || null,
          signals: shopOwnerSignals ? sellerSignals(shopOwnerSignals) : null,
        },
      });
    }

    const user = await User.findById(sellerId)
      .select('name avatarUrl location coordinates phone status bio preferences createdAt soldCount deletionScheduledFor trustTier replyMinutes dealsCompleted ratingAverage reviewCount lastActiveAt isTester')
      .lean();
    if (!user || user.status === 'suspended' || user.deletionScheduledFor || !sameAudienceUser(user)) {
      return res.status(404).json({ message: 'Seller not found' });
    }

    const listings = await Listing.find({
      seller: user._id,
      sellerType: 'individual',
      status: { $in: ['active', 'sold'] },
    })
      .select('photos category location coordinates createdAt status price title')
      .sort({ createdAt: -1 })
      .lean();

    const activeCount = listings.filter((l) => l.status === 'active').length;
    const soldCount = listings.filter((l) => l.status === 'sold').length;

    return res.json({
      seller: {
        ...toIndividualSeller(user, listings, userLat, userLng),
        activeCount,
        soldCount,
        memberSince: user.createdAt || null,
        soldCountTotal: user.soldCount || soldCount,
        signals: sellerSignals(user),
      },
    });
  } catch (error) {
    next(error);
  }
}

const COUNTS_TTL_MS = 60 * 1000;
const FACES_PER_CATEGORY = 3;
const countsCache = new Map();

/** Sellers per listing category (same rules as collectSellers), shops per store type, and totals. */
async function getSellerCategoryCounts(req, res, next) {
  try {
    const audience = currentAudience();
    const cached = countsCache.get(audience);
    if (cached && Date.now() - cached.at < COUNTS_TTL_MS) {
      return res.json(cached.payload);
    }

    const [rows, shops] = await Promise.all([
      Listing.aggregate([
        { $match: { status: 'active', category: { $nin: [null, ''] } } },
        {
          $group: {
            _id: {
              category: '$category',
              shop: {
                $cond: [{ $and: [{ $eq: ['$sellerType', 'shop'] }, { $ne: ['$shopId', null] }] }, '$shopId', null],
              },
              seller: '$seller',
            },
            items: { $sum: 1 },
          },
        },
      ]),
      Shop.find({ status: 'active' }).select('name logo category isVerified').lean(),
    ]);

    const shopById = new Map(shops.map((shop) => [String(shop._id), shop]));
    const userIds = [
      ...new Set(rows.filter((row) => !row._id.shop && row._id.seller).map((row) => String(row._id.seller))),
    ].filter((id) => mongoose.Types.ObjectId.isValid(id));
    const users = userIds.length
      ? await User.find({ _id: { $in: userIds }, status: { $ne: 'suspended' } }).select('name avatarUrl').lean()
      : [];
    const userById = new Map(users.map((user) => [String(user._id), user]));

    const byCategory = new Map();
    const individuals = new Set();
    for (const row of rows) {
      const { category, shop: shopId, seller } = row._id;
      let face;
      if (shopId) {
        const shop = shopById.get(String(shopId));
        if (!shop) continue;
        face = { key: `s${shopId}`, name: shop.name || 'Shop', avatarUrl: shop.logo || '', type: 'shop' };
      } else {
        const user = userById.get(String(seller));
        if (!user) continue;
        individuals.add(String(user._id));
        face = { key: `u${user._id}`, name: user.name || 'Seller', avatarUrl: user.avatarUrl || '', type: 'individual' };
      }
      if (!byCategory.has(category)) byCategory.set(category, new Map());
      const sellers = byCategory.get(category);
      const prev = sellers.get(face.key);
      sellers.set(face.key, { ...face, items: (prev?.items || 0) + row.items });
    }

    const categories = {};
    for (const [category, sellers] of byCategory) {
      const list = [...sellers.values()].sort((a, b) => b.items - a.items);
      const shopCount = list.filter((s) => s.type === 'shop').length;
      categories[category] = {
        sellers: list.length,
        shops: shopCount,
        individuals: list.length - shopCount,
        faces: list.slice(0, FACES_PER_CATEGORY).map(({ name, avatarUrl, type }) => ({ name, avatarUrl, type })),
      };
    }

    const storeTypes = {};
    for (const shop of shops) {
      const type = shop.category || 'Other';
      storeTypes[type] = (storeTypes[type] || 0) + 1;
    }

    const payload = {
      categories,
      storeTypes,
      totals: {
        sellers: shops.length + individuals.size,
        shops: shops.length,
        individuals: individuals.size,
        verified: shops.filter((shop) => shop.isVerified).length,
      },
    };
    countsCache.set(audience, { at: Date.now(), payload });
    res.json(payload);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getSellerCategoryCounts,
  getSellers,
  searchSellers,
  getFeaturedSellers,
  getPopularSellers,
  getNearbySellers,
  getSeller,
};
