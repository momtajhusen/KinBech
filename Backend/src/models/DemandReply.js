const mongoose = require('mongoose');

const demandReplySchema = new mongoose.Schema(
  {
    match: { type: mongoose.Schema.Types.ObjectId, ref: 'DemandMatch', required: true, unique: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'DemandEvent', required: true, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    /** Kept so the reply can reach the buyer. Never returned to the store. */
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: true, collection: 'demand_replies' }
);

module.exports = mongoose.model('DemandReply', demandReplySchema);
