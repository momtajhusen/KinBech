const mongoose = require('mongoose');

/** Review text a user took from the About section to the Play Store. */
const appReviewSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true, maxLength: 500 },
    reviewKey: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
  },
  { timestamps: true, collection: 'app_reviews' }
);

// The same text stays blocked even when the rating changes.
appReviewSchema.index({ user: 1, reviewKey: 1 }, { unique: true });

module.exports = mongoose.model('AppReview', appReviewSchema);
