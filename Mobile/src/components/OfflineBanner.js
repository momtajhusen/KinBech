import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { useIsOnline } from '../services/connectivity';

const BACK_ONLINE_MS = 2200;

/** Pill under the status bar while the API is unreachable, then a short "back online" note. */
export default function OfflineBanner() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const online = useIsOnline();
  const [mode, setMode] = useState(online ? 'hidden' : 'offline');
  const wasOffline = useRef(!online);
  const opacity = useRef(new Animated.Value(online ? 0 : 1)).current;

  useEffect(() => {
    let timer;
    if (!online) {
      wasOffline.current = true;
      setMode('offline');
    } else if (wasOffline.current) {
      wasOffline.current = false;
      setMode('online');
      timer = setTimeout(() => setMode('hidden'), BACK_ONLINE_MS);
    }
    return () => clearTimeout(timer);
  }, [online]);

  useEffect(() => {
    Animated.timing(opacity, { toValue: mode === 'hidden' ? 0 : 1, duration: 220, useNativeDriver: true }).start();
  }, [mode, opacity]);

  if (mode === 'hidden') return null;
  const offline = mode === 'offline';

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.wrap, { top: insets.top + 6, opacity }]}
    >
      <Animated.View style={[styles.pill, offline ? styles.offline : styles.online]}>
        <Icon name={offline ? 'cloud-offline' : 'checkmark-circle'} size={14} color="#fff" />
        <Text style={styles.text} numberOfLines={1}>
          {offline ? t('offline.banner') : t('offline.backOnline')}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 1000, elevation: 20 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '92%',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  offline: { backgroundColor: '#374151' },
  online: { backgroundColor: '#047857' },
  text: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
});
