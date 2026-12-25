const mongoose = require('mongoose');

/**
 * One counted sale, purchase or review, written where the app already bumps soldCount / boughtCount /
 * creates a review. Monthly leaderboards aggregate these, so stock items that sell many units count
 * every unit. `ref` makes each event count once.
 */
const leaderboardEventSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['sale', 'purchase', 'review'], required: true },
    /** Seller for a sale, buyer for a purchase, reviewer for a review. */
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    /** Seller who received the review. */
    target: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', default: null },
    amount: { type: Number, default: 0 },
    rating: { type: Number, default: null },
    ref: { type: String, required: true },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

leaderboardEventSchema.index({ ref: 1 }, { unique: true });
leaderboardEventSchema.index({ kind: 1, at: -1, user: 1 });
leaderboardEventSchema.index({ kind: 1, at: -1, target: 1 });
leaderboardEventSchema.index({ listing: 1, kind: 1, at: -1 });

module.exports = mongoose.model('LeaderboardEvent', leaderboardEventSchema);
