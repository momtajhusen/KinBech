const mongoose = require('mongoose');
const User = require('../models/User');
const Shop = require('../models/Shop');
const Listing = require('../models/Listing');
const ShopFollow = require('../models/ShopFollow');
const Notification = require('../models/Notification');
const { listingPayload } = require('../utils/listing');
const { isListingFeatured } = require('../utils/referral');
const { sellerSignals } = require('../utils/token');
const { sendUserPush } = require('../utils/callPush');

const SITE_BASE = String(process.env.PUBLIC_SITE_URL || 'https://kinbech.com.np').replace(/\/+$/, '');

function phoneVisible(user) {
  return user?.preferences?.showPhone !== false;
}

/**
 * Resolves either a User._id or a Shop._id into `{ owner, shop }`.
 * Returns null if neither exists or the seller is suspended/deleted.
 */
async function resolveShowroomOwner(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;

  let shop = await Shop.findOne({ _id: id, status: 'active' }).lean();
  let owner = null;

  if (shop) {
    owner = await User.findById(shop.owner)
      .select(
        'name avatarUrl location coordinates phone status bio preferences createdAt soldCount deletionScheduledFor trustScore trustTier replyMinutes replyRate dealsCompleted ratingAverage reviewCount lastActiveAt showroomCoverImage showroomTagline showroomHours showroomVisits'
      )
      .lean();
  } else {
    owner = await User.findById(id)
      .select(
        'name avatarUrl location coordinates phone status bio preferences createdAt soldCount deletionScheduledFor trustScore trustTier replyMinutes replyRate dealsCompleted ratingAverage reviewCount lastActiveAt showroomCoverImage showroomTagline showroomHours showroomVisits'
      )
      .lean();
    if (owner) {
      shop = await Shop.findOne({ owner: owner._id, status: 'active' }).lean();
    }
  }

  if (!owner || owner.status === 'suspended' || owner.deletionScheduledFor) return null;
  return { owner, shop };
}

function smartSortListings(listings) {
  return [...listings].sort((a, b) => {
    const aFeat = isListingFeatured(a) ? 1 : 0;
    const bFeat = isListingFeatured(b) ? 1 : 0;
    if (aFeat !== bFeat) return bFeat - aFeat;
    if (aFeat && bFeat) {
      const aUntil = new Date(a.featuredUntil || 0).getTime();
      const bUntil = new Date(b.featuredUntil || 0).getTime();
      if (aUntil !== bUntil) return bUntil - aUntil;
    }
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });
}

