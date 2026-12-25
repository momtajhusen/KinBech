import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';
import { NEPAL_LOCATIONS, haversineKm } from '../utils/locations';

const PLACES_KEY = '@kinbech_places_v1';
const MANUAL_KEY = '@kinbech_manual_place_v1';
const PLACES_TTL_MS = 24 * 60 * 60 * 1000;

let placesMemory = null;

function cleanPlaces(list) {
  return (Array.isArray(list) ? list : [])
    .map((place) => ({
      name: String(place?.name || '').trim(),
      lat: Number(place?.lat),
      lng: Number(place?.lng),
      kind: place?.kind === 'area' ? 'area' : 'city',
    }))
    .filter((place) => place.name && Number.isFinite(place.lat) && Number.isFinite(place.lng));
}

/** Server list (cities + neighbourhoods with meetup spots); the bundled city list when offline. */
export async function loadPlaces({ refresh = false } = {}) {
  if (placesMemory && !refresh && Date.now() - placesMemory.fetchedAt < PLACES_TTL_MS) return placesMemory.places;
  if (!placesMemory) {
    try {
      const raw = await AsyncStorage.getItem(PLACES_KEY);
      const cached = raw ? JSON.parse(raw) : null;
      const places = cleanPlaces(cached?.places);
      if (places.length) placesMemory = { places, fetchedAt: Number(cached.fetchedAt) || 0 };
    } catch {
      // A broken cache just means we fetch again.
    }
    if (placesMemory && !refresh && Date.now() - placesMemory.fetchedAt < PLACES_TTL_MS) return placesMemory.places;
  }
  const { data } = await api.getPlaces();
  const places = cleanPlaces(data?.places);
  if (places.length) {
    placesMemory = { places, fetchedAt: Date.now() };
    AsyncStorage.setItem(PLACES_KEY, JSON.stringify(placesMemory)).catch(() => {});
    return places;
  }
  return placesMemory?.places || cleanPlaces(NEPAL_LOCATIONS);
}

export function getPlacesNow() {
  return placesMemory?.places || cleanPlaces(NEPAL_LOCATIONS);
}

/** Name match first, then nearest to `coords` when known. */
export function searchPlaces(places, query, coords) {
  const q = String(query || '').trim().toLowerCase();
  let list = places.slice();
  if (q) {
    const words = q.split(/\s+/).filter(Boolean);
    list = list
      .map((place) => {
        const name = place.name.toLowerCase();
        let score = name.startsWith(q) ? 60 : 0;
        for (const word of words) {
          if (name.split(/[,\s]+/).some((token) => token.startsWith(word))) score += 20;
          else if (name.includes(word)) score += 8;
        }
        return { place, score };
      })
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((row) => row.place);
  }
  if (coords?.lat != null && coords?.lng != null) {
    list = list.map((place) => ({ ...place, distanceKm: haversineKm(coords.lat, coords.lng, place.lat, place.lng) }));
    if (!q) list.sort((a, b) => a.distanceKm - b.distanceKm);
  }
  return list;
}

export function nearestPlaceName(coords) {
  if (coords?.lat == null || coords?.lng == null) return '';
  return searchPlaces(getPlacesNow(), '', coords)[0]?.name || '';
}

/** The area the user picked by hand. It wins over GPS until they choose "Use my location" again. */
export async function loadManualPlace() {
  try {
    const raw = await AsyncStorage.getItem(MANUAL_KEY);
    const place = raw ? JSON.parse(raw) : null;
    return place?.name && Number.isFinite(place.lat) && Number.isFinite(place.lng) ? place : null;
  } catch {
    return null;
  }
}

export async function saveManualPlace(place) {
  const value = { name: place.name, lat: Number(place.lat), lng: Number(place.lng) };
  await AsyncStorage.setItem(MANUAL_KEY, JSON.stringify(value)).catch(() => {});
  return value;
}

export async function clearManualPlace() {
  await AsyncStorage.removeItem(MANUAL_KEY).catch(() => {});
}
