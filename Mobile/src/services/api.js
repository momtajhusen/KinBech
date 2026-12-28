import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n from 'i18next';
import { apiErrorText } from '../utils/apiErrorText';
import { getApiBaseUrlCandidates } from '../config/apiUrl';
import { reportMobileError } from '../utils/errorReporting';
import { readRefreshToken, readToken, writeRefreshToken, writeToken } from './tokenStorage';
import { isOnline, setConnectivityProbe, setOnline } from './connectivity';
import { offlineCacheKey, readOfflineCache, writeOfflineCache } from './offlineCache';
import { cacheKeyFor, dedupe, invalidateFor, notifyCachedHit, storeCached } from './swrCache';

// OkHttp rejects non-ASCII header values.
function headerSafe(value, max = 80) {
  return String(value || '').replace(/[^\x20-\x7E]/g, '').trim().slice(0, max);
}

const DEVICE_HEADERS = (() => {
  const pc = Platform.constants || {};
  const androidName = [pc.Brand, pc.Model].filter(Boolean).join(' ');
  const name =
    (Platform.OS === 'android' ? androidName : '') ||
    Constants.deviceName ||
    (Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : Platform.OS);
  return {
    'X-Device-Name': headerSafe(name) || 'Phone',
    'X-Device-Platform': headerSafe(Platform.OS, 20),
    'X-App-Version': headerSafe(Constants.expoConfig?.version, 20),
    'X-Token-Refresh': '1',
  };
})();

// Random per-install id; lets the server link accounts that share one phone. Not tied to hardware.
const INSTALL_ID_KEY = 'kinbech_install_id';
let installId = '';
const installIdReady = AsyncStorage.getItem(INSTALL_ID_KEY)
  .then(async (stored) => {
    if (stored) {
      installId = stored;
      return;
    }
    const random = () => Math.random().toString(36).slice(2, 10);
    installId = `${Date.now().toString(36)}-${random()}${random()}`;
    await AsyncStorage.setItem(INSTALL_ID_KEY, installId);
  })
  .catch(() => {});

let authToken = null;
let workingBaseUrl = null;
let refreshToken = null;
let refreshLoaded = false;
let refreshInFlight = null;
const tokenListeners = new Set();

export function setAuthToken(token) {
  authToken = token || null;
  if (!token) {
    refreshToken = null;
    refreshLoaded = true;
  }
}

export function getAuthToken() {
  return authToken;
}

/** Called with the new access token after a silent refresh, or null when the session ended. */
export function onAuthTokenChange(listener) {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

function notifyToken(token) {
  tokenListeners.forEach((listener) => {
    try {
      listener(token);
    } catch {
      /* listener errors must not break requests */
    }
  });
}

function rememberRefreshToken(token) {
  if (!token) return;
  refreshToken = token;
  refreshLoaded = true;
  writeRefreshToken(token).catch(() => {});
}

async function currentRefreshToken() {
  if (!refreshLoaded) {
    refreshToken = (await readRefreshToken().catch(() => null)) || refreshToken;
    refreshLoaded = true;
  }
  return refreshToken;
}

/** Tokens of the active session, so it can be parked while another account is open. */
export async function getSessionTokens() {
  if (refreshInFlight) await refreshInFlight.catch(() => {});
  return { token: authToken, refreshToken: await currentRefreshToken() };
}

/** Make another account's tokens the active session. */
export async function adoptSession(token, nextRefreshToken) {
  authToken = token || null;
  refreshToken = nextRefreshToken || null;
  refreshLoaded = true;
  await writeRefreshToken(refreshToken).catch(() => {});
}

const expiryCache = { token: null, exp: 0 };

function tokenExpiryMs(token) {
  if (expiryCache.token === token) return expiryCache.exp;
  let exp = 0;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = part + '='.repeat((4 - (part.length % 4)) % 4);
    exp = (JSON.parse(atob(padded)).exp || 0) * 1000;
  } catch {
    exp = 0;
  }
  expiryCache.token = token;
  expiryCache.exp = exp;
  return exp;
}

const SESSION_ENDED_CODES = new Set(['REFRESH_INVALID', 'REFRESH_REUSED', 'SESSION_EXPIRED', 'ACCOUNT_SUSPENDED']);

/** One refresh at a time; parallel 401s all wait for the same result. */
function refreshAccessToken() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const staleAccess = authToken;
    const current = await currentRefreshToken();
    if (!current) return false;
    const result = await request('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: current }),
      skipAuthRefresh: true,
      timeoutMs: 8000,
    });
    if (result.data?.token && result.data?.refreshToken) {
      authToken = result.data.token;
      await writeToken(result.data.token).catch(() => {});
      notifyToken(result.data.token);
      return true;
    }
    const code = result.data?.code;
    if (code === 'REFRESH_RACE') {
      // Another JS context (e.g. the call headless task) refreshed first.
      const [storedAccess, storedRefresh] = await Promise.all([readToken(), readRefreshToken()]);
      if (storedAccess && storedAccess !== staleAccess) {
        authToken = storedAccess;
        refreshToken = storedRefresh || refreshToken;
        notifyToken(storedAccess);
        return true;
      }
      return false;
    }
    if (SESSION_ENDED_CODES.has(code)) {
      authToken = null;
      refreshToken = null;
      notifyToken(null);
    }
    return false;
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/** Refresh ahead of time when the access token is about to expire. */
export async function ensureFreshToken() {
  if (!authToken) return authToken;
  const exp = tokenExpiryMs(authToken);
  if (exp && exp - Date.now() < 60 * 1000 && (await currentRefreshToken())) {
    await refreshAccessToken();
  }
  return authToken;
}

