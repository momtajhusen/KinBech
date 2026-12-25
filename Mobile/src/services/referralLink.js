import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';

const PENDING_KEY = 'kinbech_pending_referral';
const PENDING_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const REFERRAL_LINK_BASE = 'https://kinbech.codersalpha.com/ref/';

/** Code from https://kinbech.codersalpha.com/ref/CODE or kinbech://ref/CODE, else ''. */
export function referralCodeFromUrl(url) {
  const match = String(url || '').match(/(?:^kinbech:\/\/|\/)ref\/([A-Za-z0-9]{4,20})(?:[/?#]|$)/);
  return match ? match[1].toUpperCase() : '';
}

export function referralLinkFor(code) {
  return code ? `${REFERRAL_LINK_BASE}${encodeURIComponent(code)}` : '';
}

export async function savePendingReferral(code) {
  if (!code) return;
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify({ code, savedAt: Date.now() })).catch(() => {});
}

export async function getPendingReferral() {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) || 'null');
    if (!parsed?.code) return '';
    if (Date.now() - Number(parsed.savedAt || 0) > PENDING_TTL_MS) {
      await AsyncStorage.removeItem(PENDING_KEY);
      return '';
    }
    return parsed.code;
  } catch {
    return '';
  }
}

export function clearPendingReferral() {
  return AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
}

/** Saves a code from the link that opened the app (cold start or while running). Returns unsubscribe. */
export function watchReferralLinks(onCode) {
  const handle = async (url) => {
    const code = referralCodeFromUrl(url);
    if (!code) return;
    await savePendingReferral(code);
    onCode?.(code);
  };
  Linking.getInitialURL().then(handle).catch(() => {});
  const subscription = Linking.addEventListener('url', ({ url }) => handle(url));
  return () => subscription.remove();
}
