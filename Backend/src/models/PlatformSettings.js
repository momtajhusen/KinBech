const mongoose = require('mongoose');

const platformSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'platform', unique: true },
    listingExpiryDays: { type: Number, default: 0, min: 0 },
    minListingPrice: { type: Number, default: 0, min: 0 },
    defaultCurrency: { type: String, default: 'NPR', trim: true },
    supportEmail: { type: String, default: 'support@kinbech.com', trim: true },
    /** New listings per seller per rolling 24 hours, by seller type. 0 = no limit. */
    individualDailyListings: { type: Number, default: 0, min: 0 },
    shopDailyListings: { type: Number, default: 0, min: 0 },
    /** Where sellers send plan payments: { esewa, khalti, ime, bank, note }. */
    subscriptionPayment: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Texts on the app's Plans screen; missing keys fall back to SCREEN_DEFAULTS in subscriptionController. */
    subscriptionScreen: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Trust / auto-hide thresholds; missing keys fall back to utils/listingTrust DEFAULT_TRUST. */
    trust: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** New-listing interest alerts; missing keys fall back to DEFAULTS in utils/interestAlerts. */
    interestAlerts: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Referral rewards and limits; missing keys fall back to REFERRAL_DEFAULTS in utils/referral. */
    referral: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Paid boost prices per tier; missing keys fall back to BOOST_TIERS in utils/platformSettings. */
    boostPlans: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** QR check-in rewards; missing keys fall back to CHECKIN_DEFAULTS in utils/checkIn. */
    checkIn: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Monthly leaderboard + rewards; missing keys fall back to LEADERBOARD_DEFAULTS in utils/leaderboard. */
    leaderboard: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Field-agent onboarding: { enabled, minItems, gpsFlagMeters }. Missing keys fall back in utils/fieldAgents. */
    fieldAgents: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** WhatsApp status poster: { enabled, itemCount }. Missing keys fall back in platformSettings. */
    statusPoster: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Live demand board: { enabled, radiusKm, notifyCount, cooldownMinutes, dailyLimit }. Default off. */
    liveDemand: { type: mongoose.Schema.Types.Mixed, default: {} },
    /** Push anti-spam and data-message rules. Default off. */
    pushRules: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: 'platform_settings' }
);

module.exports = mongoose.model('PlatformSettings', platformSettingsSchema);
