import AsyncStorage from '@react-native-async-storage/async-storage';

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

export async function saveAreasList(areas) {
  try {
    await AsyncStorage.setItem(AREAS_KEY, JSON.stringify(areas));
  } catch {
    /* ignore storage errors */
  }
  return areas;
}

export async function addSavedArea({ name, lat, lng, radiusKm = DEFAULT_RADIUS_KM, alertsEnabled = true }) {
  const existing = await loadSavedAreas();
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(name || 'Saved Area').trim().slice(0, 60),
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
