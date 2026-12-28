import { AppState } from 'react-native';
import { api } from './api';
import { isOnline, onReconnect } from './connectivity';
import { uploadMediaUri } from '../utils/mediaUpload';
import {
  getAgentVisitDraft,
  loadAgentVisitDrafts,
  queuedAgentVisitDrafts,
  removeAgentVisitDraft,
  updateAgentVisitDraft,
} from '../utils/agentVisitDrafts';

const AUTO_STEPS = new Set(['visit_started', 'visit_submitted', 'items_20', 'store_profile']);
const RETRY_BASE_MS = 15000;
const RETRY_MAX_MS = 5 * 60 * 1000;

let running = false;
let watching = false;
let retryTimer = null;
let attempt = 0;

function syncError(result, fallback) {
  const error = new Error(result?.error || fallback);
  const status = Number(result?.status) || 0;
  error.permanent = !result?.networkError && status >= 400 && status < 500 && ![401, 408, 429].includes(status);
  return error;
}

async function uploadPhotos(draft) {
  const uploaded = {};
  const photos = { ...(draft.photos || {}) };
  for (const [key, uri] of Object.entries(photos)) {
    if (!uri) continue;
    if (String(uri).startsWith('http') || String(uri).startsWith('/uploads/')) {
      uploaded[key] = uri;
      continue;
    }
    const result = await uploadMediaUri(uri, 'misc');
    if (result?.error || !result?.url) {
      const error = new Error(result?.error || 'Photo upload failed');
      const code = result?.errorCode;
      error.permanent = Boolean((code && code !== 'IMAGE_SAFETY_UNAVAILABLE') || String(result?.error || '').startsWith('Local photo file not found'));
      throw error;
    }
    uploaded[key] = result.url;
    photos[key] = result.url;
    // Keep finished uploads so a retry does not send them again.
    await updateAgentVisitDraft(draft.id, { photos: { ...photos } });
  }
  return uploaded;
}

async function syncOne(draft) {
  await updateAgentVisitDraft(draft.id, { status: 'syncing', error: '' });
  const photos = await uploadPhotos(draft);
  let visitId = draft.serverId;
  if (!visitId) {
    const started = await api.startAgentVisit({
      clientId: draft.id,
      targetId: draft.targetId || undefined,
      shopId: draft.shopId || undefined,
      shopkeeperName: draft.shopkeeperName,
      shopkeeperPhone: draft.shopkeeperPhone,
      startGeo: draft.startGeo?.lat != null ? draft.startGeo : draft.endGeo,
      startedAt: draft.startedAt,
    });
    if (started.error || !started.data?.visit?.id) throw syncError(started, 'Could not start visit');
    visitId = started.data.visit.id;
    await updateAgentVisitDraft(draft.id, { serverId: visitId });
    if (started.data.visit.status === 'submitted') {
      await removeAgentVisitDraft(draft.id);
      return visitId;
    }
  }
  const fields = {
    shopId: draft.shopId || undefined,
    shopkeeperName: draft.shopkeeperName,
    shopkeeperPhone: draft.shopkeeperPhone,
    consent: draft.consent,
    interest: draft.interest,
    techComfort: draft.techComfort,
    objections: draft.objections,
    firstReaction: draft.firstReaction,
    agentNote: draft.agentNote,
    nextVisitAt: draft.nextVisitAt || undefined,
    outcome: draft.outcome,
    endGeo: draft.endGeo || undefined,
  };
  const patched = await api.patchAgentVisit(visitId, fields);
  if (patched.error) {
    const current = await api.getAgentVisit(visitId);
    if (current.data?.visit?.status === 'submitted') {
      await removeAgentVisitDraft(draft.id);
      return visitId;
    }
    throw syncError(patched, 'Could not save visit');
  }
  for (const [key, done] of Object.entries(draft.steps || {})) {
    if (!done || AUTO_STEPS.has(key)) continue;
    const step = await api.patchAgentVisitStep(visitId, key, {
      done: true,
      photoUrl: photos[key] || undefined,
      note: draft.stepNotes?.[key] || '',
    });
    if (step.error) throw syncError(step, 'Could not save visit step');
  }
  if (draft.submit) {
    const submitted = await api.submitAgentVisit(visitId, {
      ...fields,
      endGeo: draft.endGeo || draft.startGeo,
      outcome: draft.outcome || 'onboarded',
    });
    if (submitted.error) throw syncError(submitted, 'Could not submit visit');
  }
  await removeAgentVisitDraft(draft.id);
  return visitId;
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** attempt);
  attempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    runQueue().catch(() => {});
  }, delay);
}

async function runQueue() {
  if (running || !isOnline()) return;
  running = true;
  let retry = false;
  try {
    await loadAgentVisitDrafts();
    for (const draft of queuedAgentVisitDrafts()) {
      try {
        await syncOne(draft);
      } catch (error) {
        const permanent = Boolean(error.permanent);
        if (!permanent) retry = true;
        await updateAgentVisitDraft(draft.id, {
          status: permanent ? 'failed' : 'queued',
          error: error.message || 'Sync failed',
        });
        if (!isOnline()) break;
      }
    }
  } finally {
    running = false;
  }
  if (retry) scheduleRetry();
  else {
    attempt = 0;
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

/** Syncs one draft now and reports the result to the caller. */
export async function syncAgentVisitDraftNow(id) {
  await loadAgentVisitDrafts();
  const draft = getAgentVisitDraft(id);
  if (!draft) return { error: null };
  if (running) return { error: 'Sync in progress', networkError: true };
  running = true;
  try {
    await syncOne(draft);
    return { error: null };
  } catch (error) {
    await updateAgentVisitDraft(id, { status: error.permanent ? 'failed' : 'queued', error: error.message || 'Sync failed' });
    if (!error.permanent) scheduleRetry();
    return { error: error.message || 'Sync failed', networkError: !error.permanent };
  } finally {
    running = false;
  }
}

export async function retryAgentVisitDraft(id) {
  if (!getAgentVisitDraft(id)) return;
  await updateAgentVisitDraft(id, { status: 'queued', error: '' });
  attempt = 0;
  await runQueue();
}

export function startAgentVisitWorker() {
  if (!watching) {
    watching = true;
    onReconnect(() => {
      attempt = 0;
      runQueue().catch(() => {});
    });
    AppState.addEventListener('change', (state) => {
      if (state === 'active') runQueue().catch(() => {});
    });
  }
  runQueue().catch(() => {});
}
