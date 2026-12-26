const { runGemini } = require('./aiSuggest');
const { photoPixelIssue } = require('./photoQuality');

const MAX_ITEMS_PER_PHOTO = 60;
const MAX_PHOTOS = 4;

const PROMPT = [
  'You read a shop rate list, price slip, or register page for KinBech.',
  'Return JSON only: {"lines":[{"name":"","rate":null,"rateText":"","unit":"","stock":null,"raw":"","check":false,"reason":""}]}',
  'Copy only what is written on the page. One object per item line.',
  'name is the item name as written. rate is the written price in rupees as a number, or null.',
  'rateText is the price exactly as written. unit is kg, litre, piece, or whatever unit is written, else "".',
  'stock is a written count, or null. raw is the full line as written.',
  'If the name or rate is missing, smudged, cut off, or you are not sure, set check true, leave rate null, and say why in reason.',
  'Never guess, estimate, round, or fill a typical market price. Never invent a line that is not on the page.',
  'Skip headings, totals, and blank lines. At most 60 item lines.',
].join(' ');

function digitsIn(text) {
  return String(text || '').replace(/[^\d]/g, '');
}

function writtenNumber(value) {
  if (value == null || value === '') return null;
  const digits = digitsIn(value);
  if (!digits) return null;
  const number = Number(digits);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function appearsWritten(number, ...parts) {
  if (!number) return false;
  const needle = String(number);
  return parts.some((part) => digitsIn(part).includes(needle) || String(part || '').includes(needle));
}

/** Turns one AI line into a draft row. A shaky or missing rate stays empty. */
function normalizeRateListLine(row, photoIndex = 0) {
  const raw = String(row?.raw || '').trim().slice(0, 240);
  const name = String(row?.name || '').trim().slice(0, 120);
  const rateText = String(row?.rateText || '').trim().slice(0, 40);
  const unit = String(row?.unit || '').trim().slice(0, 24);
  const stock = writtenNumber(row?.stock);
  const rate = writtenNumber(row?.rate);
  const unsure = row?.check === true || !name || !rate;
  const rateSeen = rate && (appearsWritten(rate, raw, rateText) || (!raw && !rateText && row?.check !== true));
  const keepRate = Boolean(rate && rateSeen && row?.check !== true);
  const check = unsure || !keepRate;
  const reason = String(row?.reason || '').trim().slice(0, 160)
    || (!name ? 'Name is not clear' : !keepRate ? 'Rate is not clear' : '');
  return {
    name: name || raw.slice(0, 80),
    rate: keepRate ? rate : null,
    unit: check && !unit ? '' : unit,
    stock: stock && appearsWritten(stock, raw, String(row?.stock ?? '')) ? stock : null,
    raw,
    check,
    reason: check ? reason : '',
    photoIndex,
  };
}

function normalizeRateListLines(lines, photoIndex = 0) {
  const rows = Array.isArray(lines) ? lines : [];
  const kept = [];
  for (const row of rows) {
    if (kept.length >= MAX_ITEMS_PER_PHOTO) break;
    const line = normalizeRateListLine(row, photoIndex);
    if (!line.name && !line.raw) continue;
    kept.push(line);
  }
  return { lines: kept, truncated: rows.length > MAX_ITEMS_PER_PHOTO };
}

function parseRateListAnswer(rawText) {
  const match = String(rawText || '').match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    return Array.isArray(parsed?.lines) ? parsed : null;
  } catch {
    return null;
  }
}

async function readRateListPhoto({ data, mimeType = 'image/jpeg', userId = '', photoIndex = 0 }) {
  const issue = await photoPixelIssue(Buffer.from(data, 'base64')).catch(() => '');
  if (issue) {
    return {
      lines: [{
        name: '',
        rate: null,
        unit: '',
        stock: null,
        raw: '',
        check: true,
        reason: 'Photo is not clear enough to read',
        photoIndex,
      }],
      truncated: false,
      photoIssue: issue,
      model: '',
    };
  }

  const { result, model } = await runGemini(
    (generationConfig) => ({
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: mimeType || 'image/jpeg', data } },
          { text: PROMPT },
        ],
      }],
      generationConfig,
    }),
    parseRateListAnswer,
    { purpose: 'rate-list', userId, deadlineMs: 45000 }
  );

  const normalized = normalizeRateListLines(result.lines, photoIndex);
  return { ...normalized, photoIssue: '', model };
}

module.exports = {
  MAX_ITEMS_PER_PHOTO,
  MAX_PHOTOS,
  normalizeRateListLine,
  normalizeRateListLines,
  parseRateListAnswer,
  readRateListPhoto,
};
