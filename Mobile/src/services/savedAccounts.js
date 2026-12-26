import { api, adoptSession, getSessionTokens } from './api';
import {
  accountIdOf,
  listSavedAccounts,
  readSavedAccount,
  removeSavedAccount,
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

async function resumeSaved(account) {
  let { token, refreshToken } = account;
  let result = await api.meAs(token);
  if (!result.data?.user && result.data?.code === 'TOKEN_EXPIRED' && refreshToken) {
    const refreshed = await api.refreshAs(refreshToken);
    if (!refreshed.data?.token) return null;
    token = refreshed.data.token;
    refreshToken = refreshed.data.refreshToken || refreshToken;
    await writeSavedAccount({ ...account, token, refreshToken });
    result = await api.meAs(token);
  }
  const user = result.data?.user;
  if (!user || accountIdOf(user) !== String(account.userId)) return null;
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
