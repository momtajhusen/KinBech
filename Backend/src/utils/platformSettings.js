const PlatformSettings = require('../models/PlatformSettings');
const { presentFieldAgents } = require('./fieldAgents');
const { LIVE_DEMAND_LIMITS, presentLiveDemand } = require('./liveDemand');
const { presentPushRules } = require('./pushRules');

const DEFAULTS = {
  listingExpiryDays: 0,
  minListingPrice: 0,
  defaultCurrency: 'NPR',
  supportEmail: 'support@kinbech.com',
  individualDailyListings: 0,
  shopDailyListings: 0,
};

const MAX_DAILY_LISTINGS = 1000;
const REFERRAL_MILESTONES = ['listing', 'purchase', 'either'];
const REFERRAL_LIMITS = {
  referrerCredits: [0, 10],
  inviteeCredits: [0, 10],
  monthlyCap: [0, 100],
  maxPerIp: [0, 50],
  maxAccountAgeDays: [0, 90],
};
const REFERRAL_DEFAULTS = {
  milestone: 'listing',
  referrerCredits: 1,
  inviteeCredits: 1,
  monthlyCap: 10,
  maxPerIp: 2,
  maxAccountAgeDays: 7,
};

function presentReferral(raw = {}) {
  const out = { ...REFERRAL_DEFAULTS };
  if (REFERRAL_MILESTONES.includes(raw.milestone)) out.milestone = raw.milestone;
  for (const [key, [min, max]] of Object.entries(REFERRAL_LIMITS)) {
    const value = Number(raw[key]);
    if (Number.isInteger(value) && value >= min && value <= max) out[key] = value;
  }
  return out;
}

/** Paid boost tiers. Hours are fixed; admins set the price and can switch a tier off. */
const BOOST_TIERS = [
  { id: 'boost_24h', hours: 24, price: 99 },
  { id: 'boost_3d', hours: 72, price: 249 },
  { id: 'boost_7d', hours: 168, price: 499 },
];
const BOOST_MAX_PRICE = 100000;

function presentBoostPlans(raw = {}) {
  const saved = raw.tiers || {};
  return {
    tiers: BOOST_TIERS.map((tier) => {
      const row = saved[tier.id] || {};
      const price = Number(row.price);
      return {
        ...tier,
        price: Number.isInteger(price) && price >= 1 && price <= BOOST_MAX_PRICE ? price : tier.price,
        active: row.active === undefined ? true : Boolean(row.active),
      };
    }),
  };
}

function present(doc) {
  return {
    listingExpiryDays: Number(doc?.listingExpiryDays) || 0,
    minListingPrice: Number(doc?.minListingPrice) || 0,
    defaultCurrency: doc?.defaultCurrency || DEFAULTS.defaultCurrency,
    supportEmail: doc?.supportEmail || DEFAULTS.supportEmail,
    individualDailyListings: Number(doc?.individualDailyListings) || 0,
    shopDailyListings: Number(doc?.shopDailyListings) || 0,
    referral: presentReferral(doc?.referral || {}),
    boostPlans: presentBoostPlans(doc?.boostPlans || {}),
    fieldAgents: presentFieldAgents(doc?.fieldAgents || {}),
    statusPoster: presentStatusPoster(doc?.statusPoster || {}),
    liveDemand: presentLiveDemand(doc?.liveDemand || {}),
    pushRules: presentPushRules(doc?.pushRules || {}),
  };
}

function presentStatusPoster(raw = {}) {
  const itemCount = Number(raw.itemCount);
  return {
    enabled: raw.enabled === true,
    itemCount: Number.isInteger(itemCount) && itemCount >= 1 && itemCount <= 6 ? itemCount : 3,
  };
}

