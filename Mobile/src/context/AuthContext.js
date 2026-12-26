import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { adoptSession, api, getAuthToken, onAuthTokenChange, setAuthToken } from '../services/api';
import { closeParkedSessions, openLinkedAccount } from '../services/accountSwitch';
import {
  dropSavedAccount,
  openSavedAccount,
  otherSavedAccounts,
  rememberCurrentAccount,
  saveClaimedAccount,
} from '../services/savedAccounts';
import { accountIdOf, clearSavedAccounts, listSavedAccounts } from '../services/tokenStorage';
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

  // api.js refreshes tokens silently; mirror them here, or sign out when the session ended.
  useEffect(
    () =>
      onAuthTokenChange((nextToken) => {
        if (nextToken) {
          setToken(nextToken);
          return;
        }
        (async () => {
          const currentId = accountIdOf(user);
          if (currentId) await dropSavedAccount(currentId, { signOut: false });
          const others = await otherSavedAccounts(currentId);
          for (const row of others) {
            try {
              const next = await openSavedAccount(null, row.userId);
              clearOfflineCache().catch(() => {});
              clearSavedAreasCache();
              clearMemoryCache();
              forgetDeviceTokenSync();
              setToken(next.token);
              setUser(next.user);
              await writeToken(next.token);
              await AsyncStorage.setItem(USER_KEY, JSON.stringify(next.user));
              return;
            } catch {
              await dropSavedAccount(row.userId, { signOut: false });
            }
          }
          const deviceToken = getDeviceToken();
          if (deviceToken) api.logout(deviceToken, null).catch(() => {});
          setToken(null);
          setUser(null);
          clearToken().catch(() => {});
          closeParkedSessions().catch(() => {});
          clearSavedAccounts().catch(() => {});
          AsyncStorage.removeItem(USER_KEY).catch(() => {});
          clearOfflineCache().catch(() => {});
          clearSavedAreasCache();
          clearMemoryCache();
          resetToLogin();
        })().catch(() => {});
      }),
    [user]
  );

  const value = useMemo(
    () => ({
      token,
      user,
      ready,
      onboarded,
      isLoggedIn: Boolean(token),
      async saveSession(nextToken, nextUser) {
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
        if (others.length) {
          if (sessionToken) api.logout('', sessionToken).catch(() => {});
          if (currentId) await dropSavedAccount(currentId, { signOut: false });
          const next = await openSavedAccount(null, others[0].userId);
          clearOfflineCache().catch(() => {});
          clearSavedAreasCache();
          clearMemoryCache();
          forgetDeviceTokenSync();
          setToken(next.token);
          setUser(next.user);
          await writeToken(next.token);
          await AsyncStorage.setItem(USER_KEY, JSON.stringify(next.user));
          return { switched: true, user: next.user };
        }
        const knownDevice = getDeviceToken();
        // The server unlinks this phone only when it gets the FCM token; otherwise calls keep ringing here.
        (knownDevice ? Promise.resolve(knownDevice) : getFCMToken())
          .then((deviceToken) => api.logout(deviceToken || '', sessionToken))
          .catch(() => {});
        forgetDeviceTokenSync();
        closeParkedSessions().catch(() => {});
        const saved = await listSavedAccounts();
        saved.forEach((row) => {
          if (row.token && row.token !== sessionToken) api.logout('', row.token).catch(() => {});
        });
        await clearSavedAccounts();
        signOutGoogle();
        setAuthToken(null);
        setToken(null);
        setUser(null);
        await clearToken();
        await AsyncStorage.removeItem(USER_KEY);
        clearOfflineCache().catch(() => {});
        clearSavedAreasCache();
        clearMemoryCache();
        return { switched: false };
      },
      async completeOnboarding() {
        setOnboarded(true);
        await AsyncStorage.setItem(ONBOARD_KEY, '1');
      },
    }),
    [token, user, ready, onboarded]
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
