const mongoose = require('mongoose');

const TARGET_STATUSES = ['planned', 'assigned', 'visited', 'onboarded', 'refused', 'not_interested'];

/** Optional market-plan shop. Unassigned targets can be claimed by any active agent. */
const marketTargetSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, required: true, index: true },
    area: { type: String, trim: true, default: '', index: true },
    phone: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, default: '', maxlength: 400 },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    status: { type: String, enum: TARGET_STATUSES, default: 'planned', index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    walkIn: { type: Boolean, default: false },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
  },
  { timestamps: true, collection: 'market_targets' }
);

marketTargetSchema.index({ assignedTo: 1, status: 1 });
marketTargetSchema.index({ category: 1, status: 1 });

module.exports = mongoose.model('MarketTarget', marketTargetSchema);
module.exports.TARGET_STATUSES = TARGET_STATUSES;
