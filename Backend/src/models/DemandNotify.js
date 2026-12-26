const mongoose = require('mongoose');

const demandNotifySchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'DemandEvent', required: true, index: true },
  },
  { timestamps: true, collection: 'demand_notifies' }
);

demandNotifySchema.index({ shop: 1, createdAt: -1 });

module.exports = mongoose.model('DemandNotify', demandNotifySchema);
