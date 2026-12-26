const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const sharp = require('sharp');
const Listing = require('../models/Listing');
const { buildStorefrontUrl } = require('./storefront');
const { readUploadBuffer } = require('./serveUploads');

const WIDTH = 1080;
const HEIGHT = 1920;
const FONT_REG = path.join(__dirname, '../../assets/fonts/NotoSansDevanagari-Regular.ttf');
const FONT_BOLD = path.join(__dirname, '../../assets/fonts/NotoSansDevanagari-Bold.ttf');
const BRAND_LOGO = path.join(__dirname, '../../assets/brand/kinbech-logo.png');

const TEMPLATES = {
  market: { bg: '#064E3B', card: '#FFFFFF', ink: '#0B1F17', muted: '#3F5C50', accent: '#059669', soft: '#ECFDF5' },
  festival: { bg: '#7C2D12', card: '#FFF7ED', ink: '#431407', muted: '#9A3412', accent: '#EA580C', soft: '#FFEDD5' },
  clean: { bg: '#F8FAF9', card: '#FFFFFF', ink: '#0B1F17', muted: '#4B6358', accent: '#047857', soft: '#D1FAE5' },
};

const COPY = {
  en: {
    line: 'See rates and stock on the app',
    scan: 'Scan to open this shop',
    items: 'Today at the shop',
    emptyItems: 'New items will show here',
    emptyItem: 'Coming soon',
  },
  hi: {
    line: 'रेट और स्टॉक अब ऐप पर देखें',
    scan: 'दुकान खोलने के लिए स्कैन करें',
    items: 'आज दुकान पर',
    emptyItems: 'नए आइटम यहाँ दिखेंगे',
    emptyItem: 'जल्द आ रहा है',
  },
  ne: {
    line: 'रेट र स्टक अब एपमा हेर्नुहोस्',
    scan: 'पसल खोल्न स्क्यान गर्नुहोस्',
    items: 'आज पसलमा',
    emptyItems: 'नयाँ सामान यहाँ देखिन्छ',
    emptyItem: 'चाँडै आउँदैछ',
  },
};

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fontFace() {
  const regular = fs.existsSync(FONT_REG) ? fs.readFileSync(FONT_REG).toString('base64') : '';
  const bold = fs.existsSync(FONT_BOLD) ? fs.readFileSync(FONT_BOLD).toString('base64') : '';
  return `
    @font-face { font-family: 'KinBechPoster'; src: url('data:font/ttf;base64,${regular}'); font-weight: 400; }
    @font-face { font-family: 'KinBechPoster'; src: url('data:font/ttf;base64,${bold}'); font-weight: 700; }
  `;
}

async function squarePhoto(url, size) {
  if (!url) return null;
  try {
    const buffer = await readUploadBuffer(url);
    if (!buffer) return null;
    return sharp(buffer).rotate().resize(size, size, { fit: 'cover' }).png().toBuffer();
  } catch {
    return null;
  }
}

async function posterItems(shopId, limit) {
  const rows = await Listing.find({ shopId, sellerType: 'shop', status: 'active' })
    .select('title price photos views')
    .sort({ views: -1, updatedAt: -1 })
    .limit(limit)
    .lean();
  return rows.map((row) => ({
    title: row.title || '',
    price: Number(row.price) || 0,
    photo: Array.isArray(row.photos) ? row.photos[0] || '' : '',
  }));
}

