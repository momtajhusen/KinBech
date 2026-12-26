const mongoose = require('mongoose');

const demandEventSchema = new mongoose.Schema(
  {
    /** Kept on the server for the 24-hour repeat check. Never sent to stores. */
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    query: { type: String, required: true, trim: true },
    queryKey: { type: String, required: true, trim: true, index: true },
    category: { type: String, default: '', trim: true, index: true },
    /** Rounded to about 1 km. Exact buyer coordinates are not stored. */
    approxLat: { type: Number, default: null },
    approxLng: { type: Number, default: null },
  },
  { timestamps: true, collection: 'demand_events' }
);

demandEventSchema.index({ buyer: 1, queryKey: 1, createdAt: -1 });
demandEventSchema.index({ createdAt: -1 });

module.exports = mongoose.model('DemandEvent', demandEventSchema);
