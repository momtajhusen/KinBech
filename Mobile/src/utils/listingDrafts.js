import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

const STORAGE_KEY = 'kinbech_shop_listing_drafts';
const MODE_KEY = 'kinbech_shop_listing_draft_mode';
const listeners = new Set();

let drafts = [];
let loaded = false;
let loadPromise = null;

function emit() {
  listeners.forEach((listener) => {
    try {
      listener(drafts);
    } catch {
      /* a listener must not break the queue */
    }
  });
}

async function persist() {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(drafts)).catch(() => {});
  emit();
}

export async function loadListingDrafts() {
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

export function getListingDrafts() {
  return drafts;
}

export function subscribeListingDrafts(listener) {
  listeners.add(listener);
  loadListingDrafts().then(() => listener(drafts));
  return () => listeners.delete(listener);
}

export function getListingDraft(id) {
  return drafts.find((item) => item.id === id) || null;
}

export async function readDraftMode() {
  try {
    return (await AsyncStorage.getItem(MODE_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function writeDraftMode(on) {
  await AsyncStorage.setItem(MODE_KEY, on ? '1' : '0').catch(() => {});
}

async function copyDraftPhotos(draftId, uris) {
  const root = new Directory(Paths.document, 'shop-listing-drafts');
  if (!root.exists) root.create();
  const folder = new Directory(root, draftId);
  if (!folder.exists) folder.create();
  const saved = [];
  for (let index = 0; index < uris.length; index += 1) {
    const sourceUri = uris[index];
    try {
      const source = new File(sourceUri);
      const dest = new File(folder, `photo-${index}.jpg`);
      if (dest.exists) dest.delete();
      await source.copy(dest);
      saved.push(dest.uri);
    } catch {
      saved.push(sourceUri);
    }
  }
  return saved;
}

function deleteDraftFiles(draftId) {
  try {
    const folder = new Directory(Paths.document, 'shop-listing-drafts', draftId);
    if (folder.exists) folder.delete();
  } catch {
    /* files may already be gone */
  }
}

/** Queues photos and returns at once so the sell screen can reset for the next item. */
export async function enqueueListingDraft({ photoUris, shopId, price = '', stock = '' }) {
  await loadListingDrafts();
  const id = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const draft = {
    id,
    shopId: shopId || null,
    photoUris: [...photoUris],
    status: 'queued',
    error: '',
    form: {
      price: String(price || '').replace(/[^\d]/g, ''),
      stock: String(stock || '').replace(/[^\d]/g, ''),
    },
    photoKeys: [],
    imageFlag: null,
    photosReady: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  drafts = [draft, ...drafts];
  persist();
  copyDraftPhotos(id, photoUris)
    .then((saved) => updateListingDraft(id, { photoUris: saved, photosReady: true }))
    .catch(() => updateListingDraft(id, { photosReady: true }));
  return draft;
}

/** Turns spreadsheet rows into local drafts. Photos are added later on the drafts screen. */
export async function enqueueImportedDrafts({ items, shopId }) {
  await loadListingDrafts();
  const created = [];
  const rows = Array.isArray(items) ? items : [];
  for (let index = 0; index < rows.length; index += 1) {
    const item = rows[index] || {};
    const title = String(item.title || '').trim();
    if (!title) continue;
    const id = `draft-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
    created.push({
      id,
      shopId: shopId || null,
      photoUris: [],
      status: 'ready',
      error: '',
      imported: true,
      form: {
        title,
        description: String(item.description || ''),
        specs: '',
        searchWords: [],
        category: String(item.category || ''),
        condition: 'New',
        price: String(item.price || '').replace(/[^\d]/g, ''),
        stock: String(item.stock || '').replace(/[^\d]/g, ''),
        brand: String(item.brand || ''),
        sku: String(item.sku || ''),
        scheduledAt: String(item.scheduledAt || ''),
      },
      photoKeys: [],
      imageFlag: null,
      photosReady: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  if (!created.length) return [];
  drafts = [...created, ...drafts];
  await persist();
  return created;
}

/** Rate-list lines become local store drafts. A shaky line keeps an empty rate and a check tag. */
export async function enqueueRateListDrafts({ lines, shopId }) {
  const items = (Array.isArray(lines) ? lines : []).map((line) => {
    const unit = String(line.unit || '').trim();
    const raw = String(line.raw || '').trim();
    const description = [unit ? `Unit: ${unit}` : '', raw ? `Rate list: ${raw}` : ''].filter(Boolean).join('\n');
    return {
      title: String(line.name || raw || '').trim(),
      description,
      price: line.check ? '' : line.rate,
      stock: line.stock || '',
      checkNeeded: Boolean(line.check),
      checkReason: String(line.reason || ''),
    };
  }).filter((item) => item.title);
  await loadListingDrafts();
  const created = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const id = `draft-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
    created.push({
      id,
      shopId: shopId || null,
      photoUris: [],
      status: 'ready',
      error: '',
      imported: true,
      rateList: true,
      checkNeeded: item.checkNeeded,
      checkReason: item.checkReason,
      form: {
        title: item.title,
        description: item.description,
        specs: '',
        searchWords: [],
        category: '',
        condition: 'New',
        price: String(item.price || '').replace(/[^\d]/g, ''),
        stock: String(item.stock || '').replace(/[^\d]/g, ''),
        brand: '',
        sku: '',
        scheduledAt: '',
      },
      photoKeys: [],
      imageFlag: null,
      photosReady: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  if (!created.length) return [];
  drafts = [...created, ...drafts];
  await persist();
  return created;
}

/** Puts the same go-live time on the given store drafts. Empty time clears the schedule. */
export async function applyScheduleToDrafts(ids, scheduledAt) {
  await loadListingDrafts();
  const wanted = new Set(ids || []);
  const parsed = scheduledAt ? new Date(scheduledAt) : null;
  const when = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : '';
  drafts = drafts.map((item) =>
    wanted.has(item.id)
      ? { ...item, form: { ...(item.form || {}), scheduledAt: when }, updatedAt: Date.now() }
      : item
  );
  await persist();
  return drafts.filter((item) => wanted.has(item.id));
}

/** Adds photos to an imported draft. AI fills the form only when the title is still empty. */
export async function attachDraftPhotos(id, photoUris) {
  await loadListingDrafts();
  const draft = getListingDraft(id);
  if (!draft) return null;
  const uris = (photoUris || []).filter(Boolean).slice(0, 4);
  if (!uris.length) return draft;
  const saved = await copyDraftPhotos(id, uris);
  const hasTitle = Boolean(String(draft.form?.title || '').trim());
  return updateListingDraft(id, {
    photoUris: saved,
    photosReady: true,
    status: hasTitle ? draft.status === 'failed' ? 'ready' : draft.status || 'ready' : 'queued',
    error: '',
  });
}

export async function updateListingDraft(id, patch) {
  await loadListingDrafts();
  drafts = drafts.map((item) =>
    item.id === id ? { ...item, ...patch, updatedAt: Date.now() } : item
  );
  await persist();
  return getListingDraft(id);
}

export async function removeListingDraft(id) {
  await loadListingDrafts();
  drafts = drafts.filter((item) => item.id !== id);
  deleteDraftFiles(id);
  await persist();
}

export function nextQueuedDraft() {
  return drafts.find((item) => item.status === 'queued' && item.photosReady) || null;
}
