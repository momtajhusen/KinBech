const mongoose = require('mongoose');

const EVENT_TYPES = [
  'target_created',
  'assigned',
  'visit_started',
  'step_done',
  'visit_submitted',
  'shop_complete',
  'day7_check',
  'day14_check',
  'followup_due',
  'incomplete_reminder',
];

/** One line of a shop's onboarding story. Agent and Super Admin both read this timeline. */
const onboardingEventSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', default: null, index: true },
    target: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketTarget', default: null, index: true },
    visit: { type: mongoose.Schema.Types.ObjectId, ref: 'ShopVisit', default: null, index: true },
    type: { type: String, enum: EVENT_TYPES, required: true, index: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, default: '' },
    at: { type: Date, default: Date.now, index: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: 'onboarding_events' }
);

onboardingEventSchema.index({ shop: 1, at: 1 });
onboardingEventSchema.index({ target: 1, at: 1 });

module.exports = mongoose.model('OnboardingEvent', onboardingEventSchema);
module.exports.EVENT_TYPES = EVENT_TYPES;
