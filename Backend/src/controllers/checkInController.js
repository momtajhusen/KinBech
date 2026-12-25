const QRCode = require('qrcode');
const sharp = require('sharp');
const Shop = require('../models/Shop');
const { recordAudit } = require('../utils/audit');
const { readUploadBuffer } = require('../utils/serveUploads');
const { generateStorefrontBannerPdf } = require('../utils/storefrontBannerPdf');
const {
  getCheckInSettings,
  saveCheckInSettings,
  checkInUrl,
  performCheckIn,
  buyerHistory,
  publicConfig,
  shopCheckInStats,
  adminOverview,
} = require('../utils/checkIn');

const CHECKIN_PALETTE = {
  deep: '#7C2D12',
  brand: '#EA580C',
  brandDark: '#C2410C',
  mint: '#FED7AA',
  mintSoft: '#FFEDD5',
  mintBg: '#FFF7ED',
};

function sendError(res, next, error) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code, ...(error.extra || {}) });
  return next(error);
}

function safeName(name) {
  return String(name || 'shop').trim().replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(0, 48) || 'shop';
}

async function loadOwnedShop(userId) {
  return Shop.findOne({ owner: userId, status: 'active' }).select('name logo category location address coordinates isVerified').lean();
}

function rewardLine(settings) {
  return settings.rewardType === 'boost'
    ? `Check in at our store and get ${settings.boostCredits} free listing boost${settings.boostCredits === 1 ? '' : 's'}`
    : `Check in at our store and get Rs ${settings.creditAmount} KinBech wallet credit`;
}

/** GET /check-ins/config — what the scanner screen shows before a scan. */
async function getConfig(req, res, next) {
  try {
    res.json({ config: publicConfig(await getCheckInSettings()) });
  } catch (error) {
    next(error);
  }
}

/** POST /check-ins { code | shopId+key, lat, lng, accuracy, mocked } */
async function create(req, res, next) {
  try {
    const result = await performCheckIn(req.user, req.body || {}, {
      installId: req.get('X-Install-Id') || req.body?.installId || '',
    });
    res.status(201).json(result);
  } catch (error) {
    sendError(res, next, error);
  }
}

/** GET /check-ins/mine — buyer's history, totals and wallet credit. */
async function mine(req, res, next) {
  try {
    res.json(await buyerHistory(req.user._id, { limit: Number(req.query.limit) || 50 }));
  } catch (error) {
    next(error);
  }
}

/** GET /check-ins/my-shop — seller's QR, reward copy and visit stats. */
async function myShop(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) return res.status(404).json({ message: 'Shop not found', code: 'NO_SHOP' });
    const [settings, stats] = await Promise.all([getCheckInSettings(), shopCheckInStats(shop._id)]);
    const url = checkInUrl(shop._id);
    const qrDataUrl = await QRCode.toDataURL(url, { width: 720, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#1C1917', light: '#FFFFFF' } });
    const pin = shop.coordinates || {};
    res.json({
      shop: {
        id: String(shop._id),
        name: shop.name,
        logo: shop.logo || '',
        category: shop.category || '',
        location: shop.location || shop.address || '',
        isVerified: Boolean(shop.isVerified),
        hasLocation: Number.isFinite(pin.lat) && Number.isFinite(pin.lng) && !(pin.lat === 0 && pin.lng === 0),
      },
      url,
      qrDataUrl,
      config: publicConfig(settings),
      stats,
    });
  } catch (error) {
    next(error);
  }
}

/** GET /check-ins/my-shop/stats — light endpoint for the dashboard card. */
async function myShopStats(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) return res.json({ stats: null });
    const [settings, stats] = await Promise.all([getCheckInSettings(), shopCheckInStats(shop._id)]);
    res.json({ stats, config: publicConfig(settings) });
  } catch (error) {
    next(error);
  }
}

async function myShopQrPng(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    const png = await QRCode.toBuffer(checkInUrl(shop._id), { type: 'png', width: 1200, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#1C1917', light: '#FFFFFF' } });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName(shop.name)}-kinbech-checkin-qr.png"`);
    res.send(png);
  } catch (error) {
    next(error);
  }
}

async function shopLogoPng(logoUrl) {
  if (!logoUrl) return null;
  try {
    const buffer = await readUploadBuffer(logoUrl);
    return buffer ? await sharp(buffer).resize(320, 320, { fit: 'cover' }).png().toBuffer() : null;
  } catch {
    return null;
  }
}

async function myShopPosterPdf(req, res, next) {
  try {
    const shop = await loadOwnedShop(req.user._id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    const settings = await getCheckInSettings();
    const pdf = await generateStorefrontBannerPdf({
      shopName: shop.name,
      url: checkInUrl(shop._id),
      category: shop.category,
      location: shop.location || shop.address,
      isVerified: Boolean(shop.isVerified),
      shopLogo: await shopLogoPng(shop.logo),
      palette: CHECKIN_PALETTE,
      copy: {
        title: 'CHECK IN & EARN',
        headline: rewardLine(settings),
        cta: 'Scan with the KinBech app to check in',
        docTitle: `${shop.name} - KinBech Check-in QR`,
        steps: [
          ['Open KinBech', 'Tap Check-in rewards'],
          ['Scan at the store', 'Your location is verified'],
          ['Get rewarded', settings.rewardType === 'boost' ? 'Free boost for your listing' : `Rs ${settings.creditAmount} in your wallet`],
        ],
      },
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName(shop.name)}-kinbech-checkin-poster.pdf"`);
    res.send(pdf);
  } catch (error) {
    next(error);
  }
}

/** GET /check-ins/admin/overview */
async function adminGetOverview(req, res, next) {
  try {
    res.json(await adminOverview());
  } catch (error) {
    next(error);
  }
}

/** PUT /check-ins/admin/settings — super admin / admin only, like platform settings. */
async function adminSaveSettings(req, res, next) {
  try {
    if (!['super_admin', 'admin'].includes(req.user?.role)) {
      return res.status(403).json({ message: 'Only a super admin or admin can change check-in rewards' });
    }
    const settings = await saveCheckInSettings(req.body || {});
    recordAudit(req, {
      action: 'settings.check_in',
      targetType: 'settings',
      summary: settings.enabled ? 'Updated check-in rewards' : 'Turned off check-in rewards',
      meta: { fields: Object.keys(req.body || {}), settings },
    });
    res.json({ message: 'Check-in rewards saved', settings });
  } catch (error) {
    sendError(res, next, error);
  }
}

module.exports = {
  getConfig,
  create,
  mine,
  myShop,
  myShopStats,
  myShopQrPng,
  myShopPosterPdf,
  adminGetOverview,
  adminSaveSettings,
};
