const mongoose = require('mongoose');

/** One visit photo waiting for Super Admin quality review. */
const agentPhotoReviewSchema = new mongoose.Schema(
  {
    visit: { type: mongoose.Schema.Types.ObjectId, ref: 'ShopVisit', required: true, index: true },
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null },
    stepKey: { type: String, required: true },
    photoUrl: { type: String, required: true },
    status: { type: String, enum: ['pending', 'approved', 'flagged'], default: 'pending', index: true },
    note: { type: String, trim: true, default: '', maxlength: 400 },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'agent_photo_reviews' }
);

agentPhotoReviewSchema.index({ visit: 1, stepKey: 1 }, { unique: true });
agentPhotoReviewSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('AgentPhotoReview', agentPhotoReviewSchema);
