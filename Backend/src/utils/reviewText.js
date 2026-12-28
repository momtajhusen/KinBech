const crypto = require('crypto');

const DUPLICATE_REVIEW = {
  message: 'You have already submitted this review.',
  code: 'DUPLICATE_REVIEW',
};

/** Same wording with different case, spacing, or end punctuation counts as one review. */
function normalizeReviewText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.!?।,]+$/u, '');
}

function reviewTextKey(value) {
  const normalized = normalizeReviewText(value);
  return normalized ? crypto.createHash('sha256').update(normalized).digest('hex') : '';
}

function isDuplicateReviewKey(error) {
  return error?.code === 11000 && Boolean(error.keyPattern?.reviewKey || error.keyValue?.reviewKey);
}

module.exports = { DUPLICATE_REVIEW, normalizeReviewText, reviewTextKey, isDuplicateReviewKey };