function groupCategories(listings) {
  const map = new Map();
  for (const item of listings) {
    const name = String(item.category || 'Other').trim() || 'Other';
    const existing = map.get(name);
    const photo = item.photos?.[0] || item.images?.[0] || '';
    if (existing) {
      existing.count += 1;
      if (!existing.previewPhoto && photo) existing.previewPhoto = photo;
    } else {
      map.set(name, { name, count: 1, previewPhoto: photo });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** GET /sellers/:sellerId/showroom */
async function getShowroom(req, res, next) {
  try {
    const { sellerId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sellerId)) {
      return res.status(400).json({ message: 'Invalid seller id' });
    }

    const resolved = await resolveShowroomOwner(sellerId);
    if (!resolved) {
      return res.status(404).json({ message: 'Showroom not found' });
    }

    const { owner, shop } = resolved;
    const viewerId = req.user?._id ? String(req.user._id) : null;
    const isOwn = Boolean(viewerId && viewerId === String(owner._id));

    // Increment visit count for non-owner visitors
    let addedVisit = 0;
    if (!isOwn) {
      addedVisit = 1;
      if (shop) {
        Shop.updateOne({ _id: shop._id }, { $inc: { showroomVisits: 1 } }).catch(() => {});
      } else {
        User.updateOne({ _id: owner._id }, { $inc: { showroomVisits: 1 } }).catch(() => {});
      }
    }

    const [rawListings, soldCount, followerCount, followDoc] = await Promise.all([
      Listing.find({ seller: owner._id, status: 'active' })
        .populate('seller', 'name avatarUrl phone location trustTier replyMinutes dealsCompleted ratingAverage reviewCount lastActiveAt preferences')
        .populate('shopId', 'name logo tagline isVerified location address phone openingHours')
        .sort({ createdAt: -1 })
        .lean(),
      Listing.countDocuments({ seller: owner._id, status: 'sold' }),
      ShopFollow.countDocuments({ seller: owner._id }),
      viewerId ? ShopFollow.findOne({ follower: viewerId, seller: owner._id }).select('_id').lean() : null,
    ]);

    const sorted = smartSortListings(rawListings);
    const listings = sorted.map((item) => listingPayload(item));
    const categories = groupCategories(listings);

    const showPhone = phoneVisible(owner);
    const rating = shop?.ratingAverage ?? owner.ratingAverage ?? 0;
    const reviewCount = shop?.reviewCount ?? owner.reviewCount ?? 0;
    const visitorCount = (Number(shop?.showroomVisits) || 0) + (Number(owner.showroomVisits) || 0) + addedVisit;
    const canonicalId = String(owner._id);

    return res.json({
      showroom: {
        sellerId: canonicalId,
        shopId: shop ? String(shop._id) : null,
        isShop: Boolean(shop),
        name: shop?.name || owner.name || 'Seller',
        logo: shop?.logo || owner.avatarUrl || '',
        coverImage: shop?.coverImage || owner.showroomCoverImage || '',
        tagline: shop?.tagline || owner.showroomTagline || '',
        description: shop?.description || owner.bio || '',
        location: shop?.location || owner.location || '',
        address: shop?.address || '',
        openingHours: shop?.openingHours || owner.showroomHours || '',
        openDays: shop?.openDays || [],
        phone: showPhone ? shop?.phone || owner.phone || '' : '',
        whatsapp: showPhone ? shop?.whatsapp || '' : '',
        isVerified: Boolean(shop?.isVerified),
        rating: Number(rating) || 0,
        reviewCount: Number(reviewCount) || 0,
        trustScore: owner.trustScore ?? null,
        trustTier: owner.trustTier || 'new',
        replyMinutes: owner.replyMinutes ?? null,
        replyRate: owner.replyRate ?? null,
        signals: sellerSignals(owner),
        listingCount: listings.length,
        soldCount: Math.max(Number(owner.soldCount) || 0, soldCount),
        followerCount,
        visitorCount,
        isFollowing: Boolean(followDoc),
        isOwn,
        sharePath: `/shop/${canonicalId}`,
        shareUrl: `${SITE_BASE}/shop/${canonicalId}`,
        memberSince: shop?.createdAt || owner.createdAt || null,
      },
      listings,
      categories,
    });
  } catch (error) {
    next(error);
  }
}

/** POST /sellers/:sellerId/follow */
async function toggleFollowShowroom(req, res, next) {
  try {
    const { sellerId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sellerId)) {
      return res.status(400).json({ message: 'Invalid seller id' });
    }

    const resolved = await resolveShowroomOwner(sellerId);
    if (!resolved) {
      return res.status(404).json({ message: 'Showroom not found' });
    }

    const { owner, shop } = resolved;
    if (String(owner._id) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot follow your own showroom' });
    }

    const existing = await ShopFollow.findOne({ follower: req.user._id, seller: owner._id });
    let following;
    if (existing) {
      await ShopFollow.deleteOne({ _id: existing._id });
      following = false;
    } else {
      await ShopFollow.create({
        follower: req.user._id,
        seller: owner._id,
        shop: shop ? shop._id : null,
      });
      following = true;
    }

    const followerCount = await ShopFollow.countDocuments({ seller: owner._id });
    return res.json({ following, followerCount });
  } catch (error) {
    next(error);
  }
}

/** PATCH /sellers/me/showroom */
async function updateMyShowroom(req, res, next) {
  try {
    const { coverImage, tagline, openingHours } = req.body || {};
    const userPatch = {};
    const shopPatch = {};

    if (typeof coverImage === 'string') {
      const clean = coverImage.trim().slice(0, 500);
      userPatch.showroomCoverImage = clean;
      shopPatch.coverImage = clean;
    }
    if (typeof tagline === 'string') {
      const clean = tagline.trim().slice(0, 140);
      userPatch.showroomTagline = clean;
      shopPatch.tagline = clean;
    }
    if (typeof openingHours === 'string') {
      const clean = openingHours.trim().slice(0, 80);
      userPatch.showroomHours = clean;
      shopPatch.openingHours = clean;
    }

    if (!Object.keys(userPatch).length) {
      return res.status(400).json({ message: 'Nothing to update' });
    }

    await User.updateOne({ _id: req.user._id }, { $set: userPatch });
    await Shop.updateOne({ owner: req.user._id, status: 'active' }, { $set: shopPatch });

    return res.json({
      updated: true,
      coverImage: userPatch.showroomCoverImage,
      tagline: userPatch.showroomTagline,
      openingHours: userPatch.showroomHours,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Notify followers when a seller posts a new active listing.
 * Best-effort, fire-and-forget.
 */
async function notifyShowroomFollowers(listing) {
  try {
    if (!listing || listing.status !== 'active' || !listing.seller) return;
    const sellerId = listing.seller._id || listing.seller;
    const follows = await ShopFollow.find({ seller: sellerId }).select('follower').limit(200).lean();
    if (!follows.length) return;

    const [owner, shop] = await Promise.all([
      User.findById(sellerId).select('name').lean(),
      listing.shopId ? Shop.findById(listing.shopId).select('name').lean() : Shop.findOne({ owner: sellerId, status: 'active' }).select('name').lean(),
    ]);
    const shopName = shop?.name || owner?.name || 'A shop you follow';
    const title = `New item from ${shopName}`;
    const body = listing.title ? `"${listing.title}" was just posted.` : 'Check out their latest listing.';

    await Promise.all(
      follows.map(async ({ follower }) => {
        if (String(follower) === String(sellerId)) return;
        const note = await Notification.create({
          user: follower,
          type: 'listing',
          title,
          body,
          icon: 'storefront-outline',
          route: 'Showroom',
          params: { sellerId: String(sellerId) },
          relatedListing: listing._id,
        }).catch(() => null);
        await sendUserPush({
          userId: follower,
          title,
          body,
          data: {
            type: 'showroom_new_listing',
            route: 'Showroom',
            sellerId: String(sellerId),
            listingId: String(listing._id),
            shopName,
            notificationId: note ? String(note._id) : '',
          },
          image: listing.photos?.[0] || '',
          tag: `shop-${sellerId}`,
        }).catch(() => {});
      })
    );
  } catch {
    /* best effort */
  }
}

module.exports = {
  getShowroom,
  toggleFollowShowroom,
  updateMyShowroom,
  notifyShowroomFollowers,
  smartSortListings,
  groupCategories,
};
