const { Router } = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const groupBuys = require('../controllers/groupBuyController');

const router = Router();

router.get('/rules', groupBuys.getRules);
router.get('/mine/stats', requireAuth, groupBuys.myStats);
router.get('/mine/joined', requireAuth, groupBuys.myJoined);
router.get('/listing/:listingId', optionalAuth, groupBuys.getForListing);
router.post('/', requireAuth, groupBuys.create);
router.get('/:id', optionalAuth, groupBuys.getOne);
router.post('/:id/join', requireAuth, groupBuys.join);
router.post('/:id/leave', requireAuth, groupBuys.leave);
router.post('/:id/cancel', requireAuth, groupBuys.cancel);

module.exports = router;
