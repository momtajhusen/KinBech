const Shop = require('../models/Shop');
const Listing = require('../models/Listing');
const Review = require('../models/Review');
const User = require('../models/User');
const { phoneVisible } = require('../utils/token');
const { MODE_PAUSE_REASON } = require('../utils/sellerMode');
const { mapShopCategory } = require('../utils/shopCategory');
const { recordShopMetric } = require('../utils/shopAnalytics');
const { buildStorefrontPayload } = require('../utils/storefront');
const {
  normalizeTaxId,
  parseBusinessDocuments,
  markVerificationPending,
  shopPublicFields,
  shopOwnerFields,
} = require('../utils/shopVerification');
const { evaluatePublicText, publicProhibitedBody } = require('../utils/listingModeration');
const { withViewUrls } = require('../utils/privateMedia');
const { openField, maskValue } = require('../utils/fieldCrypto');
const { recordAudit } = require('../utils/audit');
const { emitActivity } = require('../utils/realtime');
const { shopActivityEvent } = require('../utils/activityEvents');
const { isAdminRole } = require('../utils/adminScopes');
const { notifyAdmins, whoLabel, clip } = require('../utils/adminNotify');
const { categoriesForShop } = require('../utils/shopProductCategories');
const { toPublic } = require('./categoryController');
const { mergeSocialLinks } = require('../utils/shopSocial');
const { linkShopToTargets } = require('../utils/fieldAgents');

function notifyShopVerification(shop, owner) {
  notifyAdmins({
    scope: 'shops',
    title: 'Shop verification request',
    body: `${clip(shop.name, 50)} by ${whoLabel(owner)} sent PAN/VAT documents to check`,
    icon: 'storefront-outline',
    route: 'AdminShops',
    params: { initial: 'pending', shopId: String(shop._id) },
  });
}

function shopContentBag(shopLike) {
  return {
    shopName: shopLike.name,
    shopDescription: shopLike.description,
    shopTagline: shopLike.tagline,
    shopCategory: shopLike.category,
    shopAddress: [shopLike.address, shopLike.location].filter(Boolean).join(' '),
  };
}

function shopProhibitedBody(result) {
  const body = publicProhibitedBody(result);
  const fieldErrors = { ...body.fieldErrors };
  if (fieldErrors.shopName) fieldErrors.name = fieldErrors.shopName;
  if (fieldErrors.shopDescription) fieldErrors.description = fieldErrors.shopDescription;
  if (fieldErrors.shopTagline) fieldErrors.tagline = fieldErrors.shopTagline;
  if (fieldErrors.shopCategory) fieldErrors.category = fieldErrors.shopCategory;
  if (fieldErrors.shopAddress) {
    fieldErrors.address = fieldErrors.shopAddress;
    fieldErrors.location = fieldErrors.shopAddress;
  }
  return { ...body, fieldErrors };
}

const OPEN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PAYMENT_METHODS = ['Cash', 'eSewa', 'Khalti', 'Fonepay', 'Bank transfer', 'Card'];
const TEXT_LIMITS = {
  tagline: 80,
  whatsapp: 20,
  email: 120,
  website: 200,
  deliveryAreas: 200,
  returnPolicy: 300,
};
function cleanText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

/** Returns `{ message, field }` when the body has invalid social links, otherwise null. */
function applyProfileExtras(shop, body) {
  if (body.socialLinks && typeof body.socialLinks === 'object') {
    const current = shop.socialLinks?.toObject ? shop.socialLinks.toObject() : shop.socialLinks || {};
    const merged = mergeSocialLinks(current, body.socialLinks);
    if (merged.error) return { message: merged.error, field: merged.field };
    shop.socialLinks = merged.links;
  }
  Object.entries(TEXT_LIMITS).forEach(([field, max]) => {
    if (body[field] !== undefined) shop[field] = cleanText(body[field], max);
  });
  if (body.coverImage !== undefined) shop.coverImage = cleanText(body.coverImage, 500);
  if (Array.isArray(body.openDays)) {
    shop.openDays = OPEN_DAYS.filter((day) => body.openDays.includes(day));
  }
  if (Array.isArray(body.paymentMethods)) {
    shop.paymentMethods = PAYMENT_METHODS.filter((m) => body.paymentMethods.includes(m));
  }
  if (body.deliveryAvailable !== undefined) shop.deliveryAvailable = Boolean(body.deliveryAvailable);
  if (body.establishedYear !== undefined) {
    const year = Number(body.establishedYear);
    const max = new Date().getFullYear();
    shop.establishedYear = Number.isInteger(year) && year >= 1900 && year <= max ? year : null;
  }
  return null;
}

