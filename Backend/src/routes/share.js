const express = require('express');
const mongoose = require('mongoose');
const Listing = require('../models/Listing');
const { getStorefrontBaseUrl } = require('../utils/storefront');

const router = express.Router();

const PUBLIC_API = String(
  process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL || 'https://kinbechapi.codersalpha.com'
).replace(/\/+$/, '');

const SHAREABLE = new Set(['active', 'pending', 'sold']);
const VIDEO_RE = /\.(mp4|mov|m4v|webm|3gp)(\?|$)/i;
/** Keep in sync with the bot list in Website/public/.htaccess. */
const PREVIEW_BOT_RE = /whatsapp|facebookexternalhit|facebot|meta-externalagent|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|skypeuripreview|viber|pinterest|redditbot|embedly|kinbech-og-proxy/i;
const SITE_NAME = 'KinBech';
const DEFAULT_TITLE = 'KinBech — Sell Quick · Buy Local';
const DEFAULT_DESCRIPTION = "Nepal's local marketplace. Chat in-app, meet nearby, deal with confidence.";

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function absoluteMedia(path) {
  const value = String(path || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `${PUBLIC_API}${value.startsWith('/') ? '' : '/'}${value}`;
}

function formatRs(value) {
  const n = Number(value);
  return Number.isFinite(n) ? `Rs ${n.toLocaleString('en-IN')}` : '';
}

function clip(text, max) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function renderPage({ title, description, image, url, type = 'website' }) {
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const u = escapeHtml(url);
  const i = escapeHtml(image);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${t}</title>
<meta name="description" content="${d}" />
<link rel="canonical" href="${u}" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta property="og:type" content="${type}" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:url" content="${u}" />
<meta property="og:image" content="${i}" />
<meta property="og:image:secure_url" content="${i}" />
<meta property="og:image:alt" content="${t}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${i}" />
</head>
<body>
<p><a href="${u}">${t}</a></p>
</body>
</html>`;
}

async function listingIdForShare(req) {
  const code = String(req.params.code || '').trim().toLowerCase();
  if (!/^[a-z0-9]{4,12}$/.test(code)) return '';
  const listing = await Listing.findOne({ shareCode: code, sellerType: 'shop' }).select('_id').lean();
  return listing ? String(listing._id) : '';
}

/** Short store link. Crawlers get the listing preview; people land on the website item. */
router.get('/s/:code', async (req, res) => {
  const id = await listingIdForShare(req).catch(() => '');
  const storefront = getStorefrontBaseUrl();
  if (!id) return res.redirect(302, storefront);
  req.params.id = id;
  req.url = `/listing/${id}`;
  return previewListing(req, res);
});

/** Link-preview HTML for chat apps and social crawlers, which don't run the website's JavaScript. */
async function previewListing(req, res) {
  const storefront = getStorefrontBaseUrl();
  const { id } = req.params;
  const pageUrl = `${storefront}/listing/${encodeURIComponent(id)}`;
  const fallback = {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    image: `${storefront}/icon-512.png`,
    url: pageUrl,
  };

  // People who open this API link directly belong on the website, which has the full page.
  if (!PREVIEW_BOT_RE.test(req.get('user-agent') || '')) {
    return res.redirect(302, pageUrl);
  }

  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=300');

  if (!mongoose.isValidObjectId(id)) {
    return res.status(404).send(renderPage(fallback));
  }

  try {
    const listing = await Listing.findById(id)
      .select('title price description location condition photos status')
      .lean();
    if (!listing || !SHAREABLE.has(listing.status)) {
      return res.status(404).send(renderPage(fallback));
    }

    const photo = (listing.photos || []).find((p) => p && !VIDEO_RE.test(p));
    const price = formatRs(listing.price);
    const title = clip(price ? `${listing.title} — ${price}` : listing.title, 90);
    const details = [
      listing.status === 'sold' ? 'SOLD' : price,
      listing.condition,
      listing.location ? `📍 ${listing.location}` : '',
    ].filter(Boolean).join(' · ');
    const description = clip(
      [details, listing.description].filter(Boolean).join(' — ') || DEFAULT_DESCRIPTION,
      200
    );

    return res.send(renderPage({
      title,
      description,
      image: photo ? absoluteMedia(photo) : fallback.image,
      url: pageUrl,
      type: 'product',
    }));
  } catch {
    return res.status(500).send(renderPage(fallback));
  }
}

router.get('/listing/:id', previewListing);

module.exports = router;
