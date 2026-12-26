const DemandEvent = require('../models/DemandEvent');
const { getPlatformSettings } = require('../utils/platformSettings');
const { recordDemandEvent } = require('../utils/liveDemand');
const { matchDemandEvent } = require('../utils/demandMatch');
const { notifyGreenStores } = require('../utils/demandNotify');

/** POST /listings/demand — one submitted search. Typing-pause listing search does not call this. */
async function recordDemand(req, res, next) {
  try {
    const settings = await getPlatformSettings();
    const result = await recordDemandEvent({
      userId: req.user?._id,
      query: req.body?.q || req.body?.query,
      category: req.body?.category,
      lat: req.body?.lat,
      lng: req.body?.lng,
      settings: settings.liveDemand,
    });
    if (result.recorded && result.id) {
      const event = await DemandEvent.findById(result.id).lean();
      if (event) {
        await matchDemandEvent(event, settings.liveDemand);
        await notifyGreenStores(event, settings.liveDemand);
      }
    }
    return res.json({ recorded: result.recorded === true, reason: result.reason || null });
  } catch (error) {
    return next(error);
  }
}

module.exports = { recordDemand };
