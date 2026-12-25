/**
 * Memory-only stale-while-revalidate layer for GET requests.
 *
 * - Last good response per path, so a screen can paint it the moment it opens.
 * - Same GET already on the wire: callers share that request instead of firing another.
 * - `withCached(onHit, call)`: while `call` starts its requests, any path with a stored response
 *   hands it to `onHit` synchronously; the real network answer still comes back from `call`,
 *   so the screen always ends on fresh data.
 * Lives only for this app session; sign-out clears it.
 */
const MAX_ENTRIES = 150;
const store = new Map();
const inflight = new Map();
let hitListener = null;

export function cacheKeyFor(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  return method === 'GET' ? String(path) : null;
}

export function peekCached(key) {
  return key ? store.get(key) || null : null;
}

export function storeCached(key, data) {
  if (!key || data == null) return;
  store.delete(key);
  store.set(key, { data, at: Date.now() });
  if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value);
}

const NO_INVALIDATE = /^\/(?:v1\/)?auth\/(?:presence|logout)/;

function segments(path) {
  return String(path).split('?')[0].split('/').filter(Boolean);
}

/**
 * After a write, drop cached reads of that resource and its collection: `PATCH /listings/abc`
 * clears `/listings/abc...` and `/listings?...`, not `/listings/xyz`.
 */
export function invalidateFor(path) {
  if (NO_INVALIDATE.test(String(path))) return;
  const [root, id] = segments(path);
  if (!root) return;
  for (const key of [...store.keys()]) {
    const [kRoot, kId] = segments(key);
    if (kRoot === root && (!id || !kId || kId === id)) store.delete(key);
  }
}

export function clearMemoryCache() {
  store.clear();
  inflight.clear();
}

/** Shares one network promise between identical GETs that overlap in time. */
export function dedupe(key, run) {
  if (!key) return run();
  const running = inflight.get(key);
  if (running) return running;
  const promise = run().finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

export function notifyCachedHit(key) {
  if (!hitListener) return;
  const hit = peekCached(key);
  if (hit) hitListener({ data: hit.data, error: null, fromCache: true, cachedAt: hit.at });
}

/**
 * Runs `call` (a function that starts api requests). Each request with a stored response calls
 * `onHit(result)` right away, before the network answers; the returned promise is the fresh result.
 */
export function withCached(onHit, call) {
  const prev = hitListener;
  hitListener = onHit;
  try {
    return call();
  } finally {
    hitListener = prev;
  }
}

/**
 * Starts every call at once (a `null` call means "nothing to load" and answers `{ data: null }`).
 * When all of them have a stored response, `apply(results, true)` runs right away with those; then
 * `apply(results, false)` runs with the network answers. A call that fails on the network keeps its
 * stored response instead of blanking the screen.
 */
export async function cachedThenFresh(calls, apply) {
  const hits = new Array(calls.length);
  const pending = calls.map((call, i) => {
    if (!call) {
      hits[i] = { data: null, error: null };
      return Promise.resolve(hits[i]);
    }
    return withCached((hit) => {
      hits[i] = hit;
    }, call);
  });
  const showedCache = hits.filter(Boolean).length === calls.length;
  if (showedCache) apply(hits, true);
  const fresh = await Promise.all(pending);
  if (fresh.some((r) => r?.aborted)) return;
  apply(fresh.map((r, i) => (r?.error && hits[i] ? hits[i] : r)), false);
}

/** Starts a GET in the background (e.g. on tap, before the next screen mounts). */
export function prefetch(call) {
  try {
    Promise.resolve(call()).catch(() => {});
  } catch {
    /* prefetch is best effort */
  }
}
