const mongoose = require('mongoose');

/** History of custom push notifications a super admin sent from Admin → Push notifications. */
const sentNotificationSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    imageUrl: { type: String, default: '' },
    notificationType: {
      type: String,
      enum: ['general', 'promotional', 'personal', 'update', 'alert'],
      default: 'general',
    },
    targetType: {
      type: String,
      enum: ['user', 'all', 'buyers', 'sellers', 'shops'],
      required: true,
    },
    targetUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    targetLabel: { type: String, default: '' },
    recipients: { type: Number, default: 0 },
    withToken: { type: Number, default: 0 },
    delivered: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    status: { type: String, enum: ['sent', 'partial', 'failed'], default: 'sent' },
    error: { type: String, default: '' },
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sentAt: { type: Date, default: Date.now, index: true },
  },
  { collection: 'sent_notifications' }
);

module.exports = mongoose.model('SentNotification', sentNotificationSchema);
