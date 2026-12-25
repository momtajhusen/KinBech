const Chat = require('../models/Chat');
const Listing = require('../models/Listing');
const Message = require('../models/Message');
const MeetupSpot = require('../models/MeetupSpot');
const MeetupSpotFeedback = require('../models/MeetupSpotFeedback');
const {
  presentSpot,
  validPoint,
  listSpots,
  listAreas,
  refreshSpotScore,
  seedMeetupSpots,
  safetyScore,
  escapeRegex,
  isValidId,
  coordsOf,
} = require('../utils/meetupSpots');

function bad(res, message, code = 'BAD_SPOT') {
  return res.status(400).json({ message, code });
}

/** GET /meetup-spots?lat&lng&radiusKm&area&q&type */
async function getSpots(req, res, next) {
  try {
    const spots = await listSpots(req.query);
    res.json({ spots });
  } catch (error) {
    next(error);
  }
}

/** GET /meetup-spots/areas */
async function getAreas(_req, res, next) {
  try {
    res.json({ areas: await listAreas() });
  } catch (error) {
    next(error);
  }
}

/** GET /meetup-spots/:id — public, so a shared link works without the app. Flagged spots still load, with the warning. */
async function getSpot(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const spot = await MeetupSpot.findOne({ _id: req.params.id, status: 'active' }).lean();
    if (!spot) return res.status(404).json({ message: 'Meetup spot not found' });
    const origin = validPoint(req.query.lat, req.query.lng);
    let myFeedback = null;
    if (req.user && isValidId(req.query.chatId)) {
      const row = await MeetupSpotFeedback.findOne({ spot: spot._id, chat: req.query.chatId, user: req.user._id }).lean();
      if (row) myFeedback = { safe: row.safe, issue: row.issue || '' };
    }
    res.json({ spot: presentSpot(spot, { origin }), myFeedback });
  } catch (error) {
    next(error);
  }
}

/** The chat must have shared this spot, and the meetup must be on or done. */
async function chatForFeedback(chatId, spotId, userId) {
  if (!isValidId(chatId)) return { error: 'Open this from the chat where you met' };
  const chat = await Chat.findOne({ _id: chatId, participants: userId }).select('listing meetupSpot meetupConfirmed deal').lean();
  if (!chat) return { error: 'Chat not found', status: 404 };
  const shared = String(chat.meetupSpot || '') === String(spotId)
    || Boolean(await Message.exists({ chat: chat._id, kind: 'spot', 'spot.id': String(spotId) }));
  if (!shared) return { error: 'This spot was not used in that chat' };
  const state = chat.deal?.state || 'none';
  if (!chat.meetupConfirmed && !['scheduled', 'completed', 'no_show'].includes(state)) {
    return { error: 'You can rate the place after the meetup', code: 'MEETUP_NOT_YET' };
  }
  return { chat };
}

