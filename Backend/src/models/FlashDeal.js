const mongoose = require('mongoose');

/**
 * A timed price drop on one listing. The listing price switches to `dealPrice` while the
 * deal is active and goes back to `originalPrice` when it ends (utils/flashDeal).
 */
const flashDealSchema = new mongoose.Schema(
  {
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    /** Listing price when scheduled; replaced by the live price when the deal starts. */
    originalPrice: { type: Number, required: true, min: 0 },
    dealPrice: { type: Number, required: true, min: 0 },
    discountType: { type: String, enum: ['percent', 'fixed'], default: 'percent' },
    discountPercent: { type: Number, default: 0, min: 0, max: 95 },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['scheduled', 'active', 'expired', 'cancelled'],
      default: 'scheduled',
    },
    activatedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    endReason: {
      type: String,
      enum: ['', 'time', 'cancelled', 'listing_inactive', 'price_changed', 'missed', 'blocked'],
      default: '',
    },
    stockAtStart: { type: Number, default: null },
    unitsSold: { type: Number, default: 0 },
    revenue: { type: Number, default: 0 },
    alertedCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

flashDealSchema.index(
  { listing: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active_per_listing' }
);
flashDealSchema.index({ listing: 1, startsAt: 1 });
flashDealSchema.index({ status: 1, startsAt: 1 });
flashDealSchema.index({ status: 1, endsAt: 1 });
flashDealSchema.index({ seller: 1, createdAt: -1 });

module.exports = mongoose.model('FlashDeal', flashDealSchema);
