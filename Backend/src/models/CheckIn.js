const mongoose = require('mongoose');

/**
 * One QR scan at a shop. `credited` rows are the reward ledger and count toward the weekly limits;
 * `rejected` rows keep blocked attempts (too far, limits, mocked GPS) for admin stats.
 */
const checkInSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    installId: { type: String, default: '' },
    scannedAt: { type: Date, default: Date.now },
    location: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      accuracy: { type: Number, default: null },
    },
    distanceMeters: { type: Number, default: null },
    status: { type: String, enum: ['credited', 'rejected'], required: true },
    reason: {
      type: String,
      enum: ['', 'too_far', 'weekly_limit', 'device_limit', 'daily_cap', 'mocked'],
      default: '',
    },
    rewardType: { type: String, enum: ['', 'wallet', 'boost'], default: '' },
    creditGiven: { type: Number, default: 0 },
    boostCredits: { type: Number, default: 0 },
  },
  { timestamps: true }
);

checkInSchema.index({ shop: 1, buyer: 1, status: 1, scannedAt: -1 });
checkInSchema.index({ shop: 1, installId: 1, status: 1, scannedAt: -1 });
checkInSchema.index({ buyer: 1, status: 1, scannedAt: -1 });
checkInSchema.index({ shop: 1, status: 1, scannedAt: -1 });
checkInSchema.index({ status: 1, scannedAt: -1 });

module.exports = mongoose.model('CheckIn', checkInSchema);
