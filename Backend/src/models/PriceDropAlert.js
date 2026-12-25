const mongoose = require('mongoose');

/** One price-drop push to one user for one listing; the newest row per pair enforces the 24 h limit. */
const priceDropAlertSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    oldPrice: { type: Number, required: true },
    newPrice: { type: Number, required: true },
    status: { type: String, enum: ['sent', 'failed'], default: 'sent' },
    pushedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'price_drop_alerts' }
);

priceDropAlertSchema.index({ user: 1, listing: 1, pushedAt: -1 });
priceDropAlertSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.model('PriceDropAlert', priceDropAlertSchema);
