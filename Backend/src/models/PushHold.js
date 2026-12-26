const mongoose = require('mongoose');

const pushHoldSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sendAfter: { type: Date, required: true, index: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true, collection: 'push_holds' }
);

module.exports = mongoose.model('PushHold', pushHoldSchema);
