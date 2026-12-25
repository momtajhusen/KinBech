import i18n from 'i18next';
import { Linking, Platform, Share } from 'react-native';
import { STOREFRONT_BASE_URL } from '../config/storefront';

export const SPOT_TYPE_ICONS = {
  police: 'shield-checkmark',
  mall: 'storefront',
  supermarket: 'cart',
  public: 'people',
  bank: 'business',
  other: 'location',
};

export const SPOT_ISSUES = ['unsafe_area', 'poor_lighting', 'closed', 'hard_to_find', 'harassment', 'other'];

/** Same site as listing share links, so the link opens the website's /meet page. */
export function spotShareUrl(spot) {
  return `${STOREFRONT_BASE_URL}/meet/${spot?.id}`;
}

export function spotDirectionsUrl(spot) {
  return spot?.directionsUrl || `https://www.google.com/maps/dir/?api=1&destination=${spot?.lat},${spot?.lng}`;
}

/** Google Maps directions; Apple Maps when Google's link cannot open on iOS. */
export async function openDirections(spot) {
  if (spot?.lat == null || spot?.lng == null) return false;
  const google = spotDirectionsUrl(spot);
  try {
    await Linking.openURL(google);
    return true;
  } catch {
    if (Platform.OS !== 'ios') return false;
    try {
      await Linking.openURL(`http://maps.apple.com/?daddr=${spot.lat},${spot.lng}`);
      return true;
    } catch {
      return false;
    }
  }
}

export function shareSpot(spot) {
  const url = spotShareUrl(spot);
  return Share.share({
    message: i18n.t('safeSpots.shareMessage', { name: spot.name, area: spot.area, url }),
    url,
  }).catch(() => null);
}

/** green / amber / red for the safety score pill. */
export function scoreTone(spot, colors) {
  if (spot?.flagged) return colors.error;
  const score = Number(spot?.safetyScore) || 0;
  if (score >= 75) return colors.success;
  if (score >= 60) return colors.warning;
  return colors.error;
}

export function formatKm(km) {
  if (km == null) return '';
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`;
}
