import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { adoptSession, api, getAuthToken, getSessionTokens, onAuthTokenChange, setAuthToken } from '../services/api';
import { closeParkedSessions, openLinkedAccount } from '../services/accountSwitch';
import {
  dropSavedAccount,
  openSavedAccount,
  otherSavedAccounts,
  rememberCurrentAccount,
  saveClaimedAccount,
} from '../services/savedAccounts';
import { accountIdOf, clearSavedAccounts, listSavedAccounts, syncSessionCopies } from '../services/tokenStorage';
import { isOnline, onReconnect } from '../services/connectivity';
import { shareSignedInWithNative } from '../services/callReadiness';
import { signOutGoogle } from '../services/googleAuth';
import { forgetDeviceTokenSync, getDeviceToken, getFCMToken } from '../services/notifications';
import { clearToken, readToken, writeToken } from '../services/tokenStorage';
import { resetToLogin } from '../navigation/navigationRef';
import { setDisplayCurrency } from '../utils/currency';
import { setCacheAudience } from '../utils/homeListingsCache';
import { clearOfflineCache } from '../services/offlineCache';
import { clearSavedAreasCache } from '../services/savedAreas';
import { clearMemoryCache } from '../services/swrCache';

const USER_KEY = 'kinbech_user';
const ONBOARD_KEY = 'kinbech_onboarded';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [onboarded, setOnboarded] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const storedToken = await readToken();
        const [[, storedUser], [, storedOnboard]] =
          await AsyncStorage.multiGet([USER_KEY, ONBOARD_KEY]);

        if (cancelled) return;

        setOnboarded(storedOnboard === '1');

        if (storedToken) {
          setAuthToken(storedToken);
          setToken(storedToken);
          if (storedUser) {
            try {
              setUser(JSON.parse(storedUser));
            } catch (_error) {
              // ignore
            }
          }

          const { data, error, status } = await api.me();
          if (cancelled) return;
          // A phone woken by a call push often has no network yet; only a server rejection ends the session.
          const rejected = status >= 400 && status < 500 && ![408, 425, 429].includes(status);
          if (data?.user) {
            if (data.token) {
              setAuthToken(data.token);
              setToken(data.token);
              await writeToken(data.token);
            }
            setUser(data.user);
            await AsyncStorage.setItem(USER_KEY, JSON.stringify(data.user));
            await rememberCurrentAccount(data.user);
          } else if (error && rejected) {
            setAuthToken(null);
            setToken(null);
            setUser(null);
            await clearToken();
            await AsyncStorage.removeItem(USER_KEY);
          }
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    shareSignedInWithNative(Boolean(token));
    // Phones signed out by older builds stayed linked to the last account and kept getting its calls.
    if (!token) {
      getFCMToken()
        .then((deviceToken) => deviceToken && api.logout(deviceToken, null))
        .catch(() => {});
    }
  }, [ready, token]);

  useEffect(() => {
    setDisplayCurrency(user?.preferences?.currency);
  }, [user?.preferences?.currency]);

  useEffect(() => {
    setCacheAudience(user?.isTester ? 'test' : 'public');
  }, [user?.isTester]);

  const applyNextAccount = useCallback(async (next) => {
    clearOfflineCache().catch(() => {});
    clearSavedAreasCache();
    clearMemoryCache();
    forgetDeviceTokenSync();
    setToken(next.token);
    setUser(next.user);
    await writeToken(next.token);
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(next.user));
  }, []);

  /** Opens the next saved account; a network failure keeps it saved for a later try. */
  const openNextAccount = useCallback(async (exceptId) => {
    for (const row of await otherSavedAccounts(exceptId)) {
      try {
        await applyNextAccount(await openSavedAccount(null, row.userId));
        return 'opened';
      } catch (error) {
        if (error?.retryable) return 'offline';
        await dropSavedAccount(row.userId, { signOut: false });
      }
    }
    return 'none';
  }, [applyNextAccount]);

  const stopWaitingRef = useRef(null);
  const openWhenOnline = useCallback((exceptId) => {
    stopWaitingRef.current?.();
    let busy = false;
    const attempt = async () => {
      if (busy) return;
      if (getAuthToken()) {
        stop();
        return;
      }
      if (!isOnline()) return;
      busy = true;
      const result = await openNextAccount(exceptId).catch(() => 'offline');
      busy = false;
      if (result !== 'offline') stop();
    };
    const offReconnect = onReconnect(attempt);
    const timer = setInterval(attempt, 30000);
    function stop() {
      offReconnect();
      clearInterval(timer);
      if (stopWaitingRef.current === stop) stopWaitingRef.current = null;
    }
    stopWaitingRef.current = stop;
  }, [openNextAccount]);

  useEffect(() => () => stopWaitingRef.current?.(), []);

  // Saved accounts left waiting while offline are reopened on the next start.
  useEffect(() => {
    if (!ready || getAuthToken()) return;
    otherSavedAccounts('').then((rows) => {
      if (!rows.length || getAuthToken()) return;
      openNextAccount('').then((result) => {
        if (result === 'offline') openWhenOnline('');
      }).catch(() => {});
    }).catch(() => {});
  }, [ready, openNextAccount, openWhenOnline]);

  // api.js refreshes tokens silently; mirror them here, or sign out when the session ended.
  useEffect(
    () =>
      onAuthTokenChange((nextToken) => {
        if (nextToken) {
          setToken(nextToken);
          getSessionTokens().then((tokens) => syncSessionCopies(tokens.token, tokens.refreshToken)).catch(() => {});
          return;
        }
        (async () => {
          const currentId = accountIdOf(user);
          if (currentId) await dropSavedAccount(currentId, { signOut: false });
          const opened = await openNextAccount(currentId);
          if (opened === 'opened') return;
          const keepOthers = opened === 'offline';
          if (keepOthers) openWhenOnline(currentId);
          const deviceToken = getDeviceToken();
          if (deviceToken) api.logout(deviceToken, null).catch(() => {});
          setToken(null);
          setUser(null);
          clearToken().catch(() => {});
          if (!keepOthers) {
            closeParkedSessions().catch(() => {});
            clearSavedAccounts().catch(() => {});
          }
          AsyncStorage.removeItem(USER_KEY).catch(() => {});
          clearOfflineCache().catch(() => {});
          clearSavedAreasCache();
          clearMemoryCache();
          resetToLogin();
        })().catch(() => {});
      }),
    [user, openNextAccount, openWhenOnline]
  );

  const value = useMemo(
    () => ({
      token,
      user,
      ready,
      onboarded,
      isLoggedIn: Boolean(token),
      async saveSession(nextToken, nextUser) {
        stopWaitingRef.current?.();
        setAuthToken(nextToken);
        setToken(nextToken);
        setUser(nextUser);
        await writeToken(nextToken);
        await AsyncStorage.setItem(USER_KEY, JSON.stringify(nextUser));
        await rememberCurrentAccount(nextUser);
      },
      async refreshUser() {
        const { data, error } = await api.me();
        if (data?.user && !error) {
          if (data.token) {
            setAuthToken(data.token);
            setToken(data.token);
            await writeToken(data.token);
          }
          setUser(data.user);
          await AsyncStorage.setItem(USER_KEY, JSON.stringify(data.user));
          await rememberCurrentAccount(data.user);
          return { user: data.user, error: null };
        }
        return { user: null, error };
      },
      /** Open the admin or seller account on the same Google email without signing out. */
      async switchAccount(target) {
        const next = await openLinkedAccount(user, target);
        if (next.cancelled) return next;
        await adoptSession(next.token, next.refreshToken);
        clearOfflineCache().catch(() => {});
        clearSavedAreasCache();
        clearMemoryCache();
        forgetDeviceTokenSync();
        setToken(next.token);
        setUser(next.user);
        await writeToken(next.token);
        await AsyncStorage.setItem(USER_KEY, JSON.stringify(next.user));
        await rememberCurrentAccount(next.user);
        return { user: next.user };
      },
      async switchSavedAccount(userId) {
        if (String(userId) === accountIdOf(user)) return { user };
        const next = await openSavedAccount(user, userId);
        clearOfflineCache().catch(() => {});
        clearSavedAreasCache();
        clearMemoryCache();
        forgetDeviceTokenSync();
        setToken(next.token);
        setUser(next.user);
        await writeToken(next.token);
        await AsyncStorage.setItem(USER_KEY, JSON.stringify(next.user));
        return { user: next.user };
      },
      async addClaimedAccount(claimed) {
        if (accountIdOf(claimed?.user) === accountIdOf(user)) {
          throw new Error('This account is already open.');
        }
        const next = await saveClaimedAccount(user, claimed);
        clearOfflineCache().catch(() => {});
        clearSavedAreasCache();
        clearMemoryCache();
        forgetDeviceTokenSync();
        setToken(next.token);
        setUser(next.user);
        await writeToken(next.token);
        await AsyncStorage.setItem(USER_KEY, JSON.stringify(next.user));
        return { user: next.user };
      },
      async removeAccountFromPhone(userId) {
        if (String(userId) === accountIdOf(user)) {
          throw new Error('Switch to another account before removing this one.');
        }
        await dropSavedAccount(userId, { signOut: true });
      },
      async logout() {
        const sessionToken = getAuthToken();
        const currentId = accountIdOf(user);
        const others = await otherSavedAccounts(currentId);
        let next = null;
        let keepOthers = false;
        for (const row of others) {
          try {
            next = await openSavedAccount(null, row.userId);
            break;
          } catch (error) {
            if (error?.retryable) {
              keepOthers = true;
              break;
            }
            await dropSavedAccount(row.userId, { signOut: false });
          }
        }
        if (others.length && currentId) await dropSavedAccount(currentId, { signOut: false });
        if (next) {
          if (sessionToken) api.logout('', sessionToken).catch(() => {});
          await applyNextAccount(next);
          return { switched: true, user: next.user };
        }
        const knownDevice = getDeviceToken();
        // The server unlinks this phone only when it gets the FCM token; otherwise calls keep ringing here.
        (knownDevice ? Promise.resolve(knownDevice) : getFCMToken())
          .then((deviceToken) => api.logout(deviceToken || '', sessionToken))
          .catch(() => {});
        forgetDeviceTokenSync();
        if (!keepOthers) {
          closeParkedSessions().catch(() => {});
          const saved = await listSavedAccounts();
          saved.forEach((row) => {
            if (row.token && row.token !== sessionToken) api.logout('', row.token).catch(() => {});
          });
          await clearSavedAccounts();
        }
        signOutGoogle();
        setAuthToken(null);
        setToken(null);
        setUser(null);
        await clearToken();
        await AsyncStorage.removeItem(USER_KEY);
        clearOfflineCache().catch(() => {});
        clearSavedAreasCache();
        clearMemoryCache();
        if (keepOthers) openWhenOnline(currentId);
        return { switched: false };
      },
      async completeOnboarding() {
        setOnboarded(true);
        await AsyncStorage.setItem(ONBOARD_KEY, '1');
      },
    }),
    [token, user, ready, onboarded, applyNextAccount, openWhenOnline]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
