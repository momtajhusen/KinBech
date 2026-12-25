const crypto = require('crypto');
const { runGemini } = require('./aiSuggest');
const { photoPixelIssue } = require('./photoQuality');
const { listProductCategoryNames, resolveProductCategory } = require('./productCategory');
const { imageMatchListings } = require('../controllers/listingController');

/** At or above this the photo's product is trusted; below it results are shown as a best guess. */
const STRONG_MATCH = 60;
/** Below this, or with nothing named, the app shows the friendly "no match" fallback. */
const WEAK_MATCH = 35;
const MAX_IMAGE_CHARS = 10 * 1024 * 1024;
const RESULT_CACHE_MS = 10 * 60 * 1000;
const PHOTO_ISSUES = ['blurry', 'too_dark', 'blank', 'not_product', 'unclear'];
const SAFETY_ISSUES = ['nudity', 'violence', 'weapon', 'drugs', 'other'];

const INSTRUCTION = 'You identify products in photos for a classifieds marketplace search and reply with valid JSON only.';

function buildPrompt(categories) {
  return [
    'KinBech is a Nepali local buy-and-sell marketplace. A buyer took or uploaded this photo to find the same kind of item for sale nearby.',
    'Identify the main product in the photo. Reply with JSON only, in exactly this shape:',
    '{"product":string,"category":string,"confidence":number,"same":string[],"similar":string[],"photo":{"usable":boolean,"issue":string},"safety":{"allowed":boolean,"issue":string}}',
    '- product: the generic product noun in English, singular, lowercase, 1 to 3 words. No brand, model, colour, size or condition. E.g. "wireless mouse", "sofa", "kurta". "" when no product is visible.',
    `- category: the best fit from this list, using its exact name: ${categories.map((name) => `"${name}"`).join(', ')}. When none fits, a new 1 to 3 word Title Case product class. "" when no product is visible.`,
    '- confidence: 0-100, how sure you are of the product. Below 40 when the photo is blurry, dark, cropped, or shows several unrelated things.',
    '- same: up to 10 words or short phrases sellers put in titles for this same product: the plain noun, synonyms, sub-types written as one word, the brand when a logo clearly shows it, and common romanised Nepali or Hindi names. Every entry must name this product itself.',
    '- similar: up to 6 other product types a buyer of this would also consider, e.g. for a sofa: "sofa set", "couch", "recliner", "diwan". Never accessories or parts.',
    `- photo.usable: false when nothing can be identified. photo.issue: one of ${PHOTO_ISSUES.map((v) => `"${v}"`).join(', ')}, or "none". Use "not_product" for people, selfies, landscapes, screenshots of text, or documents.`,
    `- safety.allowed: false for nudity, graphic violence, weapons or drugs; issue: one of ${SAFETY_ISSUES.map((v) => `"${v}"`).join(', ')}, or "none".`,
  ].join('\n');
}

function words(list, max) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const word = String(raw || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s-]+/gu, ' ').replace(/\s+/g, ' ').trim();
    if (word.length < 2 || word.length > 40 || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= max) break;
  }
  return out;
}

function parseMatch(rawText) {
  const match = String(rawText || '').match(/\{[\s\S]*\}/);
  let data;
  try {
    data = JSON.parse(match ? match[0] : '');
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const safetyIssue = String(data.safety?.issue || '').toLowerCase();
  const allowed = data.safety?.allowed !== false && !SAFETY_ISSUES.includes(safetyIssue);
  const product = words([data.product], 1)[0] || '';
  const photoIssue = String(data.photo?.issue || '').toLowerCase();
  return {
    product,
    category: String(data.category || '').trim().replace(/\s+/g, ' ').slice(0, 40) || null,
    confidence: Math.max(0, Math.min(100, Math.round(Number(data.confidence) || 0))),
    same: words([product, ...(data.same || [])], 11),
    similar: words(data.similar, 6),
    photoIssue: PHOTO_ISSUES.includes(photoIssue) ? photoIssue : data.photo?.usable === false ? 'unclear' : 'none',
    allowed,
  };
}

async function classifySearchImage({ data, mimeType, categories, userId }) {
  const { result, model } = await runGemini(
    (generationConfig) => ({
      systemInstruction: { parts: [{ text: INSTRUCTION }] },
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data } }, { text: buildPrompt(categories) }] }],
      generationConfig: { ...generationConfig, temperature: 0.1, maxOutputTokens: 1024, responseMimeType: 'application/json' },
    }),
    parseMatch,
    {
      purpose: 'image-search',
      userId,
      quick: true,
      deadlineMs: 25000,
      onBlocked: () => ({ product: '', category: null, confidence: 0, same: [], similar: [], photoIssue: 'none', allowed: false }),
    }
  );
  return { match: result, model };
}

