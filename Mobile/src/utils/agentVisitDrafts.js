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

async function copyPhoto(draftId, uri) {
  if (!uri || String(uri).startsWith('http') || String(uri).startsWith('/uploads/')) return uri;
  const root = new Directory(Paths.document, 'agent-visit-drafts');
  if (!root.exists) root.create();
  const folder = new Directory(root, draftId);
  if (!folder.exists) folder.create();
  const name = `photo-${Date.now()}.jpg`;
  const dest = new File(folder, name);
  try {
    const source = new File(uri);
    if (source.exists) await source.copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

export async function saveAgentVisitDraft(draft) {
  await loadAgentVisitDrafts();
  const id = draft.id || `local-${Date.now()}`;
  const photos = {};
  for (const [key, uri] of Object.entries(draft.photos || {})) {
    photos[key] = await copyPhoto(id, uri);
  }
  const next = { ...draft, id, photos, updatedAt: Date.now(), status: draft.status || 'draft' };
  const index = drafts.findIndex((item) => item.id === id);
  drafts = index >= 0 ? drafts.map((item) => (item.id === id ? next : item)) : [next, ...drafts];
  await persist();
  return next;
}

export async function updateAgentVisitDraft(id, patch) {
  await loadAgentVisitDrafts();
  drafts = drafts.map((item) => (item.id === id ? { ...item, ...patch, updatedAt: Date.now() } : item));
  await persist();
  return drafts.find((item) => item.id === id) || null;
}

export async function removeAgentVisitDraft(id) {
  await loadAgentVisitDrafts();
  drafts = drafts.filter((item) => item.id !== id);
  await persist();
}

export function queuedAgentVisitDrafts() {
  return drafts.filter((item) => item.status === 'queued' || item.status === 'draft');
}
