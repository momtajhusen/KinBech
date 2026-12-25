const { Router } = require('express');
const { requireAuth, requireScope } = require('../middleware/auth');
const { checkInLimiter } = require('../middleware/security');
const checkIns = require('../controllers/checkInController');

const router = Router();

router.get('/config', checkIns.getConfig);
router.get('/mine', requireAuth, checkIns.mine);
router.get('/my-shop', requireAuth, checkIns.myShop);
router.get('/my-shop/stats', requireAuth, checkIns.myShopStats);
router.get('/my-shop/qr.png', requireAuth, checkIns.myShopQrPng);
router.get('/my-shop/poster.pdf', requireAuth, checkIns.myShopPosterPdf);
router.get('/admin/overview', requireScope('settings'), checkIns.adminGetOverview);
router.put('/admin/settings', requireScope('settings'), checkIns.adminSaveSettings);
router.post('/', requireAuth, checkInLimiter, checkIns.create);

module.exports = router;
