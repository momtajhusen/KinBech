const mongoose = require('mongoose');

const shopFollowSchema = new mongoose.Schema(
  {
    follower: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    shop: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shop',
      default: null,
    },
  },
  { timestamps: true }
);

shopFollowSchema.index({ follower: 1, seller: 1 }, { unique: true });

module.exports = mongoose.model('ShopFollow', shopFollowSchema);
