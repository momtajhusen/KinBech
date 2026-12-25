const User = require('../models/User');

/** Phones per account that keep getting pushes; the least recently registered one drops off. */
const MAX_DEVICES = 5;

const NEWEST_TOKEN = { $ifNull: [{ $arrayElemAt: ['$pushDevices.token', -1] }, ''] };

/** Every push token the user can be reached on, newest last. Accounts saved before pushDevices only have fcmToken. */
function tokensOf(user) {
  const tokens = (user?.pushDevices || []).map((device) => device.token).filter(Boolean);
  if (!tokens.length && user?.fcmToken) tokens.push(user.fcmToken);
  return [...new Set(tokens)];
}

function clean(value, max) {
  return String(value || '').trim().slice(0, max);
}

/**
 * Links `token` to this phone for `userId`. The same phone (install id) or the same token replaces its
 * old row; other phones keep theirs. A token can ring only one account, so it leaves any other user.
 */
async function saveUserDevice(userId, { token, installId = '', platform = '', deviceName = '' }) {
  const value = clean(token, 4096);
  if (!value) return;
  const install = clean(installId, 64).replace(/[^A-Za-z0-9-]/g, '');
  await removeTokens([value], { exceptUser: userId });

  const entry = {
    token: value,
    installId: install,
    platform: clean(platform, 20),
    deviceName: clean(deviceName, 120),
    updatedAt: new Date(),
  };
  const keep = install
    ? { $and: [{ $ne: ['$$this.token', value] }, { $ne: ['$$this.installId', install] }] }
    : { $ne: ['$$this.token', value] };
  await User.updateOne({ _id: userId }, [
    {
      // A token saved before pushDevices existed is another phone until FCM says it is dead.
      $set: {
        pushDevices: {
          $cond: [
            { $and: [{ $eq: [{ $size: { $ifNull: ['$pushDevices', []] } }, 0] }, { $gt: [{ $ifNull: ['$fcmToken', ''] }, ''] }] },
            [{ token: '$fcmToken', installId: '', platform: '', deviceName: '', updatedAt: '$updatedAt' }],
            { $ifNull: ['$pushDevices', []] },
          ],
        },
      },
    },
    {
      $set: {
        pushDevices: {
          $slice: [{ $concatArrays: [{ $filter: { input: '$pushDevices', cond: keep } }, [{ $literal: entry }]] }, -MAX_DEVICES],
        },
      },
    },
    { $set: { fcmToken: value } },
  ]);
}

/**
 * Drops `tokens` from every account that has them (or only `onlyUser`, or everyone but `exceptUser`).
 * Used when FCM reports a token dead and when a phone signs out.
 */
async function removeTokens(tokens, { onlyUser = null, exceptUser = null } = {}) {
  const list = [...new Set((tokens || []).map((t) => String(t || '').trim()).filter(Boolean))];
  if (!list.length) return;
  const filter = { $or: [{ 'pushDevices.token': { $in: list } }, { fcmToken: { $in: list } }] };
  if (onlyUser) filter._id = onlyUser;
  else if (exceptUser) filter._id = { $ne: exceptUser };
  await User.updateMany(filter, [
    {
      $set: {
        pushDevices: {
          $filter: { input: { $ifNull: ['$pushDevices', []] }, cond: { $not: [{ $in: ['$$this.token', { $literal: list }] }] } },
        },
      },
    },
    { $set: { fcmToken: NEWEST_TOKEN } },
  ]);
}

/** Forgets the phone behind a signed-out session, so it stops ringing for this account. */
async function removeInstall(userId, installId) {
  const install = clean(installId, 64);
  if (!userId || !install) return;
  await User.updateOne({ _id: userId, 'pushDevices.installId': install }, [
    {
      $set: {
        pushDevices: { $filter: { input: '$pushDevices', cond: { $ne: ['$$this.installId', { $literal: install }] } } },
      },
    },
    { $set: { fcmToken: NEWEST_TOKEN } },
  ]);
}

/** Every phone of this user stops getting pushes (account deletion). */
function clearDevicesUpdate() {
  return { fcmToken: '', pushDevices: [] };
}

module.exports = { MAX_DEVICES, tokensOf, saveUserDevice, removeTokens, removeInstall, clearDevicesUpdate };
