const mongoose = require('mongoose');

/**
 * One friend who joined with a referral code. Rewards wait until the friend reaches the
 * milestone in PlatformSettings.referral (first live listing and/or first completed purchase).
 */
const referralSchema = new mongoose.Schema(
  {
    referrer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    invitee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    code: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'completed'], default: 'pending', index: true },
    /** listing | purchase: what the friend did to complete it. */
    milestone: { type: String, default: '' },
    referrerCredits: { type: Number, default: 0 },
    inviteeCredits: { type: Number, default: 0 },
    /** The referrer had hit the monthly cap, so only the friend was rewarded. */
    capped: { type: Boolean, default: false },
    installId: { type: String, default: '', index: true },
    ip: { type: String, default: '' },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'referrals' }
);

referralSchema.index({ referrer: 1, status: 1, completedAt: -1 });
referralSchema.index({ referrer: 1, ip: 1, createdAt: -1 });

module.exports = mongoose.model('Referral', referralSchema);
