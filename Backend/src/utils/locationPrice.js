const Listing = require('../models/Listing');
const { titleKeywords } = (() => {
  const STOP = new Set(['for', 'sale', 'the', 'and', 'with', 'new', 'used', 'good', 'fair', 'condition']);
  return {
    titleKeywords(title) {
      return [...new Set(
        String(title || '')
          .toLowerCase()
          .split(/[^a-z0-9\u0900-\u097F]+/)
          .filter((word) => word.length >= 3 && !STOP.has(word))
      )].slice(0, 6);
    },
  };
})();

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cityOf(location) {
  const parts = String(location || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return '';
  return parts[parts.length - 1];
}

function sameCity(a, b) {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

function rangeOf(prices) {
  const sorted = prices.filter((n) => n > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
  return {
    count: sorted.length,
    low: sorted[0],
    high: sorted[sorted.length - 1],
    median: at(0.5),
  };
}

/**
 * Price range of similar active/sold listings, grouped by city.
 * `city` is the seller's own place, shown separately from other cities.
 */
async function locationPriceRange({ title, category, city, excludeId } = {}) {
  const words = titleKeywords(title);
  if (words.length < 1) return { count: 0, cities: [] };

  const filter = {
    status: { $in: ['active', 'sold'] },
    price: { $gt: 0 },
    title: { $regex: words.map(escapeRegex).join('|'), $options: 'i' },
  };
  if (category) filter.category = category;
  if (excludeId) filter._id = { $ne: excludeId };

  const rows = await Listing.find(filter)
    .select('title price location')
    .sort({ createdAt: -1 })
    .limit(120)
    .lean();

  const need = Math.min(2, words.length);
  const matched = rows.filter((row) => {
    const text = String(row.title || '').toLowerCase();
    return words.filter((word) => text.includes(word)).length >= need;
  });

  const byCity = new Map();
  matched.forEach((row) => {
    const name = cityOf(row.location) || 'Other';
    if (!byCity.has(name)) byCity.set(name, []);
    byCity.get(name).push(Number(row.price));
  });

  const cities = [...byCity.entries()]
    .map(([name, prices]) => ({ city: name, ...rangeOf(prices), here: sameCity(name, city) }))
    .filter((row) => row.count)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const all = rangeOf(matched.map((row) => Number(row.price)));
  const elsewhere = rangeOf(
    matched.filter((row) => !sameCity(cityOf(row.location), city)).map((row) => Number(row.price))
  );

  return {
    count: matched.length,
    city: city || '',
    overall: all,
    elsewhere,
    cities,
  };
}

module.exports = { cityOf, locationPriceRange };