async function getPlatformSettings() {
  const doc = await PlatformSettings.findOne({ key: 'platform' }).lean();
  return present(doc);
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

/** Saves only the fields sent, so one admin card can save without resetting the others. */
async function savePlatformSettings(input) {
  const update = { key: 'platform' };
  if (input.listingExpiryDays !== undefined) {
    update.listingExpiryDays = Math.max(0, Number(input.listingExpiryDays) || 0);
  }
  if (input.minListingPrice !== undefined) {
    update.minListingPrice = Math.max(0, Number(input.minListingPrice) || 0);
  }
  if (input.defaultCurrency !== undefined) {
    const currency = String(input.defaultCurrency || DEFAULTS.defaultCurrency).trim().toUpperCase();
    if (!['NPR', 'USD', 'EUR'].includes(currency)) throw badRequest('Currency must be NPR, USD, or EUR');
    update.defaultCurrency = currency;
  }
  if (input.supportEmail !== undefined) {
    const email = String(input.supportEmail || DEFAULTS.supportEmail).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Support email is invalid');
    update.supportEmail = email;
  }
  for (const key of ['individualDailyListings', 'shopDailyListings']) {
    if (input[key] === undefined) continue;
    const value = Number(input[key]);
    if (!Number.isInteger(value) || value < 0 || value > MAX_DAILY_LISTINGS) {
      throw badRequest(`Daily post limit must be a whole number from 0 to ${MAX_DAILY_LISTINGS}`);
    }
    update[key] = value;
  }
  if (input.referral !== undefined) {
    const raw = input.referral || {};
    if (raw.milestone !== undefined && !REFERRAL_MILESTONES.includes(raw.milestone)) {
      throw badRequest('Referral milestone must be listing, purchase, or either');
    }
    for (const [key, [min, max]] of Object.entries(REFERRAL_LIMITS)) {
      if (raw[key] === undefined) continue;
      const value = Number(raw[key]);
      if (!Number.isInteger(value) || value < min || value > max) {
        throw badRequest(`Referral ${key} must be a whole number from ${min} to ${max}`);
      }
    }
    const current = await PlatformSettings.findOne({ key: 'platform' }).select('referral').lean();
    update.referral = presentReferral({ ...presentReferral(current?.referral || {}), ...raw });
  }
  if (input.boostPlans !== undefined) {
    const rows = Array.isArray(input.boostPlans?.tiers) ? input.boostPlans.tiers : [];
    const current = presentBoostPlans(
      (await PlatformSettings.findOne({ key: 'platform' }).select('boostPlans').lean())?.boostPlans || {}
    );
    const tiers = Object.fromEntries(current.tiers.map((tier) => [tier.id, { price: tier.price, active: tier.active }]));
    for (const row of rows) {
      if (!tiers[row?.id]) throw badRequest('Unknown boost tier');
      if (row.price !== undefined) {
        const price = Number(row.price);
        if (!Number.isInteger(price) || price < 1 || price > BOOST_MAX_PRICE) {
          throw badRequest(`Boost price must be a whole number from 1 to ${BOOST_MAX_PRICE}`);
        }
        tiers[row.id].price = price;
      }
      if (row.active !== undefined) tiers[row.id].active = Boolean(row.active);
    }
    if (!Object.values(tiers).some((tier) => tier.active)) throw badRequest('Keep at least one boost tier on');
    update.boostPlans = { tiers };
  }
  if (input.statusPoster !== undefined) {
    const current = presentStatusPoster(
      (await PlatformSettings.findOne({ key: 'platform' }).select('statusPoster').lean())?.statusPoster || {}
    );
    const next = { ...current, ...(input.statusPoster || {}) };
    if (input.statusPoster.itemCount !== undefined) {
      const itemCount = Number(input.statusPoster.itemCount);
      if (!Number.isInteger(itemCount) || itemCount < 1 || itemCount > 6) {
        throw badRequest('Status poster item count must be a whole number from 1 to 6');
      }
    }
    update.statusPoster = presentStatusPoster(next);
  }
  if (input.liveDemand !== undefined) {
    const raw = input.liveDemand || {};
    for (const [key, [min, max]] of Object.entries(LIVE_DEMAND_LIMITS)) {
      if (raw[key] === undefined) continue;
      const value = Number(raw[key]);
      if (!Number.isInteger(value) || value < min || value > max) {
        throw badRequest(`Live demand ${key} must be a whole number from ${min} to ${max}`);
      }
    }
    const current = presentLiveDemand(
      (await PlatformSettings.findOne({ key: 'platform' }).select('liveDemand').lean())?.liveDemand || {}
    );
    update.liveDemand = presentLiveDemand({ ...current, ...raw, enabled: raw.enabled === undefined ? current.enabled : raw.enabled === true });
  }
  if (input.pushRules !== undefined) {
    update.pushRules = presentPushRules({ enabled: input.pushRules?.enabled === true });
  }
  if (input.fieldAgents !== undefined) {
    const current = presentFieldAgents(
      (await PlatformSettings.findOne({ key: 'platform' }).select('fieldAgents').lean())?.fieldAgents || {}
    );
    update.fieldAgents = presentFieldAgents({ ...current, ...(input.fieldAgents || {}) });
  }
  const doc = await PlatformSettings.findOneAndUpdate(
    { key: 'platform' },
    { $set: update },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return present(doc);
}

module.exports = {
  getPlatformSettings,
  savePlatformSettings,
  presentReferral,
  presentBoostPlans,
  presentStatusPoster,
  presentLiveDemand,
  presentPushRules,
  REFERRAL_DEFAULTS,
  BOOST_TIERS,
  MAX_DAILY_LISTINGS,
};
