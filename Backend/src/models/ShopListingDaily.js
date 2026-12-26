const mongoose = require('mongoose');

const shopListingDailySchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true, index: true },
    date: { type: Date, required: true },
    views: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: 'shop_listing_daily' },
);

shopListingDailySchema.index({ shop: 1, listing: 1, date: 1 }, { unique: true });
shopListingDailySchema.index({ shop: 1, date: 1 });

module.exports = mongoose.model('ShopListingDaily', shopListingDailySchema);
