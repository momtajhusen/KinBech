const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    chat: { type: mongoose.Schema.Types.ObjectId, ref: 'Chat', required: true, index: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['text', 'call', 'voice', 'offer', 'spot'], default: 'text' },
    /** Safe meetup spot shared in chat; a copy so the card still shows if the spot is later edited or removed. */
    spot: {
      id: { type: String, default: undefined },
      name: { type: String, default: undefined },
      area: { type: String, default: undefined },
      address: { type: String, default: undefined },
      lat: { type: Number, default: undefined },
      lng: { type: Number, default: undefined },
    },
    /** Deal room step; `text` keeps an English copy for previews and pushes. */
    offer: {
      action: { type: String, enum: ['offer', 'counter', 'accept', 'reject'] },
      amount: { type: Number, default: 0 },
      by: { type: String, enum: ['buyer', 'seller'] },
    },
    audio: {
      url: { type: String, default: '' },
      durationSec: { type: Number, default: 0, min: 0 },
    },
    call: {
      status: {
        type: String,
        enum: ['answered', 'missed', 'rejected', 'cancelled'],
      },
      durationSec: { type: Number, default: 0, min: 0 },
    },
    editedAt: { type: Date, default: null },
    viewedAt: { type: Date, default: null },
    deletedForEveryone: { type: Boolean, default: false },
    deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    replyTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    /** 'scam_words' = advance payment / off-platform / OTP ask; both sides see a warning. */
    safetyFlag: { type: String, default: '' },
    /** Admin scam-monitor decision on a flagged message. */
    safetyReview: {
      status: { type: String, enum: ['', 'dismissed', 'actioned'], default: '' },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      at: { type: Date, default: null },
      note: { type: String, trim: true, default: '' },
    },
  },
  { timestamps: true }
);

messageSchema.index({ chat: 1, createdAt: -1 });
messageSchema.index({ safetyFlag: 1, createdAt: -1 }, { partialFilterExpression: { safetyFlag: { $gt: '' } } });

module.exports = mongoose.model('Message', messageSchema);
