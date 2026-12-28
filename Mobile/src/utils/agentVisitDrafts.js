import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

const STORAGE_KEY = 'kinbech_agent_visit_drafts';
const listeners = new Set();
let drafts = [];
let loaded = false;
let loadPromise = null;

function emit() {
  listeners.forEach((listener) => {
    try {
      listener(drafts);
    } catch {
      /* ignore */
    }
  });
}

async function persist() {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(drafts)).catch(() => {});
  emit();
}

export async function loadAgentVisitDrafts() {
  if (loaded) return drafts;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      drafts = Array.isArray(parsed) ? parsed : [];
    } catch {
      drafts = [];
    }
    loaded = true;
    emit();
    return drafts;
  })();
  return loadPromise;
}

export function getAgentVisitDrafts() {
  return drafts;
}

export function subscribeAgentVisitDrafts(listener) {
  listeners.add(listener);
  loadAgentVisitDrafts().then(() => listener(drafts));
  return () => listeners.delete(listener);
}

export function getAgentVisitDraft(id) {
  return drafts.find((item) => item.id === id) || null;
}

const hasGeo = (geo) => geo?.lat != null && geo?.lng != null && Number.isFinite(Number(geo.lat)) && Number.isFinite(Number(geo.lng));
const keepGeo = (next, prev) => (hasGeo(next) ? next : hasGeo(prev) ? prev : next ?? prev ?? null);

async function copyPhoto(draftId, key, uri) {
  if (!uri || String(uri).startsWith('http') || String(uri).startsWith('/uploads/')) return uri;
  if (String(uri).includes(`/agent-visit-drafts/${draftId}/`)) return uri;
  const root = new Directory(Paths.document, 'agent-visit-drafts');
  if (!root.exists) root.create();
  const folder = new Directory(root, draftId);
  if (!folder.exists) folder.create();
  const name = `${key}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
  const dest = new File(folder, name);
  try {
    const source = new File(uri);
    if (!source.exists) return uri;
    await source.copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

let writeChain = Promise.resolve();
function serial(work) {
  const run = writeChain.then(work, work);
  writeChain = run.catch(() => {});
  return run;
}

/** Merges into the stored draft. Saved GPS, photos and steps are never dropped by a partial write. */
export function saveAgentVisitDraft(draft) {
  return serial(async () => {
    await loadAgentVisitDrafts();
    const id = draft.id || `local-${Date.now()}`;
    const prev = drafts.find((item) => item.id === id) || {};
    const photos = { ...(prev.photos || {}) };
    const sources = { ...(prev.photoSources || {}) };
    for (const [key, uri] of Object.entries(draft.photos || {})) {
      if (!uri) continue;
      if (sources[key] === uri && photos[key]) continue;
      photos[key] = await copyPhoto(id, key, uri);
      sources[key] = uri;
    }
    const next = {
      ...prev,
      ...draft,
      id,
      serverId: draft.serverId || prev.serverId || null,
      targetId: draft.targetId || prev.targetId || null,
      shopId: draft.shopId || prev.shopId || null,
      startGeo: keepGeo(draft.startGeo, prev.startGeo),
      endGeo: keepGeo(draft.endGeo, prev.endGeo),
      startedAt: prev.startedAt || draft.startedAt || new Date().toISOString(),
      photos,
      photoSources: sources,
      steps: { ...(prev.steps || {}), ...(draft.steps || {}) },
      updatedAt: Date.now(),
      status: draft.status || 'draft',
    };
    drafts = prev.id ? drafts.map((item) => (item.id === id ? next : item)) : [next, ...drafts];
    await persist();
    return next;
  });
}

export function updateAgentVisitDraft(id, patch) {
  return serial(async () => {
    await loadAgentVisitDrafts();
    drafts = drafts.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: Date.now() } : item));
    await persist();
    return drafts.find((item) => item.id === id) || null;
  });
}

export function removeAgentVisitDraft(id) {
  return serial(async () => {
    await loadAgentVisitDrafts();
    drafts = drafts.filter((item) => item.id !== id);
    await persist();
  });
}

export function queuedAgentVisitDrafts() {
  return drafts.filter((item) => item.status === 'queued' || item.status === 'syncing' || (item.submit && item.status !== 'failed'));
}
