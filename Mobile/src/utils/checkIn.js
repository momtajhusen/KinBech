export const CHECKIN_COLORS = ['#EA580C', '#F59E0B'];
export const CHECKIN_ACCENT = '#EA580C';

/** Quick client check before spending a GPS fix and a request on a random QR. */
export function looksLikeCheckInCode(data) {
  return /checkin\/[a-f0-9]{24}/i.test(String(data || ''));
}

/** "Rs 25" or "2 boosts" for a reward / config. */
export function rewardLabel(reward, t, formatPrice) {
  if (!reward) return '';
  const type = reward.type || reward.rewardType;
  const amount = reward.amount ?? (type === 'boost' ? reward.boostCredits : reward.creditAmount);
  return type === 'boost' ? t('checkIn.boostReward', { count: amount }) : formatPrice(amount);
}

const ERROR_KEYS = {
  BAD_QR: 'checkIn.errBadQr',
  SHOP_NOT_FOUND: 'checkIn.errShopGone',
  OWN_SHOP: 'checkIn.errOwnShop',
  NO_SHOP_LOCATION: 'checkIn.errNoShopLocation',
  NO_GPS: 'checkIn.errNoGps',
  LOW_ACCURACY: 'checkIn.errLowAccuracy',
  MOCKED: 'checkIn.errMocked',
  TOO_FAR: 'checkIn.errTooFar',
  WEEKLY_LIMIT: 'checkIn.errWeekly',
  DEVICE_LIMIT: 'checkIn.errDevice',
  DAILY_CAP: 'checkIn.errDailyCap',
  DISABLED: 'checkIn.errDisabled',
};

/** Translated title + body for a failed check-in response. */
export function checkInError(data, fallback, t, formatWhen) {
  const code = data?.code;
  const key = ERROR_KEYS[code];
  if (!key) return { code: '', icon: 'alert-circle', title: t('checkIn.errTitle'), body: data?.message || fallback || t('checkIn.errGeneric') };
  const when = data?.nextEligibleAt ? formatWhen(data.nextEligibleAt) : '';
  const icons = { TOO_FAR: 'navigate', WEEKLY_LIMIT: 'calendar', DEVICE_LIMIT: 'phone-portrait', DAILY_CAP: 'time', MOCKED: 'warning', DISABLED: 'pause-circle' };
  return {
    code,
    icon: icons[code] || 'alert-circle',
    title: t(`${key}Title`),
    body: t(key, { distance: data?.distanceMeters, radius: data?.radiusMeters, when }),
  };
}

/** "Mon 30 Dec, 4:15 PM" in the phone's locale. */
export function formatDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const hours = d.getHours();
  const time = `${hours % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]}, ${time}`;
}
