/**
 * Looks up a scanned product barcode. KinBech listings with the same SKU come first,
 * then public product databases. A miss leaves the draft AI flow unchanged.
 */

const Listing = require('../models/Listing');

const LOOKUP_MS = 4000;
const SOURCES = [
  'https://world.openfoodfacts.org/api/v2/product',
  'https://world.openproductsfacts.org/api/v2/product',
  'https://world.openbeautyfacts.org/api/v2/product',
];

function cleanBarcode(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 14 ? digits : '';
}

function text(value, max = 80) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function specsFrom(product) {
  const rows = [
    ['Brand', product.brand],
    ['Model', product.model],
    ['Quantity', product.quantity],
    ['Category', product.category],
  ];
  return rows
    .filter(([, value]) => text(value))
    .map(([label, value]) => `${label}: ${text(value, 60)}`);
}

function fromProduct(code, product, source) {
  const name = text(product.name || product.product_name || product.generic_name, 120);
  if (!name) return null;
  const brand = text(product.brand || product.brands, 40);
  const model = text(product.model || product.product_name, 40);
  const category = text(String(product.category || product.categories || '').split(',')[0], 36);
  const quantity = text(product.quantity, 40);
  const facts = { code, name, brand, model, category, quantity, source };
  facts.specs = specsFrom(facts);
  return facts;
}

async function lookupLocal(code) {
  const listing = await Listing.findOne({ sku: code, status: { $in: ['active', 'pending', 'sold'] } })
    .select('title category brand description')
    .sort({ updatedAt: -1 })
    .lean();
  if (!listing?.title) return null;
  return fromProduct(
    code,
    {
      name: listing.title,
      brand: listing.brand,
      category: listing.category,
      model: '',
    },
    'kinbech'
  );
}

async function lookupRemote(code, base) {
  const response = await fetch(`${base}/${encodeURIComponent(code)}.json`, {
    headers: { Accept: 'application/json', 'User-Agent': 'KinBech/1.0' },
    signal: AbortSignal.timeout(LOOKUP_MS),
  });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => null);
  if (payload?.status !== 1 || !payload.product) return null;
  return fromProduct(code, payload.product, base);
}

async function lookupBarcodeProduct(rawCode) {
  const code = cleanBarcode(rawCode);
  if (!code) return null;
  const local = await lookupLocal(code).catch(() => null);
  if (local) return local;
  for (const source of SOURCES) {
    try {
      const hit = await lookupRemote(code, source);
      if (hit) return hit;
    } catch {
      /* try the next public database */
    }
  }
  return null;
}

module.exports = { cleanBarcode, lookupBarcodeProduct };