async function createShop(req, res, next) {
  try {
    const { name, category, description, phone, address, location, openingHours, logo } = req.body;

    if (!name || !category) {
      return res.status(400).json({ message: 'Shop name and category are required' });
    }

    // Check if user already has an active shop
    const existingShop = await Shop.findOne({ 
      owner: req.user._id, 
      status: 'active' 
    });

    if (existingShop) {
      return res.status(400).json({ message: 'You already have an active shop' });
    }
    const pausedShop = await Shop.exists({ owner: req.user._id, status: 'inactive', pauseReason: MODE_PAUSE_REASON });
    if (pausedShop) {
      return res.status(409).json({
        code: 'store_paused',
        message: 'You already have a store. Switch to Store or Both in Seller Preference to reopen it.',
      });
    }

    const contentCheck = await evaluatePublicText(
      shopContentBag({
        name: name.trim(),
        description: description?.trim() || '',
        tagline: req.body.tagline,
        category,
        address,
        location,
      }),
      'shop'
    );
    if (!contentCheck.ok) {
      return res.status(contentCheck.httpStatus || 400).json(shopProhibitedBody(contentCheck));
    }

    const panNumber = normalizeTaxId(req.body.panNumber);
    const vatNumber = normalizeTaxId(req.body.vatNumber);
    const businessDocuments =
      parseBusinessDocuments(req.body.businessDocuments, { ownerId: req.user._id }) || [];

    const shop = new Shop({
      owner: req.user._id,
      isTest: Boolean(req.user.isTester),
      name: name.trim(),
      category: mapShopCategory(category),
      description: description?.trim() || '',
      phone: phone?.trim() || '',
      address: address?.trim() || '',
      location: location?.trim() || '',
      openingHours: openingHours || '9:00 AM - 8:00 PM',
      logo: logo || '',
      coordinates: {
        lat: req.body.coordinates?.lat != null ? Number(req.body.coordinates.lat) : null,
        lng: req.body.coordinates?.lng != null ? Number(req.body.coordinates.lng) : null,
      },
      panNumber,
      vatNumber,
      businessDocuments,
      isVerified: false,
      verificationStatus: 'none',
      ratingAverage: 0,
      reviewCount: 0,
      followersCount: 0,
      status: 'active'
    });

    markVerificationPending(shop);
    await shop.save();
    linkShopToTargets(shop, req.user).catch(() => {});
    emitActivity(shopActivityEvent(shop));
    if (shop.verificationStatus === 'pending') notifyShopVerification(shop, req.user);

    res.status(201).json({ 
      message: 'Shop created successfully',
      shop: shopOwnerFields(shop),
    });
  } catch (error) {
    next(error);
  }
}

async function getMyShop(req, res, next) {
  try {
    const shop = await Shop.findOne({ 
      owner: req.user._id, 
      status: 'active' 
    });

    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    res.json({
      shop: {
        ...shop.toObject(),
        panNumber: openField(shop.panNumber),
        vatNumber: openField(shop.vatNumber),
        businessDocuments: withViewUrls(shop.businessDocuments),
        storefront: buildStorefrontPayload(shop),
      },
    });
  } catch (error) {
    next(error);
  }
}

/** Product categories for the seller's store; Gemini fills them in the first time. */
async function getMyShopCategories(req, res, next) {
  try {
    const shop = await Shop.findOne({ owner: req.user._id, status: 'active' })
      .select('name category description')
      .lean();
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }
    const { categories, suggested } = await categoriesForShop(shop);
    res.json({
      shopCategory: shop.category,
      categories: categories.map((doc) => toPublic(doc, req)),
      suggested,
    });
  } catch (error) {
    next(error);
  }
}

