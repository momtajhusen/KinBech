import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'kinbech_shop_photo_watermark';

export const WATERMARK_POSITIONS = ['bottom-left', 'bottom-right', 'top-left', 'top-right'];
export const WATERMARK_SIZES = ['small', 'medium', 'large'];

export const DEFAULT_WATERMARK_SETTINGS = {
  enabled: false,
  position: 'bottom-left',
  size: 'small',
};

let processor = null;
const pending = new Set();

function normalize(raw) {
  const next = { ...DEFAULT_WATERMARK_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  next.enabled = Boolean(next.enabled);
  if (!WATERMARK_POSITIONS.includes(next.position)) next.position = DEFAULT_WATERMARK_SETTINGS.position;
  if (!WATERMARK_SIZES.includes(next.size)) next.size = DEFAULT_WATERMARK_SETTINGS.size;
  return next;
}

export async function readWatermarkSettings() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return normalize(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_WATERMARK_SETTINGS };
  }
}

export async function writeWatermarkSettings(patch) {
  const current = await readWatermarkSettings();
  const next = normalize({ ...current, ...patch });
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  return next;
}

export function registerWatermarkProcessor(fn) {
  processor = fn;
  return () => {
    if (processor === fn) processor = null;
  };
}

/** Returns the original photo when the store watermark is off, or if drawing fails. */
export async function maybeWatermarkDraftPhoto(uri, shop) {
  if (!uri) return uri;
  const settings = await readWatermarkSettings();
  if (!settings.enabled) return uri;
  if (!processor) return uri;
  const job = (async () => {
    try {
      const marked = await processor({
        uri,
        logoUri: shop?.logo || '',
        shopName: shop?.name || '',
        settings,
      });
      return marked || uri;
    } catch {
      return uri;
    }
  })();
  pending.add(job);
  try {
    return await job;
  } finally {
    pending.delete(job);
  }
}

export async function waitForDraftWatermarks() {
  if (!pending.size) return;
  await Promise.all([...pending]);
}
