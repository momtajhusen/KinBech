const { Router } = require('express');
const { requireAuth, requireScope, optionalAuth } = require('../middleware/auth');
const leaderboard = require('../controllers/leaderboardController');

const router = Router();

router.get('/', optionalAuth, leaderboard.board);
router.get('/periods', leaderboard.periods);
router.get('/badges/me', requireAuth, leaderboard.myBadges);
router.get('/badges/user/:userId', leaderboard.badgesForUser);
router.get('/admin/overview', requireScope('settings'), leaderboard.adminGetOverview);
router.put('/admin/settings', requireScope('settings'), leaderboard.adminSaveSettings);
router.put('/admin/badges/:key', requireScope('settings'), leaderboard.adminUpdateBadge);
router.post('/admin/badges/recheck', requireScope('settings'), leaderboard.adminRecheckBadges);
router.post('/admin/finalize', requireScope('settings'), leaderboard.adminFinalize);

module.exports = router;
