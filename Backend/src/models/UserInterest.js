const mongoose = require('mongoose');

const priceBandSchema = new mongoose.Schema(
  {
    logSum: { type: Number, default: 0 },
    weight: { type: Number, default: 0 },
  },
  { _id: false }
);

/** What a buyer keeps opening, saving, searching and chatting about. Scores decay over time. */
const userInterestSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    categories: { type: Map, of: Number, default: {} },
    terms: { type: Map, of: Number, default: {} },
    priceBands: { type: Map, of: priceBandSchema, default: {} },
    decayedAt: { type: Date, default: Date.now },
    /** Where the user last browsed from, and the radius they usually search; used for new-listing alerts. */
    location: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      at: { type: Date, default: null },
    },
    radiusKm: { type: Number, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('UserInterest', userInterestSchema);