async function getShopById(req, res, next) {
  try {
    const { shopId } = req.params;
    const shop = await Shop.findById(shopId);

    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    if (shop.status !== 'active') {
      return res.status(404).json({ message: 'Shop not found' });
    }

    const isOwner = req.user && String(shop.owner) === String(req.user._id);
    if (isOwner) {
      return res.json({ shop: shopOwnerFields(shop) });
    }
    recordShopMetric(shop._id, 'profileViews').catch(() => {});
    const owner = await User.findById(shop.owner).select('preferences').lean();
    res.json({ shop: shopPublicFields(shop, { showPhone: phoneVisible(owner) }) });
  } catch (error) {
    next(error);
  }
}

async function updateShop(req, res, next) {
  try {
    const { shopId } = req.params;
    const shop = await Shop.findById(shopId);

    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    // Authorization check
    if (String(shop.owner) !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only edit your own shop' });
    }
    const wasAwaitingVerification = shop.verificationStatus === 'pending';

    const allowedUpdates = ['name', 'description', 'phone', 'address', 'location', 'openingHours', 'logo'];
    allowedUpdates.forEach(field => {
      if (req.body[field] !== undefined) {
        shop[field] = req.body[field];
      }
    });
    if (req.body.category !== undefined) {
      shop.category = mapShopCategory(req.body.category);
    }
    const extrasError = applyProfileExtras(shop, req.body);
    if (extrasError) {
      return res.status(400).json({
        code: 'invalid_social_links',
        message: extrasError.message,
        fieldErrors: { [extrasError.field]: extrasError.message },
      });
    }
    if (req.body.coordinates) {
      shop.coordinates = {
        lat: req.body.coordinates.lat != null ? Number(req.body.coordinates.lat) : shop.coordinates?.lat,
        lng: req.body.coordinates.lng != null ? Number(req.body.coordinates.lng) : shop.coordinates?.lng,
      };
    }

    let taxOrDocsTouched = false;
    if (req.body.panNumber !== undefined) {
      shop.panNumber = normalizeTaxId(req.body.panNumber);
      taxOrDocsTouched = true;
    }
    if (req.body.vatNumber !== undefined) {
      shop.vatNumber = normalizeTaxId(req.body.vatNumber);
      taxOrDocsTouched = true;
    }
    if (req.body.businessDocuments !== undefined) {
      const docs = parseBusinessDocuments(req.body.businessDocuments, {
        ownerId: shop.owner,
        existing: shop.businessDocuments,
      });
      if (docs) {
        shop.businessDocuments = docs;
        taxOrDocsTouched = true;
      }
    }

    const contentCheck = await evaluatePublicText(shopContentBag(shop), 'shop');
    if (!contentCheck.ok) {
      return res.status(contentCheck.httpStatus || 400).json(shopProhibitedBody(contentCheck));
    }

    if (taxOrDocsTouched) {
      // New tax/docs material after approval → re-review and hide badge until approved again
      if (shop.verificationStatus === 'approved' || shop.isVerified) {
        shop.verificationStatus = 'pending';
        shop.verificationSubmittedAt = new Date();
        shop.isVerified = false;
      } else {
        markVerificationPending(shop);
      }
    }

    await shop.save();
    if (!wasAwaitingVerification && shop.verificationStatus === 'pending') notifyShopVerification(shop, req.user);

    res.json({ 
      message: 'Shop updated successfully',
      shop: shopOwnerFields(shop),
    });
  } catch (error) {
    next(error);
  }
}

async function getShopListings(req, res, next) {
  try {
    const { shopId } = req.params;
    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }
    const canSeeAll = req.user && (String(shop.owner) === String(req.user._id) || isAdminRole(req.user.role));
    const requested = String(req.query.status || 'active');
    const status = canSeeAll || requested === 'sold' ? requested : 'active';

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const rows = await Listing.find({
      shopId,
      sellerType: 'shop',
      status
    })
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit + 1);
    const hasMore = rows.length > limit;

    res.json({ listings: hasMore ? rows.slice(0, limit) : rows, page, hasMore });
  } catch (error) {
    next(error);
  }
}

async function getShopReviews(req, res, next) {
  try {
    const { shopId } = req.params;

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    const reviews = await Review.find({ 
      shopId, 
      status: 'approved' 
    })
    .populate('reviewer', 'name avatarUrl')
    .populate('listing', 'title photos')
    .sort({ createdAt: -1 })
    .limit(50);

    res.json({ reviews });
  } catch (error) {
    next(error);
  }
}

