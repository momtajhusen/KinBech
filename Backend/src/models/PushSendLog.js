const mongoose = require('mongoose');

const pushSendLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, required: true, index: true },
    pushClass: { type: String, enum: ['essential', 'light'], required: true },
    itemKey: { type: String, default: '', index: true },
    notification: { type: mongoose.Schema.Types.ObjectId, ref: 'Notification', default: null },
    title: { type: String, default: '' },
    sent: { type: Boolean, default: false },
    held: { type: Boolean, default: false },
    collapsed: { type: Boolean, default: false },
    reason: { type: String, default: '' },
    openedAt: { type: Date, default: null },
    muted: { type: Boolean, default: false },
    groupCount: { type: Number, default: 1 },
  },
  { timestamps: true, collection: 'push_send_logs' }
);

pushSendLogSchema.index({ user: 1, createdAt: -1 });
pushSendLogSchema.index({ kind: 1, createdAt: -1 });

module.exports = mongoose.model('PushSendLog', pushSendLogSchema);
