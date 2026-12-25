import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, getAuthToken } from './api';

const AREAS_KEY = 'kb_saved_deal_areas_v1';
const RADIUS_KEY = 'kb_deal_map_radius_v1';
export const DEFAULT_RADIUS_KM = 15;
export const RADIUS_OPTIONS = [5, 10, 15, 25, 50];

export async function loadSavedAreas() {
  try {
    const raw = await AsyncStorage.getItem(AREAS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeLocal(areas) {
  try {
    await AsyncStorage.setItem(AREAS_KEY, JSON.stringify(areas));
  } catch {
    /* ignore storage errors */
  }
}

/** Saves on the phone, then on the account when signed in; the phone copy is the offline cache. */
export async function saveAreasList(areas) {
  await writeLocal(areas);
  if (getAuthToken()) api.saveDealAreas(areas).catch(() => {});
  return areas;
}

/**
 * Merges the account's areas with the ones on this phone (areas saved before sign-in or offline
 * are kept), stores the result on both sides and returns it. Signed out: the phone copy.
 */
export async function syncSavedAreas() {
  const local = await loadSavedAreas();
  if (!getAuthToken()) return local;
  const { data, error } = await api.getDealAreas();
  if (error || !Array.isArray(data?.areas)) return local;
  const byId = new Map();
  [...data.areas, ...local].forEach((area) => {
    if (area?.id && !byId.has(area.id)) byId.set(area.id, area);
  });
  const merged = [...byId.values()].sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0)).slice(0, 15);
  await writeLocal(merged);
  const remoteIds = data.areas.map((a) => a.id).join('|');
  if (merged.map((a) => a.id).join('|') !== remoteIds) api.saveDealAreas(merged).catch(() => {});
  return merged;
}

/** On sign-out or account switch: the list belongs to the account, not the phone. */
export async function clearSavedAreasCache() {
  await AsyncStorage.removeItem(AREAS_KEY).catch(() => {});
}

export async function addSavedArea({ name, lat, lng, radiusKm = DEFAULT_RADIUS_KM, alertsEnabled = true }) {
  const existing = await loadSavedAreas();
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(name || '').trim().slice(0, 60),
    lat: Number(lat),
    lng: Number(lng),
    radiusKm: Number(radiusKm) || DEFAULT_RADIUS_KM,
    alertsEnabled: Boolean(alertsEnabled),
    savedAt: Date.now(),
  };
  const next = [item, ...existing].slice(0, 15);
  await saveAreasList(next);
  return { item, list: next };
}

export async function toggleSavedAreaAlerts(id) {
  const existing = await loadSavedAreas();
  const next = existing.map((a) => (a.id === id ? { ...a, alertsEnabled: !a.alertsEnabled } : a));
  await saveAreasList(next);
  return next;
}

export async function removeSavedArea(id) {
  const existing = await loadSavedAreas();
  const next = existing.filter((a) => a.id !== id);
  await saveAreasList(next);
  return next;
}

export async function loadPreferredRadius() {
  try {
    const raw = await AsyncStorage.getItem(RADIUS_KEY);
    const n = Number(raw);
    return RADIUS_OPTIONS.includes(n) ? n : DEFAULT_RADIUS_KM;
  } catch {
    return DEFAULT_RADIUS_KM;
  }
}

export async function savePreferredRadius(km) {
  const val = RADIUS_OPTIONS.includes(Number(km)) ? Number(km) : DEFAULT_RADIUS_KM;
  try {
    await AsyncStorage.setItem(RADIUS_KEY, String(val));
  } catch {
    /* ignore */
  }
  return val;
}
