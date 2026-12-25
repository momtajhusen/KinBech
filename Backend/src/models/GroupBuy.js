const mongoose = require('mongoose');

const participantSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    qty: { type: Number, default: 1, min: 1 },
    joinedAt: { type: Date, default: Date.now },
    leftAt: { type: Date, default: null },
  },
  { _id: false }
);

/**
 * A group buy is a commitment to buy at a lower price once enough units are pledged.
 * No money moves here; buyers pay through the deal room or eSewa after it locks.
 */
const groupBuySchema = new mongoose.Schema(
  {
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    initiator: { type: String, enum: ['seller', 'buyer'], required: true },
    targetQty: { type: Number, required: true, min: 2 },
    /** Units pledged by participants who have not left. */
    joinedCount: { type: Number, default: 0, min: 0 },
    originalPrice: { type: Number, required: true, min: 0 },
    groupPrice: { type: Number, required: true, min: 0 },
    discountType: { type: String, enum: ['percent', 'fixed'], default: 'percent' },
    discountPercent: { type: Number, default: 0, min: 0, max: 90 },
    startsAt: { type: Date, default: Date.now },
    endsAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['forming', 'locked', 'expired', 'cancelled'],
      default: 'forming',
      index: true,
    },
    participants: { type: [participantSchema], default: [] },
    lockedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** Interest-matched users told about this group buy. */
    alertedCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

groupBuySchema.index({ listing: 1, createdAt: -1 });
groupBuySchema.index(
  { listing: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'forming' }, name: 'one_forming_per_listing' }
);
groupBuySchema.index({ status: 1, endsAt: 1 });
groupBuySchema.index({ seller: 1, createdAt: -1 });
groupBuySchema.index({ 'participants.user': 1 });

module.exports = mongoose.model('GroupBuy', groupBuySchema);
