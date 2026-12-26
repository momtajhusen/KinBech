const mongoose = require('mongoose');

const geoSchema = {
  lat: { type: Number, default: null },
  lng: { type: Number, default: null },
  accuracy: { type: Number, default: null },
};

const stepSchema = {
  _id: false,
  key: { type: String, required: true },
  done: { type: Boolean, default: false },
  doneAt: { type: Date, default: null },
  photoUrl: { type: String, default: '' },
  note: { type: String, default: '' },
};

/** One field visit. Repeat visits to the same shop are separate rows. */
const shopVisitSchema = new mongoose.Schema(
  {
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    target: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketTarget', default: null, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
    shopkeeperName: { type: String, trim: true, default: '' },
    shopkeeperPhone: { type: String, trim: true, default: '' },
    consent: { type: Boolean, default: false },
    startedAt: { type: Date, default: Date.now },
    startGeo: geoSchema,
    endedAt: { type: Date, default: null },
    endGeo: geoSchema,
    steps: { type: [stepSchema], default: [] },
    interest: { type: String, enum: ['', 'hot', 'warm', 'cold'], default: '' },
    techComfort: { type: String, enum: ['', 'easy', 'needs_help', 'cannot'], default: '' },
    objections: { type: [String], default: [] },
    firstReaction: { type: String, trim: true, default: '', maxlength: 200 },
    agentNote: { type: String, trim: true, default: '', maxlength: 400 },
    nextVisitAt: { type: Date, default: null, index: true },
    outcome: { type: String, enum: ['', 'onboarded', 'refused', 'not_interested'], default: '' },
    status: { type: String, enum: ['draft', 'submitted'], default: 'draft', index: true },
    photos: { type: [String], default: [] },
    itemCount: { type: Number, default: 0 },
    gpsFar: { type: Boolean, default: false },
    gpsDistanceM: { type: Number, default: null },
    clientId: { type: String, trim: true, default: '', index: true },
    incompleteReminderAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'shop_visits' }
);

shopVisitSchema.index({ agent: 1, status: 1, startedAt: -1 });
shopVisitSchema.index({ agent: 1, clientId: 1 });

module.exports = mongoose.model('ShopVisit', shopVisitSchema);
