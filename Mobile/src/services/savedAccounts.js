import i18n from 'i18next';
import { api, adoptSession, getSessionTokens } from './api';
import {
  accountIdOf,
  listSavedAccounts,
  readSavedAccount,
  removeSavedAccount,
  syncSessionCopies,
  writeSavedAccount,
} from './tokenStorage';

export function accountPreview(user, tokens = {}) {
  return {
    userId: accountIdOf(user),
    name: user?.name || '',
    email: user?.email || '',
    avatarUrl: user?.avatarUrl || user?.photo || '',
    token: tokens.token || '',
    refreshToken: tokens.refreshToken || '',
  };
}

export async function rememberCurrentAccount(user) {
  const userId = accountIdOf(user);
  if (!userId) return;
  const tokens = await getSessionTokens();
  if (!tokens.token) return;
  await writeSavedAccount(accountPreview(user, tokens));
}

const ENDED_CODES = new Set(['REFRESH_INVALID', 'REFRESH_REUSED', 'SESSION_EXPIRED', 'ACCOUNT_SUSPENDED']);

/** Only a clear rejection from the server means the session is gone. */
export function isSessionRejected(result) {
  if (!result || result.networkError) return false;
  if (ENDED_CODES.has(result.data?.code)) return true;
  return result.status === 401 || result.status === 403;
}

function retryableError(result) {
  const error = new Error(i18n.t('accounts.switchOffline'));
  error.retryable = true;
  error.cause = result?.error;
  return error;
}

async function withRetry(call) {
  let result = await call();
  for (const delay of [800, 2000]) {
    if (!result?.error || isSessionRejected(result) || result.data?.code === 'REFRESH_RACE') break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    result = await call();
  }
  return result;
}

async function resumeSaved(account) {
  let { token, refreshToken } = account;
  let result = await withRetry(() => api.meAs(token));
  if (!result.data?.user && result.data?.code === 'TOKEN_EXPIRED' && refreshToken) {
    const refreshed = await withRetry(() => api.refreshAs(refreshToken));
    if (!refreshed.data?.token) {
      if (isSessionRejected(refreshed)) return null;
      throw retryableError(refreshed);
    }
    token = refreshed.data.token;
    refreshToken = refreshed.data.refreshToken || refreshToken;
    await writeSavedAccount({ ...account, token, refreshToken });
    await syncSessionCopies(token, refreshToken);
    result = await withRetry(() => api.meAs(token));
  }
  const user = result.data?.user;
  if (!user) {
    if (isSessionRejected(result)) return null;
    throw retryableError(result);
  }
  if (accountIdOf(user) !== String(account.userId)) return null;
  return {
    token: result.data.token || token,
    refreshToken: result.data.refreshToken || refreshToken,
    user,
  };
}

/** Park the open account, then open another account already saved on this phone. */
export async function openSavedAccount(currentUser, userId) {
  const currentTokens = await getSessionTokens();
  if (currentUser && currentTokens.token) {
    await writeSavedAccount(accountPreview(currentUser, currentTokens));
    await syncSessionCopies(currentTokens.token, currentTokens.refreshToken);
  }
  const saved = await readSavedAccount(userId);
  if (!saved) throw new Error('That account is not on this phone.');
  const next = await resumeSaved(saved);
  if (!next) {
    await removeSavedAccount(userId);
    throw new Error('That account needs to be added again.');
  }
  await adoptSession(next.token, next.refreshToken);
  await writeSavedAccount(accountPreview(next.user, next));
  return next;
}

export async function saveClaimedAccount(currentUser, claimed) {
  const currentTokens = await getSessionTokens();
  if (currentUser && currentTokens.token) {
    await writeSavedAccount(accountPreview(currentUser, currentTokens));
  }
  const saved = await writeSavedAccount(accountPreview(claimed.user, claimed));
  if (!saved.ok) {
    if (claimed.token) api.logout('', claimed.token).catch(() => {});
    throw new Error(saved.reason === 'limit' ? 'This phone already has 5 accounts.' : 'Could not save that account.');
  }
  await adoptSession(claimed.token, claimed.refreshToken || '');
  return claimed;
}

export async function dropSavedAccount(userId, { signOut = true } = {}) {
  const saved = await readSavedAccount(userId);
  if (signOut && saved?.token) api.logout('', saved.token).catch(() => {});
  await removeSavedAccount(userId);
}

export async function otherSavedAccounts(currentUserId) {
  const rows = await listSavedAccounts();
  return rows.filter((row) => String(row.userId) !== String(currentUserId || ''));
}
