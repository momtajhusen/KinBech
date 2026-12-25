const { Router } = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const flashDeals = require('../controllers/flashDealController');

const router = Router();

router.get('/rules', flashDeals.getRules);
router.get('/live', flashDeals.getLive);
router.get('/mine/stats', requireAuth, flashDeals.myStats);
router.get('/listing/:listingId', optionalAuth, flashDeals.getForListing);
router.post('/', requireAuth, flashDeals.create);
router.post('/:id/cancel', requireAuth, flashDeals.cancel);

module.exports = router;
