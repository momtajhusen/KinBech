const mongoose = require('mongoose');

/**
 * One new listing matched to one user's interests. The unique (user, listing) pair means a
 * listing is never alerted twice to the same person. `lead` marks the alert a push was sent for;
 * the rest of its group rode along in the same push ("3 new Shirts near you").
 */
const interestAlertSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    category: { type: String, default: '' },
    score: { type: Number, default: 0 },
    distanceKm: { type: Number, default: null },
    status: {
      type: String,
      enum: ['queued', 'sent', 'skipped', 'expired'],
      default: 'queued',
    },
    reason: { type: String, default: '' },
    lead: { type: Boolean, default: false },
    groupSize: { type: Number, default: 1 },
    pushedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'interest_alerts' }
);

interestAlertSchema.index({ user: 1, listing: 1 }, { unique: true });
interestAlertSchema.index({ status: 1, createdAt: 1 });
interestAlertSchema.index({ user: 1, lead: 1, pushedAt: -1 });
interestAlertSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });

module.exports = mongoose.model('InterestAlert', interestAlertSchema);
