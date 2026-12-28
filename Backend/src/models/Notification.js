const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    type: { type: String, enum: ['listing', 'chat', 'call', 'system', 'promotion', 'broadcast'], default: 'system' },
    title: { type: String, required: true },
    body: { type: String },
    message: { type: String }, // Alternative to body for broadcast notifications
    icon: { type: String, default: 'notifications-outline' },
    iconBg: { type: String, default: 'iconBackground' },
    unread: { type: Boolean, default: true },
    route: { type: String },
    params: { type: Object },
    tab: { type: String },
    relatedListing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing' },
    relatedChat: { type: mongoose.Schema.Types.ObjectId, ref: 'Chat' },
    // Set once FCM accepted the push; the app's poller skips these so the alert is not shown twice.
    pushedAt: { type: Date, default: null },
    // Broadcast notification fields
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    audience: { type: String, enum: ['all', 'buyers', 'individual_sellers', 'shop_sellers', 'specific_city'], default: 'all' },
    deliveryMethod: { type: String, enum: ['push', 'banner', 'both'], default: 'both' },
    broadcastStatus: { type: String, enum: ['draft', 'sent'], default: 'sent' },
    city: { type: String, default: '', trim: true },
  },
  { timestamps: true, collection: 'notifications' }
);

// Make body required only for non-broadcast notifications
notificationSchema.pre('save', function(next) {
  if (this.type !== 'broadcast' && !this.body) {
    this.body = this.message || '';
  }
  next();
});

// Wait briefly so a push sent alongside has marked pushedAt before the app checks.
function announce(docs) {
  // eslint-disable-next-line global-require
  const { emitToUsers, hasUserSocket } = require('../utils/realtime');
  const users = [...new Set(docs.map((doc) => String(doc?.user || '')).filter(Boolean))].filter(hasUserSocket);
  if (!users.length) return;
  setTimeout(() => emitToUsers(users, 'notification:new'), 2500).unref();
}

notificationSchema.pre('save', function markNew(next) {
  this.$locals.wasNew = this.isNew;
  next();
});
notificationSchema.post('save', (doc) => {
  if (doc.$locals.wasNew) announce([doc]);
});
notificationSchema.post('insertMany', (docs) => announce(Array.isArray(docs) ? docs : [docs]));

module.exports = mongoose.model('Notification', notificationSchema);