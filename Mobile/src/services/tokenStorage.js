import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = 'kinbech_token';
const REFRESH_KEY = 'kinbech_refresh_token';
const PARKED_PREFIX = 'kinbech_parked_';
const PARKED_TYPES = ['admin', 'user'];
const SAVED_INDEX_KEY = 'kinbech_saved_accounts';
const SAVED_PREFIX = 'kinbech_saved_';
const MAX_SAVED_ACCOUNTS = 5;

// Builds made before expo-secure-store was added lack the native module; fall back until rebuilt.
let SecureStore = null;
try {
  SecureStore = require('expo-secure-store');
} catch {
  SecureStore = null;
}

let secureChecked = null;

async function canUseSecureStore() {
  if (!SecureStore) return false;
  if (secureChecked === null) {
    try {
      secureChecked = await SecureStore.isAvailableAsync();
    } catch {
      secureChecked = false;
    }
  }
  return secureChecked;
}

async function readKey(key) {
  if (!(await canUseSecureStore())) {
    return AsyncStorage.getItem(key);
  }
  try {
    const stored = await SecureStore.getItemAsync(key);
    if (stored) return stored;
  } catch {
    return AsyncStorage.getItem(key);
  }
  const legacy = await AsyncStorage.getItem(key);
  if (legacy) {
    try {
      await SecureStore.setItemAsync(key, legacy);
      await AsyncStorage.removeItem(key);
    } catch {
      // keep the legacy copy so the user stays signed in
    }
  }
  return legacy;
}

async function writeKey(key, value) {
  if (await canUseSecureStore()) {
    try {
      await SecureStore.setItemAsync(key, value);
      await AsyncStorage.removeItem(key);
      return;
    } catch {
      // fall through to AsyncStorage
    }
  }
  await AsyncStorage.setItem(key, value);
}

async function clearKey(key) {
  await AsyncStorage.removeItem(key);
  if (await canUseSecureStore()) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // nothing stored
    }
  }
}

export function readToken() {
  return readKey(TOKEN_KEY);
}

export async function writeToken(token) {
  if (!token) return clearToken();
  return writeKey(TOKEN_KEY, token);
}

export async function clearToken() {
  await clearKey(TOKEN_KEY);
  await clearKey(REFRESH_KEY);
}

export function readRefreshToken() {
  return readKey(REFRESH_KEY);
}

export async function writeRefreshToken(token) {
  if (!token) return clearKey(REFRESH_KEY);
  return writeKey(REFRESH_KEY, token);
}

/** Session of the other account on the same Google email ('admin' or 'user') while it is not open. */
export async function readParkedSession(type) {
  const raw = await readKey(PARKED_PREFIX + type).catch(() => null);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw);
    return session?.token ? session : null;
  } catch {
    return null;
  }
}

export async function writeParkedSession(type, session) {
  if (!session?.token) return clearKey(PARKED_PREFIX + type);
  return writeKey(
    PARKED_PREFIX + type,
    JSON.stringify({ token: session.token, refreshToken: session.refreshToken || '' })
  );
}

export async function clearParkedSessions() {
  await Promise.all(PARKED_TYPES.map((type) => clearKey(PARKED_PREFIX + type).catch(() => {})));
}

function savedKey(userId) {
  return SAVED_PREFIX + String(userId || '').replace(/[^A-Za-z0-9]/g, '');
}

async function readSavedIndex() {
  try {
    const raw = await AsyncStorage.getItem(SAVED_INDEX_KEY);
    const ids = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? ids.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function writeSavedIndex(ids) {
  await AsyncStorage.setItem(SAVED_INDEX_KEY, JSON.stringify(ids));
}

export function accountIdOf(user) {
  return String(user?._id || user?.id || '');
}

/** Accounts signed in on this phone. Tokens stay in secure storage, keyed by user id. */
export async function listSavedAccounts() {
  const ids = await readSavedIndex();
  const rows = [];
  for (const id of ids) {
    const raw = await readKey(savedKey(id)).catch(() => null);
    if (!raw) continue;
    try {
      const row = JSON.parse(raw);
      if (row?.token && row?.userId) rows.push(row);
    } catch {
      // drop a broken row on the next write
    }
  }
  return rows;
}

export async function readSavedAccount(userId) {
  const raw = await readKey(savedKey(userId)).catch(() => null);
  if (!raw) return null;
  try {
    const row = JSON.parse(raw);
    return row?.token ? row : null;
  } catch {
    return null;
  }
}

export async function writeSavedAccount(account) {
  const userId = String(account?.userId || '');
  if (!userId || !account?.token) return { ok: false, reason: 'missing' };
  const ids = await readSavedIndex();
  if (!ids.includes(userId) && ids.length >= MAX_SAVED_ACCOUNTS) {
    return { ok: false, reason: 'limit' };
  }
  await writeKey(
    savedKey(userId),
    JSON.stringify({
      userId,
      name: String(account.name || ''),
      email: String(account.email || ''),
      avatarUrl: String(account.avatarUrl || ''),
      token: account.token,
      refreshToken: account.refreshToken || '',
    })
  );
  if (!ids.includes(userId)) {
    ids.push(userId);
    await writeSavedIndex(ids);
  }
  return { ok: true };
}

export async function removeSavedAccount(userId) {
  const id = String(userId || '');
  await clearKey(savedKey(id));
  const ids = (await readSavedIndex()).filter((row) => row !== id);
  await writeSavedIndex(ids);
}

export async function clearSavedAccounts() {
  const ids = await readSavedIndex();
  await Promise.all(ids.map((id) => clearKey(savedKey(id)).catch(() => {})));
  await AsyncStorage.removeItem(SAVED_INDEX_KEY);
}

const sessionIdOf = (refreshToken) => String(refreshToken || '').split('.')[0];

/** Keeps every stored copy of one session on its newest refresh token. */
export async function syncSessionCopies(token, refreshToken) {
  const sid = sessionIdOf(refreshToken);
  if (!token || !sid) return;
  const stale = (row) => row && sessionIdOf(row.refreshToken) === sid && (row.refreshToken !== refreshToken || row.token !== token);
  for (const row of await listSavedAccounts()) {
    if (stale(row)) await writeSavedAccount({ ...row, token, refreshToken });
  }
  for (const type of PARKED_TYPES) {
    const row = await readParkedSession(type);
    if (stale(row)) await writeParkedSession(type, { token, refreshToken });
  }
}

export { MAX_SAVED_ACCOUNTS };
