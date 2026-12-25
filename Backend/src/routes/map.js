const { Router } = require('express');
const { getNearbyMap, getPlaces } = require('../controllers/mapController');

const router = Router();

router.get('/nearby', getNearbyMap);
router.get('/places', getPlaces);

module.exports = router;
