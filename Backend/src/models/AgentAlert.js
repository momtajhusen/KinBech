const mongoose = require('mongoose');

/** Stored supervision alert, such as a visit that started outside the assigned area. */
const agentAlertSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['geofence'], default: 'geofence', index: true },
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    visit: { type: mongoose.Schema.Types.ObjectId, ref: 'ShopVisit', default: null, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null },
    target: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketTarget', default: null },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    distanceM: { type: Number, default: null },
    area: { type: String, default: '' },
    status: { type: String, enum: ['open', 'acknowledged'], default: 'open', index: true },
  },
  { timestamps: true, collection: 'agent_alerts' }
);

agentAlertSchema.index({ visit: 1, type: 1 });
agentAlertSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AgentAlert', agentAlertSchema);
