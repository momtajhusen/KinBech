const mongoose = require('mongoose');

const localized = {
  en: { type: String, default: '' },
  ne: { type: String, default: '' },
  hi: { type: String, default: '' },
};

/**
 * Badge definition. Milestone badges (sales / purchases / reviews) are awarded when the user's
 * lifetime count reaches `threshold`; `champion` badges go to monthly top-3 finishers at reset.
 * `{{n}}` in a description is replaced with the threshold.
 */
const badgeSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    audience: { type: String, enum: ['seller', 'buyer'], required: true },
    metric: { type: String, enum: ['sales', 'purchases', 'reviews', 'champion'], required: true },
    threshold: { type: Number, default: 1, min: 1 },
    name: localized,
    description: localized,
    icon: { type: String, default: 'ribbon' },
    color: { type: String, default: '#F59E0B' },
    tier: { type: String, enum: ['bronze', 'silver', 'gold', 'platinum'], default: 'bronze' },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

badgeSchema.index({ key: 1 }, { unique: true });
badgeSchema.index({ metric: 1, active: 1 });

module.exports = mongoose.model('Badge', badgeSchema);
