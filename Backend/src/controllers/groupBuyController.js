const mongoose = require('mongoose');
const GroupBuy = require('../models/GroupBuy');
const {
  createGroupBuy,
  joinGroupBuy,
  leaveGroupBuy,
  cancelGroupBuy,
  sellerGroupBuyStats,
  presentGroupBuy,
  RULES,
} = require('../utils/groupBuy');

const POPULATE_LISTING = { path: 'listing', select: 'title price photos location status' };
const POPULATE_PEOPLE = { path: 'participants.user', select: 'name avatarUrl' };

async function loadPresented(id, viewerId) {
  const gb = await GroupBuy.findById(id).populate(POPULATE_LISTING).populate(POPULATE_PEOPLE).lean();
  return presentGroupBuy(gb, viewerId);
}

function sendError(res, next, error) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  return next(error);
}

/** GET /group-buys/rules */
function getRules(req, res) {
  res.json({ rules: RULES });
}

/** GET /group-buys/listing/:listingId — the forming group buy, else the latest locked one. */
async function getForListing(req, res, next) {
  try {
    const { listingId } = req.params;
    if (!mongoose.isValidObjectId(listingId)) return res.status(400).json({ message: 'Invalid listing' });
    const gb =
      (await GroupBuy.findOne({ listing: listingId, status: 'forming' }).select('_id').lean()) ||
      (await GroupBuy.findOne({ listing: listingId, status: 'locked' }).sort({ lockedAt: -1 }).select('_id').lean());
    res.json({ groupBuy: gb ? await loadPresented(gb._id, req.user?._id) : null });
  } catch (error) {
    next(error);
  }
}

/** GET /group-buys/:id */
async function getOne(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid group buy' });
    const groupBuy = await loadPresented(req.params.id, req.user?._id);
    if (!groupBuy) return res.status(404).json({ message: 'Group buy not found' });
    res.json({ groupBuy });
  } catch (error) {
    next(error);
  }
}

/** POST /group-buys { listingId, targetQty, discountType, discountPercent, groupPrice, hours } */
async function create(req, res, next) {
  try {
    const gb = await createGroupBuy(req.user, req.body || {});
    res.status(201).json({ groupBuy: await loadPresented(gb._id, req.user._id) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** POST /group-buys/:id/join { qty } */
async function join(req, res, next) {
  try {
    const gb = await joinGroupBuy(req.user, req.params.id, req.body?.qty);
    res.json({ groupBuy: await loadPresented(gb._id, req.user._id) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** POST /group-buys/:id/leave */
async function leave(req, res, next) {
  try {
    const gb = await leaveGroupBuy(req.user, req.params.id);
    res.json({ groupBuy: await loadPresented(gb._id, req.user._id) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** POST /group-buys/:id/cancel */
async function cancel(req, res, next) {
  try {
    const gb = await cancelGroupBuy(req.user, req.params.id);
    res.json({ groupBuy: await loadPresented(gb._id, req.user._id) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** GET /group-buys/mine/stats */
async function myStats(req, res, next) {
  try {
    res.json({ stats: await sellerGroupBuyStats(req.user._id) });
  } catch (error) {
    next(error);
  }
}

/** GET /group-buys/mine/joined — group buys the user is in. */
async function myJoined(req, res, next) {
  try {
    const rows = await GroupBuy.find({ participants: { $elemMatch: { user: req.user._id, leftAt: null } } })
      .sort({ createdAt: -1 })
      .limit(30)
      .populate(POPULATE_LISTING)
      .populate(POPULATE_PEOPLE)
      .lean();
    res.json({ groupBuys: rows.map((gb) => presentGroupBuy(gb, req.user._id)) });
  } catch (error) {
    next(error);
  }
}

module.exports = { getRules, getForListing, getOne, create, join, leave, cancel, myStats, myJoined };
