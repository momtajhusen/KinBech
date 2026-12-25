import i18n from 'i18next';

/**
 * The server answers in English. Common messages, the app's own network errors and generic failures
 * are shown in the app language; any other server message stays as sent, because it is more specific
 * than a generic line and some screens match on its wording (prohibited items, declined calls).
 */
const KNOWN = {
  'Shop not found': 'shopNotFound',
  'Showroom not found': 'shopNotFound',
  'User not found': 'userNotFound',
  'Seller not found': 'userNotFound',
  'Listing not found': 'listingNotFound',
  'Chat not found': 'chatNotFound',
  'Message not found': 'notFound',
  'Notification not found': 'notFound',
  'Meetup spot not found': 'spotNotFound',
  'That meetup spot is no longer available': 'spotNotFound',
  'Your session has expired. Please log in again.': 'sessionExpired',
  'Sign-in timed out. Please enter your password again.': 'sessionExpired',
  'That code is not correct. Try the latest code from your app.': 'wrongCode',
  'Please enter a valid 10-digit phone number': 'invalidPhone',
  'Please enter your name to continue': 'nameRequired',
  'This plan is no longer available': 'planUnavailable',
  'This listing is already featured': 'alreadyFeatured',
  'You already used a referral code': 'referralUsed',
  'Unsupported format. Please upload a JPG, PNG or WebP image.': 'imageFormat',
  'Please choose an image to upload': 'imageRequired',
  'Voice search limit reached for today. Please type to search.': 'voiceLimit',
  'Message text is required': 'messageRequired',
  'Too many requests': 'tooMany',
  'Not found': 'notFound',
  'Request failed': 'requestFailed',
  'Request timeout': 'timeout',
  'Network request failed': 'network',
};

export function apiErrorText(message, status) {
  const raw = String(message || '').trim();
  const key = KNOWN[raw] || (status >= 500 ? 'server' : status === 429 ? 'tooMany' : !raw ? 'requestFailed' : null);
  if (!key) return raw;
  return i18n.t(`apiErrors.${key}`, { defaultValue: raw || i18n.t('apiErrors.requestFailed') });
}
