const { Router } = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const agent = require('../controllers/agentController');
const admin = require('../controllers/adminAgentController');

const router = Router();

function requireAgentReports(req, res, next) {
  if (['super_admin', 'admin', 'moderator'].includes(req.user?.role)) return next();
  return res.status(403).json({ message: "Your admin role can't open field agent reports." });
}

// Field agent (own data only)
router.get('/agent/home', requireAuth, agent.getAgentHome);
router.get('/agent/training', requireAuth, agent.getTraining);
router.post('/agent/training', requireAuth, agent.postTraining);
router.get('/agent/flagged-photos', requireAuth, agent.getFlaggedPhotos);
router.get('/agent/targets', requireAuth, agent.listAgentTargets);
router.post('/agent/targets', requireAuth, agent.createWalkInTarget);
router.post('/agent/targets/:id/claim', requireAuth, agent.claimTarget);
router.get('/agent/shops/lookup', requireAuth, agent.lookupShop);
router.get('/agent/shops', requireAuth, agent.listAgentShops);
router.get('/agent/shops/:id', requireAuth, agent.getAgentShop);
router.post('/agent/visits', requireAuth, agent.startVisit);
router.post('/agent/visits/sync', requireAuth, agent.syncVisit);
router.get('/agent/visits/:id', requireAuth, agent.getVisit);
router.post('/agent/visits/:id/rate-list', requireAuth, agent.readVisitRateList);
router.get('/agent/visits/:id/status-poster.png', requireAuth, agent.downloadVisitStatusPoster);
router.patch('/agent/visits/:id', requireAuth, agent.patchVisit);
router.patch('/agent/visits/:id/steps/:key', requireAuth, agent.patchVisitStep);
router.post('/agent/visits/:id/submit', requireAuth, agent.submitVisit);
router.get('/agent/report', requireAuth, agent.getAgentReport);

// Super Admin manage + admin/moderator reports
router.get('/agents', requireAdmin, requireAgentReports, admin.listAgents);
router.post('/agents', requireAdmin, admin.createAgent);
router.patch('/agents/:id', requireAdmin, admin.patchAgent);
router.get('/agents/:id', requireAdmin, requireAgentReports, admin.getAgentDetail);
router.get('/admin/agents/:id/visits', requireAdmin, requireAgentReports, admin.listAgentVisits);
router.get('/admin/visits/:visitId', requireAdmin, requireAgentReports, admin.getAdminVisit);
router.get('/admin/agent-assignments', requireAdmin, requireAgentReports, admin.listAssignments);
router.post('/admin/agent-assignments', requireAdmin, admin.createAssignment);
router.patch('/admin/agent-assignments/:id', requireAdmin, admin.patchAssignment);
router.get('/admin/market-targets', requireAdmin, requireAgentReports, admin.listMarketTargets);
router.post('/admin/market-targets', requireAdmin, admin.createMarketTarget);
router.post('/admin/market-targets/import', requireAdmin, admin.importMarketTargets);
router.patch('/admin/market-targets/:id', requireAdmin, admin.patchMarketTarget);
router.get('/admin/onboarded-shops', requireAdmin, requireAgentReports, admin.listOnboardedShops);
router.get('/admin/follow-ups', requireAdmin, requireAgentReports, admin.followUpQueue);
router.get('/admin/agent-matrix', requireAdmin, requireAgentReports, admin.agentMatrix);
router.get('/admin/agent-routes', requireAdmin, requireAgentReports, admin.agentRoutes);
router.get('/admin/agent-performance', requireAdmin, requireAgentReports, admin.agentPerformanceBoard);
router.get('/admin/agent-leaderboard', requireAdmin, requireAgentReports, admin.agentLeaderboard);
router.get('/admin/agent-photo-reviews', requireAdmin, requireAgentReports, admin.photoReviewQueue);
router.get('/admin/agent-photo-reviews/random', requireAdmin, requireAgentReports, admin.randomPhoto);
router.patch('/admin/agent-photo-reviews/:id', requireAdmin, requireAgentReports, admin.patchPhotoReview);
router.get('/admin/agent-alerts', requireAdmin, requireAgentReports, admin.agentAlerts);
router.patch('/admin/agent-alerts/:id', requireAdmin, requireAgentReports, admin.patchAgentAlert);
router.get('/admin/agents-export', requireAdmin, requireAgentReports, admin.exportAgents);
router.get('/admin/shops/:shopId/onboarding', requireAdmin, requireAgentReports, admin.shopTimeline);
router.get('/admin/agent-categories', requireAdmin, requireAgentReports, admin.shopCategories);

module.exports = router;