/** POST /meetup-spots/:id/feedback { chatId, safe, issue, note } — "was this location safe?" */
async function postFeedback(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const spot = await MeetupSpot.findById(req.params.id).select('_id').lean();
    if (!spot) return res.status(404).json({ message: 'Meetup spot not found' });
    if (typeof req.body?.safe !== 'boolean') return bad(res, 'Say whether the place felt safe', 'SAFE_REQUIRED');
    const issue = req.body.safe ? '' : String(req.body.issue || '');
    if (!MeetupSpotFeedback.SPOT_ISSUES.includes(issue)) return bad(res, 'Unknown issue', 'BAD_ISSUE');

    const found = await chatForFeedback(req.body.chatId, spot._id, req.user._id);
    if (found.error) return res.status(found.status || 400).json({ message: found.error, code: found.code || 'BAD_CHAT' });
    const listing = found.chat.listing ? await Listing.findById(found.chat.listing).select('seller').lean() : null;
    const role = listing && String(listing.seller) === String(req.user._id) ? 'seller' : 'buyer';

    await MeetupSpotFeedback.findOneAndUpdate(
      { chat: found.chat._id, user: req.user._id },
      {
        $set: {
          spot: spot._id,
          role,
          safe: req.body.safe,
          issue,
          note: String(req.body.note || '').trim().slice(0, 300),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    const updated = await refreshSpotScore(spot._id);
    res.json({ ok: true, spot: presentSpot(updated) });
  } catch (error) {
    next(error);
  }
}

/* ---------- Admin ---------- */

function pinCheck(verified, userId) {
  return verified
    ? { pinVerified: true, pinVerifiedAt: new Date(), pinVerifiedBy: userId }
    : { pinVerified: false, pinVerifiedAt: null, pinVerifiedBy: null };
}

/** About 1 m; the edit form always resends lat/lng, so only a real move counts as re-placing the pin. */
function samePoint(a, b) {
  return Boolean(a && b) && Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;
}

function readSpotInput(body = {}, { partial = false } = {}) {
  const out = {};
  const has = (key) => body[key] !== undefined;
  const text = (key, max) => String(body[key] ?? '').trim().slice(0, max);
  if (!partial || has('name')) {
    out.name = text('name', 120);
    if (!out.name) return { error: 'Name is required' };
  }
  if (!partial || has('area')) {
    out.area = text('area', 60);
    if (!out.area) return { error: 'Area is required' };
  }
  if (has('district')) {
    if (!MeetupSpot.DISTRICTS.includes(body.district)) return { error: 'Pick Kathmandu, Lalitpur or Bhaktapur' };
    out.district = body.district;
  }
  if (has('address')) out.address = text('address', 200);
  if (has('type')) {
    if (!MeetupSpot.SPOT_TYPES.includes(body.type)) return { error: 'Unknown spot type' };
    out.type = body.type;
  }
  if (!partial || has('lat') || has('lng')) {
    const point = validPoint(body.lat, body.lng);
    if (!point) return { error: 'Pick the spot on the map (valid latitude and longitude)' };
    out.location = { type: 'Point', coordinates: [point.lng, point.lat] };
  }
  if (has('hours')) out.hours = text('hours', 80);
  if (has('open24h')) out.open24h = Boolean(body.open24h);
  if (has('adminRating')) {
    const rating = Math.round(Number(body.adminRating));
    if (!(rating >= 1 && rating <= 5)) return { error: 'Safety rating must be 1 to 5' };
    out.adminRating = rating;
  }
  if (has('status')) {
    if (!['active', 'hidden'].includes(body.status)) return { error: 'Unknown status' };
    out.status = body.status;
  }
  return { fields: out };
}

/** GET /meetup-spots/admin/list?status&area&q */
async function adminList(req, res, next) {
  try {
    const filter = {};
    const status = String(req.query.status || '');
    if (status === 'active' || status === 'hidden') filter.status = status;
    if (status === 'flagged') filter.flagged = true;
    if (status === 'needs_review') filter.needsReview = true;
    if (status === 'unverified') filter.pinVerified = { $ne: true };
    if (req.query.area) filter.area = String(req.query.area).slice(0, 60);
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q) {
      const re = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: re }, { area: re }, { address: re }];
    }
    const [docs, counts, areas] = await Promise.all([
      MeetupSpot.find(filter).sort({ needsReview: -1, flagged: -1, area: 1, name: 1 }).limit(500).lean(),
      Promise.all([
        MeetupSpot.countDocuments({}),
        MeetupSpot.countDocuments({ status: 'active', flagged: false }),
        MeetupSpot.countDocuments({ flagged: true }),
        MeetupSpot.countDocuments({ needsReview: true }),
        MeetupSpot.countDocuments({ status: 'hidden' }),
        MeetupSpot.countDocuments({ pinVerified: { $ne: true } }),
      ]),
      MeetupSpot.distinct('area'),
    ]);
    const [total, live, flagged, needsReview, hidden, unverified] = counts;
    res.json({
      spots: docs.map((doc) => presentSpot(doc, { admin: true })),
      counts: { total, live, flagged, needsReview, hidden, unverified },
      areas: areas.sort(),
      types: MeetupSpot.SPOT_TYPES,
      districts: MeetupSpot.DISTRICTS,
    });
  } catch (error) {
    next(error);
  }
}

/** POST /meetup-spots/admin */
async function adminCreate(req, res, next) {
  try {
    const { fields, error } = readSpotInput(req.body);
    if (error) return bad(res, error);
    const spot = await MeetupSpot.create({
      ...fields,
      safetyScore: safetyScore({ adminRating: fields.adminRating }),
      ...pinCheck(true, req.user._id),
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });
    res.status(201).json({ spot: presentSpot(spot.toObject(), { admin: true }) });
  } catch (error) {
    next(error);
  }
}

