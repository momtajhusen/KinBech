import { Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, getAuthToken } from '../services/api';

const PACKAGE_NAME = Constants.expoConfig?.android?.package || 'com.codersalpha.kinbech';
const QUERY = `id=${PACKAGE_NAME}&showAllReviews=true`;

export const PLAY_STORE_REVIEW_URL = `market://details?${QUERY}`;
export const PLAY_STORE_REVIEW_WEB_URL = `https://play.google.com/store/apps/details?${QUERY}`;

/** Opens the KinBech Play Store listing on its reviews section. */
export async function openPlayStoreReview() {
  if (Platform.OS === 'android') {
    try {
      await Linking.openURL(PLAY_STORE_REVIEW_URL);
      return true;
    } catch {
      // No Play Store app on this device.
    }
  }
  try {
    await Linking.openURL(PLAY_STORE_REVIEW_WEB_URL);
    return true;
  } catch {
    return false;
  }
}

/** Mirrors Backend/src/utils/reviewText.js so spacing and case don't hide a repeat. */
export function normalizeReviewText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.!?।,]+$/u, '');
}

const storageKey = (userId) => `kinbech.appReviews.${userId || 'guest'}`;

async function readLocalReviews(userId) {
  try {
    const rows = JSON.parse((await AsyncStorage.getItem(storageKey(userId))) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function rememberLocalReview(userId, rows, text, rating) {
  const key = normalizeReviewText(text);
  if (rows.some((row) => row.key === key)) return;
  try {
    await AsyncStorage.setItem(storageKey(userId), JSON.stringify([...rows, { key, rating }].slice(-100)));
  } catch {
    // The server copy is the source of truth for signed-in users.
  }
}

/**
 * Saves the review text and rating once per user.
 * Returns 'saved', 'duplicate', or 'failed'.
 */
export async function submitAppReview({ userId, text, rating }) {
  const key = normalizeReviewText(text);
  const rows = await readLocalReviews(userId);
  if (rows.some((row) => row.key === key)) return 'duplicate';

  if (userId && getAuthToken()) {
    const { data, error } = await api.createAppReview({ text: String(text).trim(), rating });
    if (data?.code === 'DUPLICATE_REVIEW') {
      await rememberLocalReview(userId, rows, text, rating);
      return 'duplicate';
    }
    if (error) return 'failed';
  }

  await rememberLocalReview(userId, rows, text, rating);
  return 'saved';
}
