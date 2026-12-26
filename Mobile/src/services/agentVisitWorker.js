import { api } from './api';
import { isOnline, onReconnect } from './connectivity';
import { uploadMediaUri } from '../utils/mediaUpload';
import {
  loadAgentVisitDrafts,
  queuedAgentVisitDrafts,
  removeAgentVisitDraft,
  updateAgentVisitDraft,
} from '../utils/agentVisitDrafts';

let running = false;
let watching = false;

async function uploadPhotos(photos = {}) {
  const uploaded = {};
  for (const [key, uri] of Object.entries(photos)) {
    if (!uri) continue;
    if (String(uri).startsWith('http') || String(uri).startsWith('/uploads/')) {
      uploaded[key] = uri;
      continue;
    }
    const result = await uploadMediaUri(uri, 'misc');
    if (result?.error) throw new Error(result.error);
    uploaded[key] = result.url || result.uri || uri;
  }
  return uploaded;
}

async function syncOne(draft) {
  await updateAgentVisitDraft(draft.id, { status: 'syncing', error: '' });
  const photos = await uploadPhotos(draft.photos || {});
  const started = await api.startAgentVisit({
    clientId: draft.id,
    targetId: draft.targetId || undefined,
    shopId: draft.shopId || undefined,
    shopkeeperName: draft.shopkeeperName,
    shopkeeperPhone: draft.shopkeeperPhone,
    startGeo: draft.startGeo,
    startedAt: draft.startedAt,
  });
  if (started.error || !started.data?.visit?.id) throw new Error(started.error || 'Could not start visit');
  const visitId = started.data.visit.id;
  await api.patchAgentVisit(visitId, {
    shopId: draft.shopId,
    shopkeeperName: draft.shopkeeperName,
    shopkeeperPhone: draft.shopkeeperPhone,
    consent: draft.consent,
    interest: draft.interest,
    techComfort: draft.techComfort,
    objections: draft.objections,
    firstReaction: draft.firstReaction,
    agentNote: draft.agentNote,
    nextVisitAt: draft.nextVisitAt,
    outcome: draft.outcome,
    endGeo: draft.endGeo,
  });
  for (const [key, done] of Object.entries(draft.steps || {})) {
    if (!done) continue;
    await api.patchAgentVisitStep(visitId, key, {
      done: true,
      photoUrl: photos[key] || '',
      note: draft.stepNotes?.[key] || '',
    });
  }
  if (draft.submit) {
    const submitted = await api.submitAgentVisit(visitId, {
      endGeo: draft.endGeo || draft.startGeo,
      outcome: draft.outcome || 'onboarded',
      interest: draft.interest,
      techComfort: draft.techComfort,
      firstReaction: draft.firstReaction,
      nextVisitAt: draft.nextVisitAt,
      consent: draft.consent,
      shopkeeperName: draft.shopkeeperName,
      shopkeeperPhone: draft.shopkeeperPhone,
      objections: draft.objections,
      shopId: draft.shopId,
    });
    if (submitted.error) throw new Error(submitted.error);
  }
  await removeAgentVisitDraft(draft.id);
  return visitId;
}

async function runQueue() {
  if (running || !isOnline()) return;
  running = true;
  try {
    await loadAgentVisitDrafts();
    const queue = queuedAgentVisitDrafts().filter((item) => item.status === 'queued' || item.submit);
    for (const draft of queue) {
      try {
        await syncOne(draft);
      } catch (error) {
        await updateAgentVisitDraft(draft.id, { status: 'queued', error: error.message || 'Sync failed' });
        if (!isOnline()) break;
      }
    }
  } finally {
    running = false;
  }
}

export function startAgentVisitWorker() {
  if (!watching) {
    watching = true;
    onReconnect(() => {
      runQueue().catch(() => {});
    });
  }
  runQueue().catch(() => {});
}
