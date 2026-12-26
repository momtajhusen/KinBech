import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { parseStoreQr } from '../utils/storeQr';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';

const FRAME = 250;
const CORNER = 34;
const ACCENT = '#059669';

export default function ScanStoreQrScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const lock = useRef(false);

  const showToast = useCallback((text) => {
    setToast(text);
    setTimeout(() => setToast(''), 1800);
  }, []);

  const openShop = useCallback(
    async (shopId) => {
      setBusy(true);
      const { data, error, status } = await api.getShopById(shopId);
      setBusy(false);
      const shop = data?.shop || data;
      if (error || status === 404 || !(shop?._id || shop?.id || shop?.name)) {
        showToast(t('qrScan.shopMissing'));
        setTimeout(() => {
          lock.current = false;
        }, 400);
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      navigation.replace(ROUTES.SHOP_PROFILE, { shopId: String(shop._id || shop.id || shopId) });
    },
    [navigation, showToast, t]
  );

  const onScanned = useCallback(
    ({ data }) => {
      if (lock.current || busy) return;
      const parsed = parseStoreQr(data);
      if (!parsed) {
        lock.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        showToast(t('qrScan.notStoreQr'));
        setTimeout(() => {
          lock.current = false;
        }, 1800);
        return;
      }
      if (parsed.kind === 'checkin') {
        lock.current = true;
        showToast(t('qrScan.checkInQr'));
        setTimeout(() => {
          lock.current = false;
        }, 1800);
        return;
      }
      lock.current = true;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      openShop(parsed.shopId);
    },
    [busy, openShop, showToast, t]
  );

  const renderScanner = () => {
    if (!permission) {
      return (
        <View style={styles.cameraFallback}>
          <ActivityIndicator color="#FFFFFF" />
        </View>
      );
    }
    if (!permission.granted) {
      return (
        <View style={styles.cameraFallback}>
          <View style={styles.permIcon}>
            <Icon name="camera" size={34} color={ACCENT} />
          </View>
          <Text style={styles.permTitle}>{t('qrScan.cameraTitle')}</Text>
          <Text style={styles.permBody}>{t('qrScan.cameraBody')}</Text>
          <Pressable onPress={requestPermission} style={styles.permBtn}>
            <Text style={styles.permBtnText}>{t('qrScan.allowCamera')}</Text>
          </Pressable>
        </View>
      );
    }
    const scanning = focused && !busy;
    return (
      <View style={styles.cameraWrap}>
        {focused ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={scanning ? onScanned : undefined}
          />
        ) : null}
        <View pointerEvents="none" style={styles.overlay}>
          <View style={styles.frame}>
            <View style={[styles.corner, styles.cTL]} />
            <View style={[styles.corner, styles.cTR]} />
            <View style={[styles.corner, styles.cBL]} />
            <View style={[styles.corner, styles.cBR]} />
          </View>
          <Text style={styles.frameHint}>{t('qrScan.pointAtQr')}</Text>
        </View>
        <Pressable
          onPress={() => setTorch((v) => !v)}
          style={styles.torch}
          hitSlop={10}
          accessibilityLabel={t('qrScan.torch')}
        >
          <Icon name={torch ? 'flashlight' : 'flashlight-outline'} size={20} color="#FFFFFF" />
        </Pressable>
        {toast ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text style={styles.busyText}>{t('qrScan.opening')}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} style={styles.navBtn} hitSlop={10}>
          <Icon name="chevron-back" size={20} color="#FFFFFF" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t('qrScan.title')}</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {t('qrScan.subtitle')}
          </Text>
        </View>
      </View>
      <View style={{ flex: 1 }}>{renderScanner()}</View>
      <View style={[styles.how, { paddingBottom: insets.bottom + 14 }]}>
        {[
          ['qr-code-outline', t('qrScan.howWall')],
          ['scan-outline', t('qrScan.howScan')],
          ['storefront-outline', t('qrScan.howOpen')],
        ].map(([icon, text]) => (
          <View key={icon} style={styles.howItem}>
            <View style={styles.howIcon}>
              <Icon name={icon} size={16} color={ACCENT} />
            </View>
            <Text style={styles.howText} numberOfLines={2}>
              {text}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#065F46',
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  headerSub: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.9)', marginTop: 1 },
  cameraWrap: { flex: 1, backgroundColor: '#000000', overflow: 'hidden' },
  cameraFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
    backgroundColor: '#1C1917',
  },
  permIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ECFDF5',
  },
  permTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF', textAlign: 'center' },
  permBody: { fontSize: 13, lineHeight: 19, color: 'rgba(255,255,255,0.75)', textAlign: 'center' },
  permBtn: { marginTop: 6, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 14, backgroundColor: ACCENT },
  permBtnText: { fontSize: 14, fontWeight: '900', color: '#FFFFFF' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.28)' },
  frame: { width: FRAME, height: FRAME, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.04)' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#6EE7B7' },
  cTL: { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 22 },
  cTR: { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 22 },
  cBL: { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 22 },
  cBR: { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 22 },
  frameHint: {
    marginTop: 18,
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
  },
  torch: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  toast: {
    position: 'absolute',
    top: 18,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  toastText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  busy: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: 'rgba(0,0,0,0.6)' },
  busyText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  how: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 14,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  howItem: { flex: 1, alignItems: 'center', gap: 6 },
  howIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: `${ACCENT}18`,
  },
  howText: { fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: colors.textSecondary, textAlign: 'center' },
});
