const crypto = require('crypto');
const Listing = require('../models/Listing');
const { getStorefrontBaseUrl } = require('./storefront');

const ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789';

function makeShareCode() {
  const bytes = crypto.randomBytes(7);
  let code = '';
  for (let i = 0; i < 7; i += 1) code += ALPHABET[bytes[i] % ALPHABET.length];
  return code;
}

async function ensureShareCode(listing) {
  if (listing.shareCode) return listing.shareCode;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const shareCode = makeShareCode();
    try {
      const updated = await Listing.findOneAndUpdate(
        { _id: listing._id, $or: [{ shareCode: '' }, { shareCode: { $exists: false } }, { shareCode: null }] },
        { $set: { shareCode } },
        { new: true }
      );
      if (updated?.shareCode) {
        listing.shareCode = updated.shareCode;
        return updated.shareCode;
      }
      const fresh = await Listing.findById(listing._id).select('shareCode').lean();
      if (fresh?.shareCode) {
        listing.shareCode = fresh.shareCode;
        return fresh.shareCode;
      }
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
  }
  const err = new Error('Could not create a share link');
  err.status = 500;
  throw err;
}

function shareUrls(listing) {
  const site = getStorefrontBaseUrl();
  const id = String(listing._id);
  const code = listing.shareCode || '';
  return {
    code,
    url: code ? `${site}/s/${code}` : `${site}/listing/${id}`,
    pageUrl: `${site}/listing/${id}`,
  };
}

module.exports = { ensureShareCode, shareUrls };