function svgPoster({ shop, template, lang, items, itemSlots }) {
  const theme = TEMPLATES[template] || TEMPLATES.market;
  const text = COPY[lang] || COPY.ne;
  const name = escapeXml(shop.name || 'Shop');
  const initial = escapeXml(String(shop.name || 'K').trim().charAt(0).toUpperCase() || 'K');
  const slots = [];
  for (let index = 0; index < itemSlots; index += 1) {
    const item = items[index];
    const x = 70 + index * 320;
    slots.push(`
      <rect x="${x}" y="1288" width="300" height="360" rx="28" fill="${theme.soft}"/>
      <text x="${x + 150}" y="1568" text-anchor="middle" font-size="28" font-weight="700" fill="${theme.ink}">${escapeXml(String(item ? item.title : text.emptyItem).slice(0, 22))}</text>
      <text x="${x + 150}" y="1610" text-anchor="middle" font-size="26" fill="${theme.accent}">${item ? `NPR ${item.price}` : ''}</text>
    `);
  }
  return Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <style>${fontFace()} text { font-family: 'KinBechPoster', sans-serif; }</style>
      <rect width="100%" height="100%" fill="${theme.bg}"/>
      <rect x="48" y="48" width="984" height="1824" rx="48" fill="${theme.card}"/>
      <circle cx="540" cy="250" r="92" fill="${theme.soft}"/>
      <text x="540" y="268" text-anchor="middle" font-size="72" font-weight="700" fill="${theme.accent}">${initial}</text>
      <text x="540" y="400" text-anchor="middle" font-size="54" font-weight="700" fill="${theme.ink}">${name}</text>
      <text x="540" y="470" text-anchor="middle" font-size="32" fill="${theme.muted}">${escapeXml(text.line)}</text>
      <rect x="290" y="530" width="500" height="500" rx="36" fill="#FFFFFF" stroke="${theme.accent}" stroke-width="8"/>
      <text x="540" y="1090" text-anchor="middle" font-size="28" fill="${theme.muted}">${escapeXml(text.scan)}</text>
      <text x="540" y="1248" text-anchor="middle" font-size="30" font-weight="700" fill="${theme.ink}">${escapeXml(items.length ? text.items : text.emptyItems)}</text>
      ${slots.join('')}
      <text x="540" y="1768" text-anchor="middle" font-size="26" fill="${theme.muted}">KinBech</text>
    </svg>
  `);
}

async function generateStatusPoster({ shop, template = 'market', lang = 'ne', itemCount = 3 }) {
  const safeTemplate = TEMPLATES[template] ? template : 'market';
  const safeLang = COPY[lang] ? lang : 'ne';
  const limit = Math.max(1, Math.min(6, Number(itemCount) || 3));
  const items = await posterItems(shop._id, limit);
  const url = buildStorefrontUrl(shop._id);
  const qr = await QRCode.toBuffer(url, {
    type: 'png',
    width: 440,
    margin: 1,
    errorCorrectionLevel: 'H',
    color: { dark: '#0B0F17', light: '#FFFFFF' },
  });

  const base = await sharp(svgPoster({ shop, template: safeTemplate, lang: safeLang, items, itemSlots: limit }))
    .png()
    .toBuffer();

  const layers = [{ input: qr, top: 560, left: 320 }];
  const logo = await squarePhoto(shop.logo, 168);
  if (logo) {
    const rounded = await sharp(logo)
      .composite([{ input: Buffer.from('<svg width="168" height="168"><circle cx="84" cy="84" r="84" fill="white"/></svg>'), blend: 'dest-in' }])
      .png()
      .toBuffer();
    layers.push({ input: rounded, top: 166, left: 456 });
  } else if (fs.existsSync(BRAND_LOGO)) {
    const brand = await sharp(BRAND_LOGO).resize(120, 120, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    layers.push({ input: brand, top: 190, left: 480 });
  }

  for (let index = 0; index < items.length; index += 1) {
    const photo = await squarePhoto(items[index].photo, 220);
    if (!photo) continue;
    layers.push({ input: photo, top: 1310, left: 110 + index * 320 });
  }

  const png = await sharp(base).composite(layers).png().toBuffer();
  return { png, url, template: safeTemplate, lang: safeLang, items: items.length, width: WIDTH, height: HEIGHT };
}

module.exports = {
  WIDTH,
  HEIGHT,
  TEMPLATES,
  COPY,
  generateStatusPoster,
  posterItems,
};
