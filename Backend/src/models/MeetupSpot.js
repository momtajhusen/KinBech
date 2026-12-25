const mongoose = require('mongoose');

const SPOT_TYPES = ['police', 'mall', 'supermarket', 'public', 'bank', 'other'];
const DISTRICTS = ['Kathmandu', 'Lalitpur', 'Bhaktapur'];

/** A public place admins vouch for as a meetup point; buyers and sellers pick one in chat. */
const meetupSpotSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    area: { type: String, required: true, trim: true, maxlength: 60, index: true },
    district: { type: String, enum: DISTRICTS, default: 'Kathmandu' },
    address: { type: String, trim: true, default: '', maxlength: 200 },
    type: { type: String, enum: SPOT_TYPES, default: 'public' },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      /** [lng, lat] */
      coordinates: { type: [Number], required: true },
    },
    /** Free text, e.g. "10 AM – 9 PM"; empty with open24h false means not set. */
    hours: { type: String, trim: true, default: '', maxlength: 80 },
    open24h: { type: Boolean, default: false },
    /** Admin's own 1–5 rating; the starting point before user feedback. */
    adminRating: { type: Number, min: 1, max: 5, default: 4 },
    votes: {
      safe: { type: Number, default: 0 },
      unsafe: { type: Number, default: 0 },
    },
    /** Unsafe answers since an admin last reviewed the spot. */
    unsafeSinceReview: { type: Number, default: 0 },
    /** 0–100, from adminRating and user feedback (utils/meetupSpots). */
    safetyScore: { type: Number, default: 80, index: true },
    needsReview: { type: Boolean, default: false, index: true },
    reviewedAt: { type: Date, default: null },
    /** Flagged spots are hidden from the picker; shared cards show a warning. */
    flagged: { type: Boolean, default: false, index: true },
    flagReason: { type: String, trim: true, default: '', maxlength: 300 },
    flaggedAt: { type: Date, default: null },
    flaggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** An admin checked the pin on the map. Built-in seeds start unchecked; their coordinates are approximate. */
    pinVerified: { type: Boolean, default: false, index: true },
    pinVerifiedAt: { type: Date, default: null },
    pinVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['active', 'hidden'], default: 'active', index: true },
    timesShared: { type: Number, default: 0 },
    /** Set on spots from the built-in seed list so re-seeding never duplicates them. */
    seedKey: { type: String, default: undefined, unique: true, sparse: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

meetupSpotSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('MeetupSpot', meetupSpotSchema);
module.exports.SPOT_TYPES = SPOT_TYPES;
module.exports.DISTRICTS = DISTRICTS;
