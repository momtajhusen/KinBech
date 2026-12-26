const QRCode = require('qrcode');
const sharp = require('sharp');
const Shop = require('../models/Shop');
const { buildStorefrontPayload, buildStorefrontUrl } = require('../utils/storefront');
const { generateStorefrontBannerPdf } = require('../utils/storefrontBannerPdf');
const { readUploadBuffer } = require('../utils/serveUploads');
const { getPlatformSettings } = require('../utils/platformSettings');
const { generateStatusPoster } = require('../utils/statusPoster');

async function loadOwnedShop(userId) {
  return Shop.findOne({ owner: userId, status: 'active' });
}

/** pdfkit only embeds PNG/JPEG, so normalise the stored logo to a square PNG. */
async function shopLogoPng(logoUrl) {
  if (!logoUrl) return null;
  try {
    const buffer = await readUploadBuffer(logoUrl);
    if (!buffer) return null;
    return await sharp(buffer).resize(320, 320, { fit: 'cover' }).png().toBuffer();
  } catch (error) {
    console.warn('[storefront] shop logo unavailable:', error.message || error);
    return null;
  }
}

async function getMyShopStorefront(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    const storefront = buildStorefrontPayload(shop);
    const qrDataUrl = await QRCode.toDataURL(storefront.url, {
      width: 720,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0B0F17', light: '#FFFFFF' },
    });

    const settings = await getPlatformSettings();
    res.json({
      storefront: {
        ...storefront,
        qrDataUrl,
        statusPosterEnabled: settings.statusPoster?.enabled === true,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function downloadMyShopStorefrontQr(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    const url = buildStorefrontUrl(shop._id);
    const pngBuffer = await QRCode.toBuffer(url, {
      type: 'png',
      width: 1200,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0B0F17', light: '#FFFFFF' },
    });

    const safeName = String(shop.name || 'shop')
      .trim()
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 48) || 'shop';

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-kinbech-qr.png"`);
    res.send(pngBuffer);
  } catch (error) {
    next(error);
  }
}

async function sendStatusPoster(req, res, shop) {
  const settings = await getPlatformSettings();
  if (!settings.statusPoster?.enabled) {
    return res.status(403).json({ message: 'WhatsApp status posters are turned off.', code: 'STATUS_POSTER_DISABLED' });
  }
  const poster = await generateStatusPoster({
    shop,
    template: String(req.query.template || 'market'),
    lang: String(req.query.lang || 'ne'),
    itemCount: settings.statusPoster.itemCount,
  });
  const safeName = String(shop.name || 'shop').trim().replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(0, 48) || 'shop';
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-kinbech-status.png"`);
  res.setHeader('X-KinBech-Storefront-Url', poster.url);
  return res.send(poster.png);
}

async function downloadMyShopStatusPoster(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    return sendStatusPoster(req, res, shop);
  } catch (error) {
    next(error);
  }
}

async function downloadMyShopStorefrontBannerPdf(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    const url = buildStorefrontUrl(shop._id);
    const pdfBuffer = await generateStorefrontBannerPdf({
      shopName: shop.name,
      url,
      category: shop.category,
      location: shop.location || shop.address,
      isVerified: Boolean(shop.isVerified),
      shopLogo: await shopLogoPng(shop.logo),
    });

    const safeName = String(shop.name || 'shop')
      .trim()
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 48) || 'shop';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}-kinbech-counter-banner.pdf"`,
    );
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getMyShopStorefront,
  downloadMyShopStorefrontQr,
  downloadMyShopStorefrontBannerPdf,
  downloadMyShopStatusPoster,
  sendStatusPoster,
};
