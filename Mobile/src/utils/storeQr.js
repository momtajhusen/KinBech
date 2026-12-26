const OBJECT_ID = '[a-f0-9]{24}';
const STORE_PATH = new RegExp(`(?:^|[/?#])(?:seller|shop)/?(${OBJECT_ID})(?:[/?#]|$)`, 'i');
const CHECKIN_PATH = new RegExp(`checkin/(${OBJECT_ID})`, 'i');

function hostOf(value) {
  try {
    return new URL(value).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function isKinBechHost(host) {
  if (!host) return false;
  return (
    host === 'kinbech.codersalpha.com' ||
    host.endsWith('.kinbech.codersalpha.com') ||
    host === 'kinbech.app' ||
    host.endsWith('.kinbech.app') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  );
}

/**
 * Reads a shop id from a storefront QR: https://kinbech…/seller/<id>, /shop/<id>,
 * kinbech://seller/<id>, or a bare 24-char id. Check-in codes stay out of this scanner.
 */
export function parseStoreQr(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (CHECKIN_PATH.test(value)) return { kind: 'checkin' };

  if (new RegExp(`^${OBJECT_ID}$`, 'i').test(value)) {
    return { kind: 'shop', shopId: value.toLowerCase() };
  }

  const scheme = value.match(new RegExp(`^kinbech://(?:seller|shop)/(${OBJECT_ID})`, 'i'));
  if (scheme) return { kind: 'shop', shopId: scheme[1].toLowerCase() };

  const looksLikeUrl = /^https?:\/\//i.test(value) || value.startsWith('/');
  if (looksLikeUrl) {
    const host = hostOf(value.startsWith('/') ? `https://kinbech.codersalpha.com${value}` : value);
    if (host && !isKinBechHost(host) && !value.startsWith('/')) return null;
    const match = value.match(STORE_PATH);
    if (match) return { kind: 'shop', shopId: match[1].toLowerCase() };
  }

  const loose = value.match(STORE_PATH);
  if (loose) return { kind: 'shop', shopId: loose[1].toLowerCase() };
  return null;
}
