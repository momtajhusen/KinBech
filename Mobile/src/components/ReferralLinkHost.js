import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { clearPendingReferral, getPendingReferral, watchReferralLinks } from '../services/referralLink';

/**
 * Remembers the code from a /ref/CODE link and applies it once the user is signed in.
 * A code the server rejects (own code, already referred, abuse checks) is dropped; network errors retry later.
 */
export default function ReferralLinkHost() {
  const { isLoggedIn, user, refreshUser } = useAuth();
  const [pending, setPending] = useState('');
  const applying = useRef(false);

  useEffect(() => {
    getPendingReferral().then((code) => code && setPending(code));
    return watchReferralLinks(setPending);
  }, []);

  useEffect(() => {
    if (!pending || !isLoggedIn || !user || applying.current) return;
    if (user.referredBy || user.referralCode === pending) {
      clearPendingReferral();
      setPending('');
      return;
    }
    applying.current = true;
    api
      .applyReferral(pending)
      .then(async ({ error, status, data }) => {
        if (error && !(status >= 400 && status < 500 && status !== 401)) return;
        await clearPendingReferral();
        setPending('');
        if (data?.user) await refreshUser();
      })
      .finally(() => {
        applying.current = false;
      });
  }, [pending, isLoggedIn, user, refreshUser]);

  return null;
}