export function getWorkingApiBaseUrl() {
  return workingBaseUrl;
}

export function resetCachedBaseUrl() {
  workingBaseUrl = null;
}

function toQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '' || value === 'All') {
      return;
    }
    search.set(key, String(value));
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

/** Always send page/limit so listing list APIs stay paginated. */
function withListingPagination(params = {}) {
  const page = Math.max(1, parseInt(params.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(params.limit, 10) || 20));
  return { ...params, page, limit };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isNetworkError(errorMessage) {
  if (!errorMessage) return false;
  const m = String(errorMessage).toLowerCase();
  return (
    m.includes('network request failed') ||
    m.includes('network error') ||
    m.includes('load failed') ||
    m.includes('timeout') ||
    m.includes('connection reset') ||
    m.includes('enotfound') ||
    m.includes('econnrefused') ||
    m.includes('etimedout') ||
    m.includes('eai_again') ||
    m.includes('abort') ||
    m.includes('socket hang up') ||
    m.includes('failed to fetch') ||
    m.includes('fetch failed') ||
    m.includes('connectexception')
  );
}

function isTransientHttpStatus(status) {
  if (!status) return false;
  return status === 408 || status === 425 || status === 429 || (status >= 500 && status < 600);
}

function safeUrl(baseUrl, path) {
  const u = String(baseUrl || '').trim();
  const p = String(path || '').trim();
  const cleanBase = u.replace(/\/+$/, '');
  const cleanPath = p.startsWith('/') ? p : `/${p}`;
  return `${cleanBase}${cleanPath}`;
}

async function requestWithTimeout(url, options, timeoutMs) {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const { signal: externalSignal, ...fetchOptions } = options || {};
  let timeoutId = null;
  let timedOut = false;
  let callerAborted = false;

  if (externalSignal && controller) {
    if (externalSignal.aborted) {
      callerAborted = true;
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', () => {
        callerAborted = true;
        try {
          controller.abort();
        } catch {
          /* noop */
        }
      }, { once: true });
    }
  }

  if (controller && timeoutMs > 0) {
    timeoutId = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort();
      } catch {
        /* noop */
      }
    }, timeoutMs);
  }

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller ? controller.signal : undefined,
    });
    return { response, timedOut: false };
  } catch (err) {
    if (callerAborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    throw new Error(timedOut ? 'Request timeout' : (err?.message || 'Network request failed'));
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function tryUrlOnce({ baseUrl, path, options, extraHeaders, timeoutMs, keepRefreshToken }) {
  const url = safeUrl(baseUrl, path);
  const isFormData =
    typeof FormData !== 'undefined' && options?.body && options.body instanceof FormData;

  await installIdReady;
  const headers = {
    ...DEVICE_HEADERS,
    'Accept-Language': i18n.language || 'en',
    ...(installId ? { 'X-Install-Id': installId } : {}),
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...(extraHeaders || {}),
  };
  // Let fetch set multipart boundary for FormData — never force JSON content-type.
  if (!isFormData && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }

  const { response } = await requestWithTimeout(
    url,
    {
      ...options,
      headers,
    },
    timeoutMs
  );
  if (!response.ok && typeof __DEV__ !== 'undefined' && __DEV__) {
    console.log('API Response Status:', response.status, 'via', baseUrl);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const errorMsg = data?.message || 'Request failed';
    if (response.status >= 500) {
      reportMobileError(
        {
          message: errorMsg,
          name: 'ApiError',
          severity: 'error',
          statusCode: response.status,
          path,
          method: options?.method || 'GET',
          url: url,
          extra: { data },
        },
        { baseUrl, token: authToken }
      ).catch(() => {});
    }
    return {
      ok: false,
      isNetwork: false,
      status: response.status,
      data,
      error: errorMsg,
      baseUrl,
    };
  }

  // Login, /auth/me upgrade and /auth/refresh hand out a rotating refresh token.
  if (data?.refreshToken && !keepRefreshToken) rememberRefreshToken(data.refreshToken);

  return {
    ok: true,
    isNetwork: false,
    status: response.status,
    data,
    error: null,
    baseUrl,
  };
}

function buildCandidates() {
  const candidates = [];
  if (workingBaseUrl) candidates.push(workingBaseUrl);
  try {
    const detected = getApiBaseUrlCandidates();
    for (const c of detected) {
      if (!candidates.includes(c)) candidates.push(c);
    }
  } catch {
    const primary = process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:5001';
    if (!candidates.includes(primary)) candidates.push(primary);
  }
  return candidates;
}

let probeInFlight = null;

/**
 * Asks every candidate server at once and keeps the first that answers, so a request never waits out
 * a long timeout on an address that stopped answering (e.g. the Wi-Fi one while the USB tunnel works).
 */
function findWorkingBaseUrl() {
  if (probeInFlight) return probeInFlight;
  const candidates = buildCandidates();
  if (candidates.length < 2) return Promise.resolve(workingBaseUrl);
  probeInFlight = new Promise((resolve) => {
    let left = candidates.length;
    let found = false;
    candidates.forEach((baseUrl) => {
      requestWithTimeout(safeUrl(baseUrl, '/health'), { method: 'GET' }, 2500)
        .then(({ response }) => {
          if (!response.ok || found) return;
          found = true;
          workingBaseUrl = baseUrl;
          resolve(baseUrl);
        })
        .catch(() => {})
        .finally(() => {
          left -= 1;
          if (left === 0) resolve(workingBaseUrl);
        });
    });
  }).finally(() => {
    probeInFlight = null;
  });
  return probeInFlight;
}

async function requestNetwork(path, options = {}) {
  const { headers: extraHeaders, timeoutMs: overrideTimeout, skipAuthRefresh, keepRefreshToken, ...rest } = options;
  const initialTimeoutMs = overrideTimeout || 8000;
  if (!skipAuthRefresh) await ensureFreshToken();
  if (!workingBaseUrl) await findWorkingBaseUrl();

  let lastData = null;
  let lastStatus = null;
  let lastNonNetworkError = null;

  for (let pass = 0; pass < 1; pass++) {
    const candidates = buildCandidates();
    if (pass !== 0 && workingBaseUrl) resetCachedBaseUrl();

    for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
      const baseUrl = candidates[cIdx];
      const attemptsPerUrl = 1;
      // The next address gets the full time too: slow answers (AI, uploads) are not a dead server.
      const baseTimeout = initialTimeoutMs;

      for (let attempt = 0; attempt < attemptsPerUrl; attempt++) {
        const timeoutMs = baseTimeout + attempt * 1000 + (pass * 1000);
        const label =
          pass === 0 && cIdx === 0 && attempt === 0
            ? 'Request'
            : `[P${pass + 1}] Retry(${baseUrl}) a${attempt + 1}`;

        try {
          const result = await tryUrlOnce({
            baseUrl,
            path,
            options: rest,
            extraHeaders,
            timeoutMs,
            keepRefreshToken,
          });

          setOnline(true);
          if (result.ok) {
            if (workingBaseUrl !== baseUrl) workingBaseUrl = baseUrl;
            return { data: result.data, error: null };
          }

          if (
            !skipAuthRefresh &&
            result.status === 401 &&
            result.data?.code === 'TOKEN_EXPIRED' &&
            (await refreshAccessToken())
          ) {
            return requestNetwork(path, { ...options, skipAuthRefresh: true });
          }

          lastData = result.data;
          lastStatus = result.status;

          if (isTransientHttpStatus(result.status) && attempt < attemptsPerUrl - 1) {
            const backoff = 400 * Math.pow(2, attempt) + Math.random() * 200;
            console.log(`Status ${result.status}; retrying same URL after ${Math.round(backoff)}ms`);
            await sleep(backoff);
            continue;
          }

          // The server answered: its message is the result, another address would only hide it.
          return {
            data: result.data,
            error: apiErrorText(result.error || (result.status === 404 ? 'Not found' : 'Request failed'), result.status),
            serverMessage: result.error || '',
            status: result.status,
          };
        } catch (rawErr) {
          if (rawErr?.name === 'AbortError') {
            return { data: null, error: null, aborted: true };
          }
          const msg = rawErr?.message || 'Network request failed';
          console.log(`[${label}] failed:`, baseUrl, msg);

          const isNetErr = isNetworkError(msg);

          if (isNetErr) {
            if (workingBaseUrl === baseUrl) {
              workingBaseUrl = null;
              findWorkingBaseUrl();
            }
            if (cIdx < candidates.length - 1) {
              console.log(`Switching to next candidate URL: ${candidates[cIdx + 1]}`);
              break;
            }
            if (attempt < attemptsPerUrl - 1) {
              const backoff = 600 * Math.pow(2, attempt) + Math.random() * 400;
              console.log(`Network error; retrying same URL after ${Math.round(backoff)}ms`);
              await sleep(backoff);
              continue;
            }
            setOnline(false);
            return {
              data: lastData,
              error: i18n.t('apiErrors.cannotReach'),
              networkError: true,
            };
          }

          lastNonNetworkError = msg;
          return { data: lastData, error: apiErrorText(msg) };
        }
      }
    }
  }

  return {
    data: lastData,
    error: lastNonNetworkError ? apiErrorText(lastNonNetworkError) : i18n.t('apiErrors.retryLater'),
    status: lastStatus,
  };
}

/** True when any API address answers /health; used to notice the network coming back. */
async function pingServer() {
  const candidates = buildCandidates();
  const results = await Promise.all(
    candidates.map((baseUrl) =>
      requestWithTimeout(safeUrl(baseUrl, '/health'), { method: 'GET' }, 3000)
        .then(({ response }) => {
          if (response.ok && !workingBaseUrl) workingBaseUrl = baseUrl;
          return response.ok;
        })
        .catch(() => false)
    )
  );
  return results.some(Boolean);
}

setConnectivityProbe(pingServer);

function fromOfflineCache(hit) {
  return { data: hit.data, error: null, fromCache: true, cachedAt: hit.savedAt };
}

/**
 * Feed, category and wishlist GETs fall back to their last good response when the API is
 * unreachable; while known offline they answer from that copy straight away.
 */
function request(path, options = {}) {
  const memKey = cacheKeyFor(path, options);
  notifyCachedHit(memKey);
  if (!memKey) {
    return requestWithOffline(path, options).then((result) => {
      if (!result.error && !result.aborted) invalidateFor(path);
      return result;
    });
  }
  const run = () =>
    requestWithOffline(path, options).then((result) => {
      if (!result.error && !result.aborted && !result.fromCache && result.data) storeCached(memKey, result.data);
      return result;
    });
  return options.signal ? run() : dedupe(memKey, run);
}

async function requestWithOffline(path, options = {}) {
  const cacheKey = offlineCacheKey(path, options);
  if (!cacheKey) return requestNetwork(path, options);
  if (!isOnline()) {
    const hit = await readOfflineCache(cacheKey);
    if (hit) return fromOfflineCache(hit);
  }
  const result = await requestNetwork(path, options);
  if (!result.error && !result.aborted && result.data) {
    writeOfflineCache(cacheKey, result.data);
  } else if (result.networkError) {
    const hit = await readOfflineCache(cacheKey);
    if (hit) return fromOfflineCache(hit);
  }
  return result;
}

export const api = {
  googleLogin: (payload) =>
    request('/auth/google', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 15000 }),
  completeSignup: (payload) =>
    request('/auth/complete-signup', { method: 'POST', body: JSON.stringify(payload) }),
  me: () => request('/auth/me'),
  getLinkedAccount: () => request('/auth/linked-account'),
  // The *As calls work on a parked account's session and leave the active session's tokens alone.
  meAs: (token) =>
    requestNetwork('/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
      skipAuthRefresh: true,
      keepRefreshToken: true,
    }),
  refreshAs: (refreshToken) =>
    request('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
      skipAuthRefresh: true,
      keepRefreshToken: true,
    }),
  googleLoginAs: (payload) =>
    request('/auth/google', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 15000,
      keepRefreshToken: true,
    }),
  logoutAllDevices: () => request('/auth/logout-all', { method: 'POST' }),
  // The caller clears the session right after this, so the header is fixed now rather than read later.
  logout: (deviceToken = '', token = authToken) =>
    request('/auth/logout', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: JSON.stringify({ deviceToken }),
      timeoutMs: 4000,
      skipAuthRefresh: true,
    }),
  getSessions: () => request('/auth/sessions'),
  createAccountLinkQr: () => request('/auth/account-link/qr', { method: 'POST' }),
  claimAccountLink: (code) =>
    request('/auth/account-link/claim', {
      method: 'POST',
      body: JSON.stringify({ code }),
      keepRefreshToken: true,
    }),
  exportMyData: () => request('/auth/me/export', { timeoutMs: 30000 }),
  deleteAccount: () =>
    request('/auth/me/delete', { method: 'POST', body: JSON.stringify({ confirm: 'DELETE' }) }),
  revokeSession: (sessionId) =>
    request(`/auth/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),
  saveDeviceToken: (token) =>
    request('/auth/device-token', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  getReferral: () => request('/auth/referral'),
  applyReferral: (code) =>
    request('/auth/referral/apply', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  featureListing: (id) =>
    request(`/listings/${id}/feature`, { method: 'POST' }),
  updateMe: (payload) =>
    request('/auth/me', { method: 'PATCH', body: JSON.stringify(payload) }),
  getSellerMode: () => request('/auth/me/seller-mode'),
  updateProfile: (payload) =>
    request('/auth/me', { method: 'PATCH', body: JSON.stringify({ ...payload, profileComplete: true }) }),
  uploadMedia: (formData, folder = 'misc') =>
    request(`/media/upload?folder=${encodeURIComponent(folder)}`, {
      method: 'POST',
      body: formData,
      timeoutMs: 60000,
    }),
  uploadMediaBase64: (payload) =>
    request('/media/upload-base64', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 90000,
    }),
  getListings: (params = {}) =>
    request(`/listings${toQuery(withListingPagination(params))}`),
  getRelatedListings: (params = {}) =>
    request(`/listings/related${toQuery(params)}`),
  findSimilarProducts: (payload) =>
    request('/listings/similar', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000 }),
  checkOwnDuplicate: (payload) =>
    request('/listings/duplicate-check', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 25000 }),
  searchListings: (params = {}, options = {}) =>
    request(`/listings/search${toQuery(withListingPagination(params))}`, options),
  recordDemand: (payload) =>
    request('/listings/demand', { method: 'POST', body: JSON.stringify(payload) }),
  getSearchSuggestions: (q) => request(`/listings/suggestions${toQuery({ q })}`),
  getCategoryCounts: (params = {}) =>
    request(`/listings/category-counts${toQuery(params)}`),
  getMyListings: () => request('/listings/mine'),
  getMyCategoryUsage: () => request('/listings/mine/categories'),
  getMyInterests: () => request('/listings/mine/interests'),
  getMyPurchases: () => request('/listings/purchases'),
  getListing: (id, loc) => {
    const params = {};
    if (loc?.lat != null) params.lat = loc.lat;
    if (loc?.lng != null) params.lng = loc.lng;
    return request(`/listings/${id}${toQuery(params)}`);
  },
  createListing: (payload) =>
    request('/listings', { method: 'POST', body: JSON.stringify(payload) }),
  getPostQuota: (sellerType, shopId) => request(`/subscriptions/quota${toQuery({ sellerType, shopId })}`),
  getSubscriptionPlans: () => request('/subscriptions/plans'),
  getMySubscription: () => request('/subscriptions/me'),
  requestSubscription: (payload) =>
    request('/subscriptions/requests', { method: 'POST', body: JSON.stringify(payload) }),
  cancelSubscriptionRequest: (id) => request(`/subscriptions/requests/${id}/cancel`, { method: 'POST' }),
  getPaymentHistory: (page = 1) => request(`/subscriptions/payments${toQuery({ page })}`),
  startEsewaPayment: (planId) =>
    request('/subscriptions/esewa/start', { method: 'POST', body: JSON.stringify({ planId, flow: 'intent' }) }),
  getBoostPlans: () => request('/subscriptions/boosts'),
  startBoostEsewa: (listingId, tier, refreshHours) =>
    request('/subscriptions/esewa/start', {
      method: 'POST',
      body: JSON.stringify({ boost: { listingId, tier, refreshHours }, flow: 'intent' }),
    }),
  verifyEsewaPayment: (id, payload = {}) =>
    request(`/subscriptions/esewa/payments/${id}/verify`, { method: 'POST', body: JSON.stringify(payload) }),
  suggestListingDetails: (payload) =>
    request('/ai/listing-suggest', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: payload?.draftCombine ? 90000 : 60000,
    }),
  discardAiPhoto: (key) =>
    request(`/ai/listing-photo/${encodeURIComponent(key)}`, { method: 'DELETE', timeoutMs: 6000 }),
  imageSearch: (payload) =>
    request('/ai/image-search', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 45000 }),
  voiceQuery: (payload, options = {}) =>
    request('/ai/voice-query', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 15000, ...options }),
  updateListing: (id, payload) =>
    request(`/listings/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteListing: (id) => request(`/listings/${id}`, { method: 'DELETE' }),
  confirmStillAvailable: (id, payload = {}) =>
    request(`/listings/${id}/still-available`, { method: 'POST', body: JSON.stringify(payload) }),
  updateListingStock: (id, payload) =>
    request(`/listings/${id}/stock`, { method: 'POST', body: JSON.stringify(payload) }),
  bulkImportListings: (payload) =>
    request('/listings/mine/bulk-import', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 30000 }),
  getLocationPriceRange: (params) => request(`/listings/price-range${toQuery(params)}`),
  getListingShareLink: (id) => request(`/listings/${id}/share-link`),
  confirmAllStock: () => request('/listings/mine/confirm-stock', { method: 'POST' }),
  setDealOutcome: (chatId, outcome) =>
    request(`/chats/${chatId}/deal`, { method: 'POST', body: JSON.stringify({ outcome }) }),
  makeOffer: (chatId, action, amount) =>
    request(`/chats/${chatId}/offer`, { method: 'POST', body: JSON.stringify({ action, amount }) }),
  getChats: () => request('/chats'),
  createChat: (payload) =>
    request('/chats', { method: 'POST', body: JSON.stringify(payload) }),
  getMessages: (chatId, params = {}) => request(`/chats/${chatId}/messages${toQuery(params)}`),
  setTyping: (chatId, active) =>
    request(`/chats/${chatId}/typing`, {
      method: 'POST',
      body: JSON.stringify({ active }),
    }),
  sendVoiceMessage: (chatId, { audioUrl, durationSec, replyTo }) =>
    request(`/chats/${chatId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'voice', audioUrl, durationSec, replyTo }),
    }),
  sendMessage: (chatId, text, extra = null) => {
    if (extra && typeof FormData !== 'undefined' && extra instanceof FormData) {
      return request(`/chats/${chatId}/messages`, {
        method: 'POST',
        body: extra,
        timeoutMs: 60000,
      });
    }
    return request(`/chats/${chatId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, replyTo: extra?.replyTo || undefined }),
    });
  },
  editMessage: (chatId, messageId, text) =>
    request(`/chats/${chatId}/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ text }),
    }),
  deleteMessage: (chatId, messageId, scope) =>
    request(`/chats/${chatId}/messages/${messageId}/delete`, {
      method: 'POST',
      body: JSON.stringify({ scope }),
    }),
  confirmMeetup: (chatId, payload = {}) =>
    request(`/chats/${chatId}/meetup`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  shareMeetupSpot: (chatId, spotId) =>
    request(`/chats/${chatId}/meetup-spot`, {
      method: 'POST',
      body: JSON.stringify({ spotId }),
    }),
  getMeetupSpots: (params = {}) => request(`/meetup-spots${toQuery(params)}`),
  getMeetupSpotAreas: () => request('/meetup-spots/areas'),
  getMeetupSpot: (spotId, params = {}) => request(`/meetup-spots/${spotId}${toQuery(params)}`),
  rateMeetupSpot: (spotId, payload) =>
    request(`/meetup-spots/${spotId}/feedback`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createCall: (chatId, { join = false } = {}) =>
    request(`/chats/${chatId}/call`, {
      method: 'POST',
      body: JSON.stringify({ join }),
    }),
  reportCallFailure: (chatId, { accountId, reason }) =>
    request(`/chats/${chatId}/call/failure`, {
      method: 'POST',
      body: JSON.stringify({ accountId, reason }),
    }),
  getIncomingCall: () => request('/chats/incoming-call'),
  getCallStatus: (chatId) => request(`/chats/${chatId}/call`),
  markCallDelivered: (chatId) =>
    request(`/chats/${chatId}/call/delivered`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  endCall: (chatId) =>
    request(`/chats/${chatId}/call/end`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  getWishlist: (params = {}) => request(`/wishlist${toQuery(params)}`),
  toggleWishlist: (listingId) =>
    request('/wishlist', {
      method: 'POST',
      body: JSON.stringify({ listingId }),
    }),
  updatePreferences: (payload) =>
    request('/auth/preferences', { method: 'PATCH', body: JSON.stringify(payload) }),
  getNotifications: (params) => request(`/notifications${toQuery(params || {})}`),
  markNotificationRead: (id) =>
    request(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: (scope) =>
    request('/notifications/read-all', { method: 'PATCH', body: JSON.stringify(scope || {}) }),
  deleteNotification: (id) => request(`/notifications/${id}`, { method: 'DELETE' }),
  clearNotifications: (scope) =>
    request('/notifications/clear', { method: 'POST', body: JSON.stringify(scope || {}) }),
  createReport: (payload) =>
    request('/reports', { method: 'POST', body: JSON.stringify(payload) }),
  blockUser: (userId, { messages = true, calls = true } = {}) =>
    request(`/reports/users/${userId}/block`, { method: 'POST', body: JSON.stringify({ messages, calls }) }),
  unblockUser: (userId) =>
    request(`/reports/users/${userId}/block`, { method: 'DELETE' }),
  getMyReports: () => request('/reports/my'),
  getBlockedUsers: () => request('/auth/blocked'),
  getAddresses: () => request('/auth/addresses'),
  createAddress: (payload) =>
    request('/auth/addresses', { method: 'POST', body: JSON.stringify(payload) }),
  updateAddress: (id, payload) =>
    request(`/auth/addresses/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteAddress: (id) => request(`/auth/addresses/${id}`, { method: 'DELETE' }),
  getPaymentMethods: () => request('/auth/payment-methods'),
  createPaymentMethod: (payload) =>
    request('/auth/payment-methods', { method: 'POST', body: JSON.stringify(payload) }),
  updatePaymentMethod: (id, payload) =>
    request(`/auth/payment-methods/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deletePaymentMethod: (id) => request(`/auth/payment-methods/${id}`, { method: 'DELETE' }),
  getWallet: () => request('/auth/wallet'),
  getSupportTickets: () => request('/auth/support'),
  createSupportTicket: (payload) =>
    request('/auth/support', { method: 'POST', body: JSON.stringify(payload) }),
  createReview: (payload) =>
    request('/reviews', { method: 'POST', body: JSON.stringify(payload) }),
  createAppReview: (payload) =>
    request('/reviews/app', { method: 'POST', body: JSON.stringify(payload) }),
  getUserReviews: (userId) => request(`/reviews/user/${userId}`),
  getMyReviews: () => request('/reviews/my'),
  
  // Seller/Store Discovery APIs
  getSellers: (params = {}) => request(`/sellers${toQuery(params)}`),
  getSeller: (sellerId) => request(`/sellers/${sellerId}`),
  getShowroom: (sellerId) => request(`/sellers/${sellerId}/showroom`),
  getGroupBuy: (id) => request(`/group-buys/${id}`),
  getGroupBuyForListing: (listingId) => request(`/group-buys/listing/${listingId}`),
  createGroupBuy: (payload) => request('/group-buys', { method: 'POST', body: JSON.stringify(payload) }),
  joinGroupBuy: (id, qty = 1) => request(`/group-buys/${id}/join`, { method: 'POST', body: JSON.stringify({ qty }) }),
  leaveGroupBuy: (id) => request(`/group-buys/${id}/leave`, { method: 'POST' }),
  cancelGroupBuy: (id) => request(`/group-buys/${id}/cancel`, { method: 'POST' }),
  getGroupBuyStats: () => request('/group-buys/mine/stats'),
  getLiveFlashDeals: (lat, lng) => request(`/flash-deals/live${toQuery({ lat, lng })}`),
  getFlashDealsForListing: (listingId) => request(`/flash-deals/listing/${listingId}`),
  createFlashDeal: (payload) => request('/flash-deals', { method: 'POST', body: JSON.stringify(payload) }),
  cancelFlashDeal: (id) => request(`/flash-deals/${id}/cancel`, { method: 'POST' }),
  getFlashDealStats: () => request('/flash-deals/mine/stats'),
  getCheckInConfig: () => request('/check-ins/config'),
  checkIn: (payload) => request('/check-ins', { method: 'POST', body: JSON.stringify(payload) }),
  getMyCheckIns: () => request('/check-ins/mine'),
  getMyShopCheckIn: () => request('/check-ins/my-shop'),
  getMyShopCheckInStats: () => request('/check-ins/my-shop/stats'),
  getLeaderboard: (params = {}) => request(`/leaderboard${toQuery(params)}`),
  getLeaderboardPeriods: () => request('/leaderboard/periods'),
  getMyBadges: () => request('/leaderboard/badges/me'),
  getUserBadges: (userId) => request(`/leaderboard/badges/user/${userId}`),
  toggleFollowShowroom: (sellerId) => request(`/sellers/${sellerId}/follow`, { method: 'POST' }),
  updateMyShowroom: (payload) =>
    request('/sellers/me/showroom', { method: 'PATCH', body: JSON.stringify(payload) }),
  searchSellers: (params = {}, options = {}) => request(`/sellers/search${toQuery(params)}`, options),
  getSellerCategoryCounts: () => request('/sellers/category-counts'),
  getFeaturedSellers: (params = {}) => request(`/sellers/featured${toQuery(params)}`),
  getPopularSellers: (params = {}) => request(`/sellers/popular${toQuery(params)}`),
  getNearbySellers: (params = {}) => request(`/sellers/nearby${toQuery(params)}`),
  getMapNearby: (params = {}) => request(`/map/nearby${toQuery(params)}`),
  getPlaces: () => request('/map/places'),
  getDealAreas: () => request('/auth/deal-areas'),
  saveDealAreas: (areas) =>
    request('/auth/deal-areas', { method: 'PUT', body: JSON.stringify({ areas }) }),

  // Pinned stores APIs
  getPinnedStores: (params = {}) => request(`/auth/pinned-stores${toQuery(params)}`),
  pinStore: (payload) =>
    request('/auth/pinned-stores', { method: 'POST', body: JSON.stringify(payload) }),
  recordPinnedView: (storeId) =>
    request(`/auth/pinned-stores/${storeId}/view`, { method: 'POST' }),
  unpinStore: (storeId) => request(`/auth/pinned-stores/${storeId}`, { method: 'DELETE' }),
  
  // Shop APIs
  createShop: (payload) =>
    request('/shops', { method: 'POST', body: JSON.stringify(payload) }),
  getMyShop: () => request('/shops/mine'),
  getMyDemandBoard: () => request('/shops/mine/demand'),
  setDemandMute: (muted) => request('/shops/mine/demand-mute', { method: 'PUT', body: JSON.stringify({ muted: Boolean(muted) }) }),
  replyDemandComeOver: (matchId) => request(`/shops/mine/demand/${matchId}/come-over`, { method: 'POST' }),
  getMyShopCategories: () => request('/shops/mine/categories', { timeoutMs: 60000 }),
  getMyShopAnalytics: (period = '30d') => request(`/shops/mine/analytics${toQuery({ period })}`),
  getMyShopSalesReport: (month) => request(`/shops/mine/sales-report${toQuery({ month })}`),
  getMyShopStorefront: () => request('/shops/mine/storefront'),
  getShopById: (shopId) => request(`/shops/${shopId}`),
  updateShop: (shopId, payload) =>
    request(`/shops/${shopId}`, { method: 'PUT', body: JSON.stringify(payload) }),
  getShopListings: (shopId, params = {}) => request(`/shops/${shopId}/listings${toQuery(params)}`),
  getShopReviews: (shopId) => request(`/shops/${shopId}/reviews`),
  getAllShops: (params = {}) => request(`/shops${toQuery(params)}`),
  getCategories: (type) => request(`/categories${toQuery(type ? { type } : {})}`),
  reportPresence: (payload) =>
    request('/auth/presence', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 6000 }),

  // Platform admin (in-app admin panel)
  adminDashboard: () => request('/auth/admin/dashboard-stats', { timeoutMs: 15000 }),
  adminNavCounts: () => request('/auth/admin/nav-counts'),
  adminLiveUsers: () => request('/auth/admin/live-users', { timeoutMs: 10000 }),
  adminReports: (params = {}) => request(`/reports/admin/all${toQuery(params)}`),
  adminUpdateReport: (reportId, payload) =>
    request(`/reports/admin/${reportId}/status`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminListings: (params = {}) => request(`/listings/admin/all${toQuery(params)}`),
  adminUpdateListing: (listingId, payload) =>
    request(`/listings/admin/${listingId}/status`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminUsers: (params = {}) => request(`/auth/admin/user-directory${toQuery(params)}`, { timeoutMs: 15000 }),
  adminUpdateUserStatus: (userId, action) =>
    request(`/auth/admin/users/${userId}/status`, { method: 'PATCH', body: JSON.stringify({ action }) }),
  adminShops: (params = {}) => request(`/shops/admin/all${toQuery(params)}`),
  adminUpdateShop: (shopId, payload) =>
    request(`/shops/admin/${shopId}/status`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminReviews: (params = {}) => request(`/reviews/admin/all${toQuery(params)}`),
  adminUpdateReview: (reviewId, status) =>
    request(`/reviews/admin/${reviewId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminPayments: (params = {}) => request(`/subscriptions/admin/requests${toQuery(params)}`),
  adminApprovePayment: (requestId) =>
    request(`/subscriptions/admin/requests/${requestId}/approve`, { method: 'POST' }),
  adminRejectPayment: (requestId, reason) =>
    request(`/subscriptions/admin/requests/${requestId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminSupportTickets: (params = {}) => request(`/auth/admin/support-tickets${toQuery(params)}`),
  adminUpdateTicket: (ticketId, payload) =>
    request(`/auth/admin/support-tickets/${ticketId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminUserDetail: (userId) => request(`/auth/admin/users/${userId}`, { timeoutMs: 15000 }),
  adminModerateUser: (userId, payload) =>
    request(`/auth/admin/users/${userId}/moderate`, { method: 'POST', body: JSON.stringify(payload) }),
  adminStrikeUser: (userId, reason) =>
    request(`/moderation/trust/sellers/${userId}/strike`, { method: 'POST', body: JSON.stringify({ reason }) }),
  adminCancelDeletion: (userId) => request(`/auth/admin/deletions/${userId}/cancel`, { method: 'POST' }),
  adminTesters: (params = {}) => request(`/auth/admin/testers${toQuery(params)}`, { timeoutMs: 15000 }),
  adminMakeTester: (userId) => request(`/auth/admin/testers/${userId}`, { method: 'POST' }),
  adminRestoreTester: (userId) =>
    request(`/auth/admin/testers/${userId}/restore`, { method: 'POST', timeoutMs: 30000 }),
  adminDeleteTester: (userId) => request(`/auth/admin/testers/${userId}`, { method: 'DELETE', timeoutMs: 30000 }),
  agentHome: () => request('/agent/home'),
  agentTraining: () => request('/agent/training'),
  submitAgentTraining: (payload) => request('/agent/training', { method: 'POST', body: JSON.stringify(payload) }),
  agentFlaggedPhotos: () => request('/agent/flagged-photos'),
  agentTargets: () => request('/agent/targets'),
  createAgentTarget: (payload) => request('/agent/targets', { method: 'POST', body: JSON.stringify(payload) }),
  claimAgentTarget: (id) => request(`/agent/targets/${id}/claim`, { method: 'POST' }),
  lookupAgentShop: (params = {}) => request(`/agent/shops/lookup${toQuery(params)}`),
  agentShops: () => request('/agent/shops'),
  agentShop: (id) => request(`/agent/shops/${id}`),
  startAgentVisit: (payload) => request('/agent/visits', { method: 'POST', body: JSON.stringify(payload) }),
  getAgentVisit: (id) => request(`/agent/visits/${id}`),
  readAgentRateList: (id, payload) =>
    request(`/agent/visits/${id}/rate-list`, { method: 'POST', body: JSON.stringify(payload), timeoutMs: 90000 }),
  patchAgentVisit: (id, payload) => request(`/agent/visits/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  patchAgentVisitStep: (id, key, payload) =>
    request(`/agent/visits/${id}/steps/${encodeURIComponent(key)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  submitAgentVisit: (id, payload) =>
    request(`/agent/visits/${id}/submit`, { method: 'POST', body: JSON.stringify(payload) }),
  agentReport: () => request('/agent/report'),
  adminAgents: () => request('/agents'),
  adminCreateAgent: (payload) => request('/agents', { method: 'POST', body: JSON.stringify(payload) }),
  adminPatchAgent: (id, payload) => request(`/agents/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminAgentDetail: (id) => request(`/agents/${id}`),
  adminAgentVisits: (id) => request(`/admin/agents/${id}/visits`),
  adminVisit: (id) => request(`/admin/visits/${id}`),
  adminMarketTargets: (params = {}) => request(`/admin/market-targets${toQuery(params)}`),
  adminCreateMarketTarget: (payload) => request('/admin/market-targets', { method: 'POST', body: JSON.stringify(payload) }),
  adminPatchMarketTarget: (id, payload) =>
    request(`/admin/market-targets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminImportMarketTargets: (payload) =>
    request('/admin/market-targets/import', { method: 'POST', body: JSON.stringify(payload) }),
  adminOnboardedShops: (params = {}) => request(`/admin/onboarded-shops${toQuery(params)}`),
  adminFollowUps: () => request('/admin/follow-ups'),
  adminAgentMatrix: () => request('/admin/agent-matrix'),
  adminAgentRoutes: (agentId) => request(`/admin/agent-routes?agentId=${encodeURIComponent(agentId)}`),
  adminAgentPerformance: () => request('/admin/agent-performance'),
  adminAgentLeaderboard: () => request('/admin/agent-leaderboard'),
  adminAgentPhotoReviews: (params = {}) => request(`/admin/agent-photo-reviews${toQuery(params)}`),
  adminRandomAgentPhoto: () => request('/admin/agent-photo-reviews/random'),
  adminReviewAgentPhoto: (id, payload) =>
    request(`/admin/agent-photo-reviews/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminAgentAlerts: (params = {}) => request(`/admin/agent-alerts${toQuery(params)}`),
  adminAckAgentAlert: (id) => request(`/admin/agent-alerts/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'acknowledged' }) }),
  adminAgentAssignments: () => request('/admin/agent-assignments'),
  adminCreateAssignment: (payload) => request('/admin/agent-assignments', { method: 'POST', body: JSON.stringify(payload) }),
  adminShopOnboarding: (shopId) => request(`/admin/shops/${shopId}/onboarding`),
  adminAgentCategories: () => request('/admin/agent-categories'),
  adminScamFlags: (params = {}) => request(`/moderation/scam${toQuery(params)}`, { timeoutMs: 15000 }),
  adminReviewScamFlag: (messageId, payload) =>
    request(`/moderation/scam/${messageId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminActOnScamFlag: (messageId, payload) =>
    request(`/moderation/scam/${messageId}/action`, { method: 'POST', body: JSON.stringify(payload) }),
};

export default api;
