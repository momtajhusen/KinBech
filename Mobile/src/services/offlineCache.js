import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Last good response for a few read-only GETs (feed, category pages, wishlist) so they still show
 * when the phone is offline. Android caps AsyncStorage at ~6 MB, so only MAX_ENTRIES responses are
 * kept, oldest dropped first.
 */
const PREFIX = 'kb_offline:';
const INDEX_KEY = 'kb_offline_index';
const MAX_ENTRIES = 20;
const MAX_LISTINGS_PER_ENTRY = 60;

const CACHEABLE = [
  { re: /^\/listings(\?|$)/, user: false },
  { re: /^\/listings\/category-counts(\?|$)/, user: false },
  { re: /^\/categories(\?|$)/, user: false },
  { re: /^\/wishlist(\?|$)/, user: true },
];

let index = null;
let indexWrite = Promise.resolve();

async function readIndex() {
  if (index) return index;
  try {
    index = JSON.parse((await AsyncStorage.getItem(INDEX_KEY)) || '[]');
    if (!Array.isArray(index)) index = [];
  } catch {
    index = [];
  }
  return index;
}

function saveIndex() {
  const snapshot = JSON.stringify(index || []);
  indexWrite = indexWrite.then(() => AsyncStorage.setItem(INDEX_KEY, snapshot)).catch(() => {});
  return indexWrite;
}

/** Rounds lat/lng so small GPS drift still hits the same cached page. */
function normalizePath(path) {
  const [base, query = ''] = String(path).split('?');
  if (!query) return base;
  const parts = query
    .split('&')
    .filter(Boolean)
    .map((pair) => {
      const [k, v = ''] = pair.split('=');
      if ((k === 'lat' || k === 'lng') && v !== '' && Number.isFinite(Number(v))) {
        return `${k}=${Number(v).toFixed(2)}`;
      }
      return `${k}=${v}`;
    })
    .sort();
  return `${base}?${parts.join('&')}`;
}

/** Cache key for a request, or null when it should not be cached. */
export function offlineCacheKey(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  if (method !== 'GET') return null;
  const rule = CACHEABLE.find((r) => r.re.test(String(path)));
  if (!rule) return null;
  return `${rule.user ? 'u:' : 'p:'}${normalizePath(path)}`;
}

function trimForStorage(data) {
  if (data && Array.isArray(data.listings) && data.listings.length > MAX_LISTINGS_PER_ENTRY) {
    return { ...data, listings: data.listings.slice(0, MAX_LISTINGS_PER_ENTRY) };
  }
  return data;
}

export async function writeOfflineCache(key, data) {
  if (!key || data == null) return;
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), data: trimForStorage(data) }));
    const list = (await readIndex()).filter((k) => k !== key);
    list.push(key);
    const evicted = list.length > MAX_ENTRIES ? list.splice(0, list.length - MAX_ENTRIES) : [];
    index = list;
    if (evicted.length) await AsyncStorage.multiRemove(evicted.map((k) => PREFIX + k)).catch(() => {});
    await saveIndex();
  } catch {
    /* storage full or unavailable: the app simply has no offline copy */
  }
}

export async function readOfflineCache(key) {
  if (!key) return null;
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(PREFIX + key)) || 'null');
    return parsed?.data != null ? parsed : null;
  } catch {
    return null;
  }
}

/** On sign-out, drop the signed-in user's cached responses (wishlist); `all` clears everything. */
export async function clearOfflineCache({ all = false } = {}) {
  const list = await readIndex();
  const drop = all ? list : list.filter((k) => k.startsWith('u:'));
  if (!drop.length) return;
  index = list.filter((k) => !drop.includes(k));
  await AsyncStorage.multiRemove(drop.map((k) => PREFIX + k)).catch(() => {});
  await saveIndex();
}