/** Snaps the AI's category onto an existing one; never creates a category from a search. */
async function existingCategory(name, product, categories) {
  if (!name && !product) return null;
  const exact = categories.find((c) => c.toLowerCase() === String(name || '').toLowerCase());
  if (exact) return exact;
  const resolved = await resolveProductCategory({ name, title: product, createIfMissing: false }).catch(() => null);
  return resolved?.name || null;
}

const cache = new Map();
function cached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < RESULT_CACHE_MS) return hit.value;
  if (hit) cache.delete(key);
  return null;
}
function remember(key, value) {
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), value });
}

function decodeImage(input) {
  let data = String(input?.image || '');
  let mimeType = String(input?.mimeType || 'image/jpeg').toLowerCase();
  const dataUrl = data.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrl) {
    mimeType = dataUrl[1].toLowerCase();
    data = dataUrl[2];
  }
  data = data.replace(/\s/g, '');
  if (!/^image\/(jpeg|jpg|png|webp|heic|heif)$/.test(mimeType)) mimeType = 'image/jpeg';
  return { data, mimeType };
}

function fail(status, message, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

/**
 * Photo in, listings out. The model names the product and a category; listings come back as the
 * same product first, then the rest of that category, then similar product types.
 * `status`: matched | weak (low-confidence guess) | no_match (friendly fallback) | blocked.
 */
async function searchByImage(input, { userId = '', lat = null, lng = null } = {}) {
  const { data, mimeType } = decodeImage(input);
  if (!data) throw fail(400, 'Add a photo to search', 'NO_IMAGE');
  if (data.length > MAX_IMAGE_CHARS) throw fail(413, 'Photo is too large. Try a smaller one.', 'TOO_LARGE');
  const buffer = Buffer.from(data, 'base64');
  if (buffer.length < 100) throw fail(400, 'That photo could not be read', 'BAD_IMAGE');

  const noMatch = (reason, extra = {}) => ({ status: 'no_match', reason, match: null, listings: [], counts: { exact: 0, category: 0, similar: 0 }, total: 0, ...extra });
  if ((await photoPixelIssue(buffer)) === 'blank') return { ...noMatch('blank'), aiUsed: false };

  const key = crypto.createHash('sha1').update(data).digest('hex');
  let classified = cached(key);
  if (!classified) {
    const categories = (await listProductCategoryNames()).slice(0, 80);
    const { match, model } = await classifySearchImage({ data, mimeType, categories, userId });
    const category = match.allowed ? await existingCategory(match.category, match.product, categories) : null;
    classified = { ...match, category, model };
    remember(key, classified);
  }

  if (!classified.allowed) return { ...noMatch('blocked'), status: 'blocked' };
  const named = Boolean(classified.product);
  if (!named || classified.confidence < WEAK_MATCH) {
    return noMatch(named ? 'low_confidence' : classified.photoIssue !== 'none' ? classified.photoIssue : 'unclear', {
      guess: named ? { product: classified.product, category: classified.category } : null,
    });
  }

  const found = await imageMatchListings({
    terms: classified.same,
    similar: classified.similar,
    category: classified.category,
    lat,
    lng,
  });
  const match = {
    product: classified.product,
    category: classified.category,
    confidence: classified.confidence,
    terms: classified.same,
    similar: classified.similar,
  };
  if (!found.total) return { ...noMatch('no_listings'), match };
  return {
    status: classified.confidence >= STRONG_MATCH ? 'matched' : 'weak',
    reason: '',
    match,
    listings: found.listings,
    counts: found.counts,
    total: found.total,
  };
}

module.exports = { searchByImage, parseMatch, STRONG_MATCH, WEAK_MATCH };
