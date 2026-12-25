const { Router } = require('express');
const { requireAuth, requireScope, optionalAuth } = require('../middleware/auth');
const { auditRoute } = require('../utils/audit');
const spots = require('../controllers/meetupSpotController');

const router = Router();
const admin = requireScope('moderation');

router.get('/admin/list', admin, spots.adminList);
router.post('/admin', admin, auditRoute('meetup_spot.create', { targetType: 'meetup_spot' }), spots.adminCreate);
router.post('/admin/seed', admin, auditRoute('meetup_spot.seed', { targetType: 'meetup_spot' }), spots.adminSeed);
router.put('/admin/:id', admin, auditRoute('meetup_spot.update', { targetType: 'meetup_spot', param: 'id' }), spots.adminUpdate);
router.delete('/admin/:id', admin, auditRoute('meetup_spot.delete', { targetType: 'meetup_spot', param: 'id' }), spots.adminDelete);
router.post('/admin/:id/flag', admin, auditRoute('meetup_spot.flag', { targetType: 'meetup_spot', param: 'id' }), spots.adminFlag);
router.post('/admin/:id/reviewed', admin, auditRoute('meetup_spot.reviewed', { targetType: 'meetup_spot', param: 'id' }), spots.adminMarkReviewed);
router.post('/admin/:id/verify', admin, auditRoute('meetup_spot.verify_pin', { targetType: 'meetup_spot', param: 'id' }), spots.adminVerifyPin);
router.get('/admin/:id/feedback', admin, spots.adminFeedback);

router.get('/', spots.getSpots);
router.get('/areas', spots.getAreas);
router.get('/:id', optionalAuth, spots.getSpot);
router.post('/:id/feedback', requireAuth, spots.postFeedback);

module.exports = router;
