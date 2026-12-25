const { recordAudit } = require('../utils/audit');
const {
  getLeaderboard,
  listPeriods,
  userBadges,
  badgeShowcase,
  saveLeaderboardSettings,
  updateBadge,
  recheckAllBadges,
  finalizeMonth,
  adminOverview,
  periodKey,
  shiftPeriod,
} = require('../utils/leaderboard');

const ADMIN_ROLES = ['super_admin', 'admin'];

function sendError(res, next, error) {
  if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
  return next(error);
}

function requireAdminRole(req, res) {
  if (ADMIN_ROLES.includes(req.user?.role)) return true;
  res.status(403).json({ message: 'Only a super admin or admin can change the leaderboard' });
  return false;
}

/** GET /leaderboard?board=sellers|buyers&metric=&period=current|YYYY-MM */
async function board(req, res, next) {
  try {
    res.json(
      await getLeaderboard({
        board: req.query.board || 'sellers',
        metric: req.query.metric || undefined,
        period: req.query.period || 'current',
        viewerId: req.user?._id ? String(req.user._id) : '',
      })
    );
  } catch (error) {
    sendError(res, next, error);
  }
}

/** GET /leaderboard/periods — closed months with their podiums. */
async function periods(req, res, next) {
  try {
    res.json({ periods: await listPeriods({ limit: req.query.limit }) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** GET /leaderboard/badges/me — every badge with my progress. */
async function myBadges(req, res, next) {
  try {
    res.json(await badgeShowcase(req.user._id));
  } catch (error) {
    sendError(res, next, error);
  }
}

/** GET /leaderboard/badges/user/:userId — earned badges shown on a profile. */
async function badgesForUser(req, res, next) {
  try {
    res.json({ badges: await userBadges(req.params.userId) });
  } catch (error) {
    sendError(res, next, error);
  }
}

async function adminGetOverview(req, res, next) {
  try {
    res.json(await adminOverview());
  } catch (error) {
    sendError(res, next, error);
  }
}

async function adminSaveSettings(req, res, next) {
  try {
    if (!requireAdminRole(req, res)) return;
    const settings = await saveLeaderboardSettings(req.body || {});
    recordAudit(req, {
      action: 'settings.leaderboard',
      targetType: 'settings',
      summary: settings.enabled ? 'Updated leaderboard settings' : 'Turned off the leaderboard',
      meta: { fields: Object.keys(req.body || {}), settings },
    });
    res.json({ message: 'Leaderboard settings saved', settings });
  } catch (error) {
    sendError(res, next, error);
  }
}

async function adminUpdateBadge(req, res, next) {
  try {
    if (!requireAdminRole(req, res)) return;
    const badge = await updateBadge(req.params.key, req.body || {});
    recordAudit(req, {
      action: 'settings.badge',
      targetType: 'settings',
      summary: `Updated badge ${badge.key}`,
      meta: { key: badge.key, fields: Object.keys(req.body || {}), threshold: badge.threshold, active: badge.active },
    });
    res.json({ message: 'Badge saved', badge });
  } catch (error) {
    sendError(res, next, error);
  }
}

async function adminRecheckBadges(req, res, next) {
  try {
    if (!requireAdminRole(req, res)) return;
    const result = await recheckAllBadges();
    recordAudit(req, {
      action: 'settings.badge_recheck',
      targetType: 'settings',
      summary: `Rechecked badges for ${result.checked} users`,
      meta: result,
    });
    res.json({ message: 'Badges rechecked', ...result });
  } catch (error) {
    sendError(res, next, error);
  }
}

/** POST /leaderboard/admin/finalize { period? } — close a past month now (defaults to last month). */
async function adminFinalize(req, res, next) {
  try {
    if (!requireAdminRole(req, res)) return;
    const period = req.body?.period || shiftPeriod(periodKey(), -1);
    const result = await finalizeMonth(period, { trigger: 'admin' });
    if (result.busy) return res.status(409).json({ message: 'This month is being closed right now', code: 'BUSY' });
    if (!result.already) {
      recordAudit(req, {
        action: 'settings.leaderboard_finalize',
        targetType: 'settings',
        summary: `Closed leaderboard for ${period}`,
        meta: { period, winners: result.winners.length },
      });
    }
    res.json({
      message: result.already ? 'That month was already closed' : 'Month closed and rewards sent',
      ...result,
    });
  } catch (error) {
    sendError(res, next, error);
  }
}

module.exports = {
  board,
  periods,
  myBadges,
  badgesForUser,
  adminGetOverview,
  adminSaveSettings,
  adminUpdateBadge,
  adminRecheckBadges,
  adminFinalize,
};
