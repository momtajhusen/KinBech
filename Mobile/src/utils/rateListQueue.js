import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

const STORAGE_KEY = 'kinbech_agent_rate_list_jobs';
const listeners = new Set();
let jobs = [];
let loaded = false;
let loadPromise = null;

function emit() {
  listeners.forEach((listener) => {
    try {
      listener(jobs);
    } catch {
      /* ignore */
    }
  });
}

async function persist() {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(jobs)).catch(() => {});
  emit();
}

export async function loadRateListJobs() {
  if (loaded) return jobs;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      jobs = Array.isArray(parsed) ? parsed : [];
    } catch {
      jobs = [];
    }
    loaded = true;
    emit();
    return jobs;
  })();
  return loadPromise;
}

export function subscribeRateListJobs(listener) {
  listeners.add(listener);
  loadRateListJobs().then(() => listener(jobs));
  return () => listeners.delete(listener);
}

async function copyPhoto(jobId, uri, index) {
  const root = new Directory(Paths.document, 'agent-rate-list');
  if (!root.exists) root.create();
  const folder = new Directory(root, jobId);
  if (!folder.exists) folder.create();
  const dest = new File(folder, `page-${index}.jpg`);
  try {
    const source = new File(uri);
    if (source.exists) await source.copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

export async function saveRateListJob({ visitId, shopId, photoUris }) {
  await loadRateListJobs();
  const id = `rate-${Date.now()}`;
  const saved = [];
  for (let index = 0; index < photoUris.length; index += 1) {
    saved.push(await copyPhoto(id, photoUris[index], index));
  }
  const job = {
    id,
    visitId: visitId || '',
    shopId: shopId || '',
    photoUris: saved,
    status: 'queued',
    error: '',
    result: null,
    createdAt: Date.now(),
  };
  jobs = [job, ...jobs];
  await persist();
  return job;
}

export async function updateRateListJob(id, patch) {
  await loadRateListJobs();
  jobs = jobs.map((job) => (job.id === id ? { ...job, ...patch, updatedAt: Date.now() } : job));
  await persist();
  return jobs.find((job) => job.id === id) || null;
}

export async function removeRateListJob(id) {
  await loadRateListJobs();
  jobs = jobs.filter((job) => job.id !== id);
  try {
    const folder = new Directory(Paths.document, 'agent-rate-list', id);
    if (folder.exists) folder.delete();
  } catch {
    /* files may already be gone */
  }
  await persist();
}

export function queuedRateListJobs() {
  return jobs.filter((job) => job.status === 'queued' || job.status === 'reading');
}

export function rateListJobsForVisit(visitId) {
  return jobs.filter((job) => job.visitId === visitId);
}
