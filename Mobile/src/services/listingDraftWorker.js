import { api } from './api';
import { isOnline, onReconnect } from './connectivity';
import { photoForAi } from '../hooks/useListingAiFill';
import { refreshCategories } from '../utils/categories';
import { readDetails, specsFromDescription, specsFromDetails, writeDetails } from '../utils/listingDetails';
import {
  getListingDraft,
  loadListingDrafts,
  nextQueuedDraft,
  subscribeListingDrafts,
  updateListingDraft,
} from '../utils/listingDrafts';

let running = false;
let queuedAgain = false;
let watching = false;
let listeningReconnect = false;

function isNetworkFailure(error, networkError) {
  if (networkError || !isOnline()) return true;
  const message = String(error || '').toLowerCase();
  return (
    message.includes('network') ||
    message.includes('cannot reach') ||
    message.includes('timeout') ||
    message.includes('offline')
  );
}

async function holdForNetwork(draftId) {
  await updateListingDraft(draftId, { status: 'queued', error: '' });
  return 'offline';
}

function applyMinPrice(price, minPrice) {
  const value = Number(price);
  if (!Number.isFinite(value) || value <= 0) return '';
  const next = minPrice > 0 && value < minPrice ? minPrice : value;
  return String(next);
}

async function prepareDraftPhotos(uris) {
  const prepared = [];
  for (const uri of uris) {
    try {
      const photo = await photoForAi(uri);
      if (photo?.base64) prepared.push({ data: photo.base64, mimeType: 'image/jpeg' });
    } catch {
      // One unreadable extra photo should not stop the rest of the draft.
    }
  }
  return prepared;
}

async function fillDraft(draft) {
  const uris = (draft.photoUris || []).filter(Boolean).slice(0, 4);
  if (!uris.length) {
    if (draft.imported && String(draft.form?.title || '').trim()) {
      await updateListingDraft(draft.id, { status: 'ready', error: '' });
      return;
    }
    await updateListingDraft(draft.id, { status: 'failed', error: 'missing-photo' });
    return;
  }

  if (!isOnline()) return holdForNetwork(draft.id);

  await updateListingDraft(draft.id, { status: 'filling', error: '' });

  try {
    const [categories, quotaRes, images] = await Promise.all([
      refreshCategories('product'),
      draft.shopId ? api.getPostQuota('shop', draft.shopId) : Promise.resolve({ data: null }),
      prepareDraftPhotos(uris),
    ]);
    if (!images.length) throw new Error('read');
    if (!isOnline()) return holdForNetwork(draft.id);

    const minPrice = Number(quotaRes?.data?.minPrice) || 0;
    const { data, error, networkError } = await api.suggestListingDetails({
      image: images[0].data,
      mimeType: 'image/jpeg',
      images,
      categories: (categories || []).map((cat) => cat.label).filter(Boolean),
      forShop: true,
      draftCombine: true,
    });
    const suggestion = data?.suggestion;
    if (networkError || isNetworkFailure(error, networkError)) return holdForNetwork(draft.id);
    if (error || !suggestion) throw new Error(error || 'ai');

    const photoKeys = data?.photoKey ? [data.photoKey] : [];
    let imageFlag = null;
    if (suggestion.imageBlocked) {
      imageFlag = {
        issue: suggestion.blockIssue || 'other',
        reason: suggestion.blockReason || '',
      };
    } else if (suggestion.revealingDetected) {
      imageFlag = { issue: 'revealing', reason: suggestion.revealingNote || '' };
    } else if (suggestion.photoIssue) {
      imageFlag = { issue: suggestion.photoIssue, reason: suggestion.photoIssueNote || '' };
    } else if (suggestion.offTopic) {
      imageFlag = { issue: 'off_topic', reason: suggestion.offTopicNote || '' };
    } else if (suggestion.faceDetected) {
      imageFlag = { issue: 'person', reason: suggestion.faceNote || '' };
    }

    let description = suggestion.description || '';
    let specs = '';
    if (suggestion.details) {
      description = writeDetails(description, suggestion.details, readDetails(suggestion.details, description));
      specs = specsFromDetails(suggestion.details);
    }
    if (!specs) specs = specsFromDescription(description);
    const company = suggestion.details?.fields?.find((field) => field.key === 'company')?.value || '';
    const latest = getListingDraft(draft.id) || draft;
    const sellerPrice = String(latest.form?.price || '').replace(/[^\d]/g, '');
    const sellerStock = String(latest.form?.stock || '').replace(/[^\d]/g, '');

    const form = {
      title: suggestion.title || '',
      description,
      specs,
      searchWords: Array.isArray(suggestion.searchWords) ? suggestion.searchWords : [],
      category: suggestion.category || '',
      condition: ['New', 'Good', 'Fair'].includes(suggestion.condition) ? suggestion.condition : 'New',
      price: sellerPrice ? applyMinPrice(sellerPrice, minPrice) : applyMinPrice(suggestion.price, minPrice),
      stock: sellerStock || '1',
      brand: company || suggestion.brand || '',
      sku: suggestion.sku || '',
      scheduledAt: latest.form?.scheduledAt || '',
    };

    await updateListingDraft(draft.id, {
      status: suggestion.imageBlocked ? 'failed' : 'ready',
      error: suggestion.imageBlocked ? suggestion.blockReason || 'blocked' : '',
      form,
      photoKeys,
      imageFlag,
    });
  } catch (err) {
    if (isNetworkFailure(err?.message)) return holdForNetwork(draft.id);
    await updateListingDraft(draft.id, {
      status: 'failed',
      error: String(err?.message || 'ai'),
    });
  }
}

async function pump() {
  if (running) {
    queuedAgain = true;
    return;
  }
  running = true;
  try {
    await loadListingDrafts();
    if (!isOnline()) return;
    let next = nextQueuedDraft();
    while (next) {
      if (!isOnline()) break;
      const outcome = await fillDraft(next);
      if (outcome === 'offline') break;
      next = nextQueuedDraft();
    }
  } finally {
    running = false;
    if (queuedAgain) {
      queuedAgain = false;
      pump();
    }
  }
}

/** Fills queued store drafts one by one in the background. */
export function startListingDraftWorker() {
  if (!watching) {
    watching = true;
    subscribeListingDrafts(() => {
      if (nextQueuedDraft()) pump();
    });
  }
  if (!listeningReconnect) {
    listeningReconnect = true;
    onReconnect(() => pump());
  }
  pump();
}
