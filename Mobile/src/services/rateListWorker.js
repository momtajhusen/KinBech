import * as ImageManipulator from 'expo-image-manipulator';
import { api } from './api';
import { isOnline, onReconnect } from './connectivity';
import { enqueueRateListDrafts } from '../utils/listingDrafts';
import {
  loadRateListJobs,
  queuedRateListJobs,
  removeRateListJob,
  updateRateListJob,
} from '../utils/rateListQueue';

const RATE_LIST_EDGE = 1600;
let running = false;
let watching = false;

async function photoPayload(uri) {
  const original = await ImageManipulator.manipulateAsync(uri, []);
  const longest = Math.max(original.width || 0, original.height || 0);
  const resize = longest > RATE_LIST_EDGE
    ? [{ resize: original.width >= original.height ? { width: RATE_LIST_EDGE } : { height: RATE_LIST_EDGE } }]
    : [];
  const saved = await ImageManipulator.manipulateAsync(uri, resize, {
    compress: 0.75,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  return { data: saved.base64, mimeType: 'image/jpeg' };
}

async function readOne(job) {
  if (!job.visitId || !job.shopId) return;
  await updateRateListJob(job.id, { status: 'reading', error: '' });
  const photos = [];
  for (const uri of job.photoUris || []) {
    const photo = await photoPayload(uri);
    if (photo.data) photos.push(photo);
  }
  if (!photos.length) {
    await updateRateListJob(job.id, { status: 'failed', error: 'Could not read the saved photos.' });
    return;
  }
  const { data, error, networkError } = await api.readAgentRateList(job.visitId, { photos });
  if (networkError || !isOnline()) {
    await updateRateListJob(job.id, { status: 'queued', error: '' });
    return;
  }
  if (error || !data?.lines) {
    await updateRateListJob(job.id, { status: 'failed', error: error || 'Could not read the rate list.' });
    return;
  }
  const created = await enqueueRateListDrafts({ lines: data.lines, shopId: data.shopId || job.shopId });
  await updateRateListJob(job.id, {
    status: 'done',
    error: '',
    result: {
      ready: (data.ready || []).length,
      check: (data.check || []).length,
      drafts: created.length,
      lines: data.lines,
    },
  });
}

async function runQueue() {
  if (running || !isOnline()) return;
  running = true;
  try {
    await loadRateListJobs();
    for (const job of queuedRateListJobs()) {
      try {
        await readOne(job);
      } catch (error) {
        await updateRateListJob(job.id, { status: isOnline() ? 'failed' : 'queued', error: error.message || 'Rate list failed' });
        if (!isOnline()) break;
      }
    }
  } finally {
    running = false;
  }
}

export function startRateListWorker() {
  if (!watching) {
    watching = true;
    onReconnect(() => {
      runQueue().catch(() => {});
    });
  }
  runQueue().catch(() => {});
}

export async function finishRateListJob(id) {
  await removeRateListJob(id);
}
