const XLSX = require('xlsx');

const MAX_ROWS = 200;

const HEADER_ALIASES = {
  title: ['title', 'name', 'item', 'product', 'product name', 'item name', 'शीर्षक', 'नाम', 'सामान'],
  price: ['price', 'mrp', 'amount', 'rate', 'कीमत', 'मूल्य', 'दाम'],
  stock: ['stock', 'qty', 'quantity', 'count', 'स्टॉक', 'स्टक', 'मात्रा'],
  category: ['category', 'cat', 'कैटेगरी', 'वर्ग'],
  description: ['description', 'desc', 'details', 'विवरण'],
  brand: ['brand', 'company', 'ब्रांड'],
  sku: ['sku', 'barcode', 'code', 'बारकोड'],
  scheduledAt: ['schedule', 'scheduled', 'scheduledat', 'scheduled at', 'go live', 'golive', 'publish at', 'समय'],
};

function normalizeHeader(value) {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase();
}

function mapHeader(value) {
  const key = normalizeHeader(value);
  return Object.keys(HEADER_ALIASES).find((field) => HEADER_ALIASES[field].includes(key)) || '';
}

function parseScheduleCell(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const dmy = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  let date;
  if (dmy) {
    date = new Date(
      Number(dmy[3]),
      Number(dmy[2]) - 1,
      Number(dmy[1]),
      dmy[4] != null ? Number(dmy[4]) : 9,
      dmy[5] != null ? Number(dmy[5]) : 0,
      dmy[6] != null ? Number(dmy[6]) : 0
    );
  } else {
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(text)
      ? `${text}T09:00:00`
      : /^\d{4}-\d{2}-\d{2} \d/.test(text)
        ? text.replace(' ', 'T')
        : text;
    date = new Date(normalized);
  }
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString();
}

function digits(value) {
  const text = String(value ?? '').replace(/[^\d.]/g, '');
  if (!text) return '';
  const n = Math.floor(Number(text));
  return Number.isFinite(n) && n > 0 ? String(n) : String(value ?? '').replace(/[^\d]/g, '');
}

function splitCsvLine(line) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if ((ch === ',' || ch === '\t' || ch === ';') && !quoted) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function parseCsvText(text) {
  const lines = String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (!lines.length) return [];
  return lines.map(splitCsvLine);
}

function rowsFromMatrix(matrix) {
  if (!matrix.length) return { items: [], skipped: 0 };
  const headers = matrix[0].map(mapHeader);
  if (!headers.includes('title')) {
    const err = new Error('The first row must include a title column');
    err.status = 400;
    throw err;
  }
  const items = [];
  let skipped = 0;
  for (let i = 1; i < matrix.length && items.length < MAX_ROWS; i += 1) {
    const row = matrix[i] || [];
    const item = { title: '', price: '', stock: '', category: '', description: '', brand: '', sku: '', scheduledAt: '' };
    headers.forEach((field, index) => {
      if (!field) return;
      item[field] = String(row[index] ?? '').trim();
    });
    item.title = item.title.slice(0, 120);
    item.price = digits(item.price);
    item.stock = String(item.stock || '').replace(/[^\d]/g, '');
    item.category = item.category.slice(0, 60);
    item.description = item.description.slice(0, 2000);
    item.brand = item.brand.slice(0, 80);
    item.sku = item.sku.slice(0, 40);
    item.scheduledAt = parseScheduleCell(item.scheduledAt);
    if (!item.title) {
      skipped += 1;
      continue;
    }
    items.push(item);
  }
  return { items, skipped, truncated: matrix.length - 1 > MAX_ROWS };
}

function parseBulkFile({ csv, fileBase64, filename } = {}) {
  const name = String(filename || '').toLowerCase();
  if (fileBase64 && (name.endsWith('.xlsx') || name.endsWith('.xls') || !csv)) {
    const buffer = Buffer.from(String(fileBase64), 'base64');
    if (!buffer.length) {
      const err = new Error('The spreadsheet is empty');
      err.status = 400;
      throw err;
    }
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) {
      const err = new Error('The spreadsheet has no sheet');
      err.status = 400;
      throw err;
    }
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
    return rowsFromMatrix(matrix.map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : [])));
  }
  if (!csv) {
    const err = new Error('Upload a CSV or Excel file');
    err.status = 400;
    throw err;
  }
  return rowsFromMatrix(parseCsvText(csv));
}

module.exports = { MAX_ROWS, parseBulkFile };