async function getAllShops(req, res, next) {
  try {
    const { category } = req.query;
    const filter = { status: 'active' };

    if (category) {
      filter.category = category;
    }

    const shops = await Shop.find(filter)
      .populate('owner', 'name avatarUrl preferences')
      .sort({ ratingAverage: -1, reviewCount: -1 })
      .limit(50);

    res.json({ shops: shops.map((shop) => shopPublicFields(shop)) });
  } catch (error) {
    next(error);
  }
}

async function updateShopStatus(req, res, next) {
  try {
    const { shopId } = req.params;
    const { status, isVerified, verificationNotes } = req.body;

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    const previousVerification = shop.verificationStatus;
    if (status !== undefined) {
      shop.status = status;
    }
    if (isVerified !== undefined) {
      shop.isVerified = Boolean(isVerified);
      if (shop.isVerified) {
        shop.verificationStatus = 'approved';
      } else if (shop.verificationStatus === 'approved') {
        shop.verificationStatus = 'rejected';
      }
    }
    if (verificationNotes !== undefined) {
      shop.verificationNotes = String(verificationNotes || '').trim();
    }
    if (req.body.verificationStatus !== undefined) {
      const next = String(req.body.verificationStatus);
      if (['none', 'pending', 'approved', 'rejected'].includes(next)) {
        shop.verificationStatus = next;
        if (next === 'approved') shop.isVerified = true;
        if (next === 'rejected' || next === 'none') shop.isVerified = false;
      }
    }
    if (shop.verificationStatus !== previousVerification && ['approved', 'rejected'].includes(shop.verificationStatus)) {
      shop.verificationHistory.push({
        action: shop.verificationStatus,
        by: req.user._id,
        byName: req.user.name || req.user.email || 'Admin',
        note: 'Changed from the Shops list',
      });
      shop.verificationReviewedAt = new Date();
      shop.verificationReviewedBy = req.user._id;
    }

    await shop.save();

    res.json({ 
      message: 'Shop status updated successfully',
      shop: shopOwnerFields(shop),
    });
  } catch (error) {
    next(error);
  }
}

/** Decrypt PAN/VAT for one shop on demand; every reveal is audited. */
async function revealShopTaxIds(req, res, next) {
  try {
    const shop = await Shop.findById(req.params.shopId).select('name panNumber vatNumber').lean();
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    recordAudit(req, {
      action: 'shops.tax_ids.view',
      targetType: 'shop',
      targetId: shop._id,
      summary: `Viewed PAN/VAT of ${shop.name}`,
    });
    res.json({ panNumber: openField(shop.panNumber), vatNumber: openField(shop.vatNumber) });
  } catch (error) {
    next(error);
  }
}

async function getAllShopsAdmin(req, res, next) {
  try {
    const { status, isVerified, q } = req.query;
    const filter = {};

    if (status) {
      filter.status = status;
    }
    if (isVerified !== undefined) {
      filter.isVerified = isVerified === 'true';
    }

    const search = String(q || '').trim();
    if (search) {
      const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: re }, { location: re }, { category: re }];
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const [total, shops] = await Promise.all([
      Shop.countDocuments(filter),
      Shop.find(filter)
        .populate('owner', 'name avatarUrl phone')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    // Add listing counts
    const shopIds = shops.map(s => s._id);
    const listingCounts = await Listing.aggregate([
      { $match: { shopId: { $in: shopIds }, status: 'active' } },
      { $group: { _id: '$shopId', count: { $sum: 1 } } }
    ]);

    const listingCountMap = {};
    listingCounts.forEach(item => {
      listingCountMap[item._id.toString()] = item.count;
    });

    const shopsWithCounts = shops.map(({ panNumber, vatNumber, ...shop }) => ({
      ...shop,
      // Full tax IDs only through the audited reveal endpoint.
      panMasked: maskValue(panNumber),
      vatMasked: maskValue(vatNumber),
      businessDocuments: withViewUrls(shop.businessDocuments),
      listingsCount: listingCountMap[shop._id.toString()] || 0
    }));

    res.json({
      shops: shopsWithCounts,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createShop,
  getMyShop,
  getMyShopCategories,
  getShopById,
  updateShop,
  getShopListings,
  getShopReviews,
  getAllShops,
  updateShopStatus,
  getAllShopsAdmin,
  revealShopTaxIds,
};