const { Router } = require('express');
const {
  sendPushNotification,
  getPushHistory,
  searchPushUsers,
  getSegmentCounts,
} = require('../controllers/adminPushController');
const { requireScope } = require('../middleware/auth');
const { auditRoute } = require('../utils/audit');
const { interestAlertStats, saveInterestAlertSettings } = require('../utils/interestAlerts');

const router = Router();

// The `push` scope belongs to super_admin only (utils/adminScopes).
router.use(requireScope('push'));

router.get('/interest/stats', async (_req, res, next) => {
  try {
    res.json(await interestAlertStats());
  } catch (error) {
    next(error);
  }
});

router.put('/interest/settings', auditRoute('notifications.interest.settings', { targetType: 'settings' }), async (req, res, next) => {
  try {
    res.json({ settings: await saveInterestAlertSettings(req.body || {}) });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    return next(error);
  }
});

router.get('/users', searchPushUsers);
router.get('/segments', getSegmentCounts);
router.get('/history', getPushHistory);
router.get('/push-rules/stats', async (_req, res, next) => {
  try {
    const { getPlatformSettings } = require('../utils/platformSettings');
    const { pushRuleStats } = require('../utils/pushRules');
    const settings = await getPlatformSettings();
    res.json({ enabled: settings.pushRules?.enabled === true, ...(await pushRuleStats()) });
  } catch (error) {
    next(error);
  }
});
router.post('/send', auditRoute('notifications.push.send', { targetType: 'push' }), sendPushNotification);

module.exports = router;
