const mongoose = require('mongoose');

/** A badge a user earned. Milestones have period ''; champion badges carry the month ('2026-12'). */
const userBadgeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    badge: { type: mongoose.Schema.Types.ObjectId, ref: 'Badge', required: true },
    key: { type: String, required: true },
    period: { type: String, default: '' },
    rank: { type: Number, default: null },
    value: { type: Number, default: 0 },
    awardedAt: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

userBadgeSchema.index({ user: 1, key: 1, period: 1 }, { unique: true });
userBadgeSchema.index({ user: 1, awardedAt: -1 });

module.exports = mongoose.model('UserBadge', userBadgeSchema);