/** PUT /meetup-spots/admin/:id */
async function adminUpdate(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const { fields, error } = readSpotInput(req.body, { partial: true });
    if (error) return bad(res, error);
    const set = { ...fields, updatedBy: req.user._id };
    if (fields.location) {
      const before = await MeetupSpot.findById(req.params.id).select('location').lean();
      if (before && !samePoint(coordsOf(before), coordsOf(fields))) Object.assign(set, pinCheck(true, req.user._id));
    }
    const spot = await MeetupSpot.findByIdAndUpdate(
      req.params.id,
      { $set: set },
      { new: true }
    ).lean();
    if (!spot) return res.status(404).json({ message: 'Meetup spot not found' });
    const fresh = fields.adminRating !== undefined ? await refreshSpotScore(spot._id) : spot;
    res.json({ spot: presentSpot(fresh, { admin: true }) });
  } catch (error) {
    next(error);
  }
}

/** DELETE /meetup-spots/admin/:id — chat cards that already showed it keep their copy. */
async function adminDelete(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const spot = await MeetupSpot.findByIdAndDelete(req.params.id).lean();
    if (!spot) return res.status(404).json({ message: 'Meetup spot not found' });
    await MeetupSpotFeedback.deleteMany({ spot: spot._id });
    await Chat.updateMany({ meetupSpot: spot._id }, { $set: { meetupSpot: null } });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

/** POST /meetup-spots/admin/:id/flag { flagged, reason } */
async function adminFlag(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const flagged = req.body?.flagged !== false;
    const reason = String(req.body?.reason || '').trim().slice(0, 300);
    if (flagged && !reason) return bad(res, 'Add a short reason so users know why', 'REASON_REQUIRED');
    const set = flagged
      ? { flagged: true, flagReason: reason, flaggedAt: new Date(), flaggedBy: req.user._id }
      : { flagged: false, flagReason: '', flaggedAt: null, flaggedBy: null };
    const spot = await MeetupSpot.findByIdAndUpdate(req.params.id, { $set: set }, { new: true }).lean();
    if (!spot) return res.status(404).json({ message: 'Meetup spot not found' });
    res.json({ spot: presentSpot(spot, { admin: true }) });
  } catch (error) {
    next(error);
  }
}

/** POST /meetup-spots/admin/:id/reviewed — clears the "needs review" alert until new unsafe answers come in. */
async function adminMarkReviewed(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const spot = await MeetupSpot.findByIdAndUpdate(req.params.id, { $set: { reviewedAt: new Date() } }).lean();
    if (!spot) return res.status(404).json({ message: 'Meetup spot not found' });
    const fresh = await refreshSpotScore(spot._id);
    res.json({ spot: presentSpot(fresh, { admin: true }) });
  } catch (error) {
    next(error);
  }
}

/** POST /meetup-spots/admin/:id/verify { verified } — an admin checked (or un-checked) the pin on the map. */
async function adminVerifyPin(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const spot = await MeetupSpot.findByIdAndUpdate(
      req.params.id,
      { $set: pinCheck(req.body?.verified !== false, req.user._id) },
      { new: true }
    ).lean();
    if (!spot) return res.status(404).json({ message: 'Meetup spot not found' });
    res.json({ spot: presentSpot(spot, { admin: true }) });
  } catch (error) {
    next(error);
  }
}

/** GET /meetup-spots/admin/:id/feedback */
async function adminFeedback(req, res, next) {
  try {
    if (!isValidId(req.params.id)) return res.status(404).json({ message: 'Meetup spot not found' });
    const rows = await MeetupSpotFeedback.find({ spot: req.params.id })
      .sort({ updatedAt: -1 })
      .limit(50)
      .populate('user', 'name phone')
      .lean();
    res.json({
      feedback: rows.map((row) => ({
        id: String(row._id),
        safe: row.safe,
        issue: row.issue || '',
        note: row.note || '',
        role: row.role,
        user: row.user ? { name: row.user.name || '', phone: row.user.phone || '' } : null,
        chatId: String(row.chat),
        at: row.updatedAt,
      })),
    });
  } catch (error) {
    next(error);
  }
}

/** POST /meetup-spots/admin/seed — adds built-in spots that are missing. */
async function adminSeed(_req, res, next) {
  try {
    res.json(await seedMeetupSpots());
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getSpots,
  getAreas,
  getSpot,
  postFeedback,
  adminList,
  adminCreate,
  adminUpdate,
  adminDelete,
  adminFlag,
  adminMarkReviewed,
  adminVerifyPin,
  adminFeedback,
  adminSeed,
};
