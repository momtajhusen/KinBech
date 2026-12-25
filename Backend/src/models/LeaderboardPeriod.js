const mongoose = require('mongoose');

const rowSchema = new mongoose.Schema(
  {
    rank: Number,
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    name: String,
    avatarUrl: String,
    shopName: String,
    sales: Number,
    revenue: Number,
    rating: Number,
    ratingCount: Number,
    purchases: Number,
    reviews: Number,
  },
  { _id: false }
);

const winnerSchema = new mongoose.Schema(
  {
    board: { type: String, enum: ['sellers', 'buyers'] },
    rank: Number,
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    metric: String,
    value: Number,
    credits: Number,
    credited: { type: Boolean, default: false },
    notified: { type: Boolean, default: false },
  },
  { _id: false }
);

/** A closed month: frozen top lists and the winners paid at the monthly reset. */
const leaderboardPeriodSchema = new mongoose.Schema(
  {
    period: { type: String, required: true },
    status: { type: String, enum: ['processing', 'done'], default: 'processing' },
    startedAt: { type: Date, default: Date.now },
    finalizedAt: { type: Date, default: null },
    trigger: { type: String, enum: ['auto', 'admin'], default: 'auto' },
    sellerMetric: String,
    buyerMetric: String,
    sellers: [rowSchema],
    buyers: [rowSchema],
    winners: [winnerSchema],
  },
  { timestamps: true }
);

leaderboardPeriodSchema.index({ period: 1 }, { unique: true });

module.exports = mongoose.model('LeaderboardPeriod', leaderboardPeriodSchema);
