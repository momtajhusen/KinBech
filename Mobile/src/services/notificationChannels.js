import { Platform } from 'react-native';
import i18n from 'i18next';

/**
 * Every Android channel the app or its native code creates, with the keys for its name.
 * Android lets an app rename an existing channel (name and description) by creating it again with the
 * same id; sound and vibration stay as they were, and importance is passed back unchanged so it never drops.
 * Native code (modules/kinbech-call, react-native-callkeep) creates its channels in English, so they are
 * renamed here once the saved language is known and again whenever the language changes.
 */
const CHANNELS = [
  { id: 'kinbech-alerts-v2', name: 'pushAlerts.alertsChannel' },
  { id: 'kinbech-updates', name: 'pushAlerts.digestChannel', description: 'pushAlerts.digestChannelDescription' },
  { id: 'kinbech-messages', name: 'settings.notifyMessages' },
  { id: 'kinbech-offers', name: 'settings.notifyOffers' },
  { id: 'kinbech-price', name: 'settings.notifyPriceDrops' },
  { id: 'kinbech-listing', name: 'settings.notifyListingStatus' },
  { id: 'kinbech-shop', name: 'settings.notifyShopUpdates' },
  { id: 'kinbech-tips', name: 'settings.notifyTips' },
  { id: 'incoming-calls-v2', name: 'callNotify.channelName' },
  { id: 'kinbech-incoming-call-v2', name: 'callNotify.channelName', description: 'notificationChannels.incomingDescription' },
  { id: 'kinbech-ongoing-call', name: 'notificationChannels.ongoing', description: 'notificationChannels.ongoingDescription' },
  { id: 'com.codersalpha.kinbech.calls', name: 'callKeep.channelName' },
];

let running = null;
let again = false;

function loadNotifee() {
  try {
    return require('@notifee/react-native').default;
  } catch {
    return null;
  }
}

async function renameAll() {
  const notifee = loadNotifee();
  if (!notifee) return;
  for (const channel of CHANNELS) {
    try {
      const existing = await notifee.getChannel(channel.id);
      if (!existing) continue;
      const name = i18n.t(channel.name);
      const description = channel.description ? i18n.t(channel.description) : existing.description;
      if (existing.name === name && (existing.description || '') === (description || '')) continue;
      await notifee.createChannel({
        id: channel.id,
        name,
        ...(description ? { description } : {}),
        importance: existing.importance,
      });
    } catch {
      // A channel we can't read or update keeps its old name until the next try.
    }
  }
}

/** Renames existing channels to the current app language. Never creates a channel. */
export function syncNotificationChannelNames() {
  if (Platform.OS !== 'android') return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = renameAll().finally(() => {
    running = null;
    if (again) {
      again = false;
      syncNotificationChannelNames();
    }
  });
  return running;
}

i18n.on('languageChanged', () => {
  syncNotificationChannelNames();
});
