const mongoose = require('mongoose');

const SPOT_ISSUES = ['', 'unsafe_area', 'poor_lighting', 'closed', 'hard_to_find', 'harassment', 'other'];

/** One "was this location safe?" answer per person per chat. */
const meetupSpotFeedbackSchema = new mongoose.Schema(
  {
    spot: { type: mongoose.Schema.Types.ObjectId, ref: 'MeetupSpot', required: true, index: true },
    chat: { type: mongoose.Schema.Types.ObjectId, ref: 'Chat', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['buyer', 'seller'], default: 'buyer' },
    safe: { type: Boolean, required: true },
    issue: { type: String, enum: SPOT_ISSUES, default: '' },
    note: { type: String, trim: true, default: '', maxlength: 300 },
  },
  { timestamps: true }
);

meetupSpotFeedbackSchema.index({ chat: 1, user: 1 }, { unique: true });

module.exports = mongoose.model('MeetupSpotFeedback', meetupSpotFeedbackSchema);
module.exports.SPOT_ISSUES = SPOT_ISSUES;
