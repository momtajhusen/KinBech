import { api, getAuthToken } from '../services/api';

/** Record a submitted search. Typing-pause searches must not call this. */
export function recordSubmittedDemand(query, { category, lat, lng } = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim();
  if (q.length < 2 || !getAuthToken()) return;
  api.recordDemand({
    q,
    category: category || undefined,
    lat: lat ?? undefined,
    lng: lng ?? undefined,
  }).catch(() => {});
}
