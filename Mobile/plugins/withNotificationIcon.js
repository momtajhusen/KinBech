const fs = require('fs');
const path = require('path');
const {
  AndroidConfig,
  withAndroidColors,
  withAndroidManifest,
  withDangerousMod,
} = require('expo/config-plugins');

const COLOR = '#047857';
const DENSITIES = [
  ['drawable-mdpi', 'notification_icon-mdpi.png'],
  ['drawable-hdpi', 'notification_icon-hdpi.png'],
  ['drawable-xhdpi', 'notification_icon-xhdpi.png'],
  ['drawable-xxhdpi', 'notification_icon-xxhdpi.png'],
  ['drawable-xxxhdpi', 'notification_icon-xxxhdpi.png'],
];

/**
 * Ships a white-on-transparent notification small icon and wires FCM defaults
 * (no expo-notifications dependency — KinBech uses Firebase Messaging).
 */
function withNotificationIcon(config) {
  config = withAndroidColors(config, (mod) => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, {
      name: 'notification_icon_color',
      value: COLOR,
    });
    return mod;
  });

  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    if (!manifest.$) manifest.$ = {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    if (!app['meta-data']) app['meta-data'] = [];
    const metas = app['meta-data'];

    const upsert = (name, resource) => {
      const existing = metas.find((m) => m.$?.['android:name'] === name);
      if (existing) {
        existing.$['android:resource'] = resource;
        existing.$['tools:replace'] = 'android:resource';
      } else {
        metas.push({
          $: {
            'android:name': name,
            'android:resource': resource,
            'tools:replace': 'android:resource',
          },
        });
      }
    };

    upsert(
      'com.google.firebase.messaging.default_notification_icon',
      '@drawable/notification_icon'
    );
    upsert(
      'com.google.firebase.messaging.default_notification_color',
      '@color/notification_icon_color'
    );
    return mod;
  });

  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const srcDir = path.join(
        mod.modRequest.projectRoot,
        'assets/icons/notification'
      );
      const resRoot = path.join(
        mod.modRequest.platformProjectRoot,
        'app/src/main/res'
      );
      for (const [folder, file] of DENSITIES) {
        const src = path.join(srcDir, file);
        if (!fs.existsSync(src)) {
          throw new Error(`withNotificationIcon: missing ${src}`);
        }
        const dir = path.join(resRoot, folder);
        await fs.promises.mkdir(dir, { recursive: true });
        await fs.promises.copyFile(src, path.join(dir, 'notification_icon.png'));
      }
      // Also copy xxxhdpi into drawable/ for CallKeep foregroundService lookup
      await fs.promises.mkdir(path.join(resRoot, 'drawable'), { recursive: true });
      await fs.promises.copyFile(
        path.join(srcDir, 'notification_icon-xxxhdpi.png'),
        path.join(resRoot, 'drawable', 'notification_icon.png')
      );
      return mod;
    },
  ]);
}

module.exports = withNotificationIcon;
