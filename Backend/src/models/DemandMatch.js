const mongoose = require('mongoose');

const demandMatchSchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'DemandEvent', required: true, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    color: { type: String, enum: ['green', 'yellow', 'red'], required: true, index: true },
    /** Distance from the rounded buyer point to the shop, in km. */
    distanceKm: { type: Number, required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', default: null },
    itemTitle: { type: String, default: '', trim: true },
    itemPrice: { type: Number, default: null },
    category: { type: String, default: '', trim: true },
  },
  { timestamps: true, collection: 'demand_matches' }
);

demandMatchSchema.index({ event: 1, shop: 1 }, { unique: true });
demandMatchSchema.index({ shop: 1, createdAt: -1 });

module.exports = mongoose.model('DemandMatch', demandMatchSchema);
