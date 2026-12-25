const mongoose = require('mongoose');
const FlashDeal = require('../models/FlashDeal');
const Listing = require('../models/Listing');
const { listingPayload, haversineDistanceKm } = require('../utils/listing');
const { createFlashDeal, cancelFlashDeal, sellerFlashDealStats, presentDeal, RULES } = require('../utils/flashDeal');

function sendError(res, next, error) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  return next(error);
}

/** GET /flash-deals/rules */
function getRules(req, res) {
  res.json({ rules: RULES });
}

/** GET /flash-deals/live?lat&lng — live deals for the home rail, ending soonest first (nearby first when located). */
async function getLive(req, res, next) {
  try {
    const now = new Date();
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const located = Number.isFinite(lat) && Number.isFinite(lng);
    const rows = await Listing.find({ status: 'active', 'flashDeal.status': 'active', 'flashDeal.endsAt': { $gt: now } })
      .sort({ 'flashDeal.endsAt': 1 })
      .limit(60)
      .populate('seller', 'name avatarUrl phone location trustTier replyMinutes dealsCompleted ratingAverage reviewCount lastActiveAt preferences')
      .populate('shopId', 'name logo tagline isVerified')
      .lean();
    const items = rows.map((row) => {
      const c = row.coordinates;
      const distance = located && Number.isFinite(c?.lat) && Number.isFinite(c?.lng) && !(c.lat === 0 && c.lng === 0)
        ? haversineDistanceKm(lat, lng, c.lat, c.lng)
        : null;
      return { row, distance };
    });
    if (located) {
      items.sort((a, b) => {
        const near = (x) => (x.distance != null && x.distance <= 25 ? 0 : 1);
        return near(a) - near(b) || new Date(a.row.flashDeal.endsAt) - new Date(b.row.flashDeal.endsAt);
      });
    }
    res.json({ listings: items.slice(0, 20).map(({ row, distance }) => listingPayload(row, distance)) });
  } catch (error) {
    next(error);
  }
}

/** GET /flash-deals/listing/:listingId — the live deal, plus the schedule for the owner. */
async function getForListing(req, res, next) {
  try {
    const { listingId } = req.params;
    if (!mongoose.isValidObjectId(listingId)) return res.status(400).json({ message: 'Invalid listing' });
    const listing = await Listing.findById(listingId).select('seller').lean();
    if (!listing) return res.status(404).json({ message: 'Listing not found' });
    const isOwner = Boolean(req.user && String(req.user._id) === String(listing.seller));
    const [active, upcoming, past] = await Promise.all([
      FlashDeal.findOne({ listing: listingId, status: 'active' }).lean(),
      isOwner ? FlashDeal.find({ listing: listingId, status: 'scheduled' }).sort({ startsAt: 1 }).lean() : [],
      isOwner ? FlashDeal.find({ listing: listingId, status: { $in: ['expired', 'cancelled'] } }).sort({ endedAt: -1 }).limit(10).lean() : [],
    ]);
    res.json({
      isOwner,
      active: presentDeal(active),
      upcoming: upcoming.map(presentDeal),
      past: past.map(presentDeal),
    });
  } catch (error) {
    next(error);
  }
}

/** POST /flash-deals { listingId, discountType, discountPercent | dealPrice, startsAt, durationMinutes } */
async function create(req, res, next) {
  try {
    const deal = await createFlashDeal(req.user, req.body || {});
    res.status(201).json({ flashDeal: presentDeal(deal.toObject ? deal.toObject() : deal) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** POST /flash-deals/:id/cancel */
async function cancel(req, res, next) {
  try {
    const deal = await cancelFlashDeal(req.user, req.params.id);
    res.json({ flashDeal: presentDeal(deal.toObject ? deal.toObject() : deal) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** GET /flash-deals/mine/stats */
async function myStats(req, res, next) {
  try {
    res.json({ stats: await sellerFlashDealStats(req.user._id) });
  } catch (error) {
    next(error);
  }
}

module.exports = { getRules, getLive, getForListing, create, cancel, myStats };
