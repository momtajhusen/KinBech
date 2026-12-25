const { Router } = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const {
  getSellerCategoryCounts,
  getSellers,
  searchSellers,
  getFeaturedSellers,
  getPopularSellers,
  getNearbySellers,
  getSeller,
} = require('../controllers/sellerController');
const {
  getShowroom,
  toggleFollowShowroom,
  updateMyShowroom,
} = require('../controllers/showroomController');

const router = Router();

router.get('/', getSellers);
router.get('/search', searchSellers);
router.get('/category-counts', getSellerCategoryCounts);
router.get('/featured', getFeaturedSellers);
router.get('/popular', getPopularSellers);
router.get('/nearby', getNearbySellers);
router.patch('/me/showroom', requireAuth, updateMyShowroom);
router.get('/:sellerId/showroom', optionalAuth, getShowroom);
router.post('/:sellerId/follow', requireAuth, toggleFollowShowroom);
router.get('/:sellerId', getSeller);

module.exports = router;
