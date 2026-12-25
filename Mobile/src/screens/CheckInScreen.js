import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Icon from '../components/Icon';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { formatPrice, thumbUrl } from '../utils/listing';
import { CHECKIN_ACCENT, CHECKIN_COLORS, checkInError, formatDateTime, looksLikeCheckInCode, rewardLabel } from '../utils/checkIn';

const BURST = 12;
const FRAME = 250;

function Burst() {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withDelay(150, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [progress]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: BURST }, (_, i) => (
        <BurstDot key={i} index={i} progress={progress} />
      ))}
    </View>
  );
}

function BurstDot({ index, progress }) {
  const angle = (index / BURST) * Math.PI * 2;
  const distance = 92 + (index % 3) * 14;
  const color = ['#F59E0B', '#EA580C', '#22C55E', '#FDE047'][index % 4];
  const style = useAnimatedStyle(() => ({
    opacity: progress.value < 0.85 ? progress.value * 1.6 : (1 - progress.value) * 6,
    transform: [
      { translateX: Math.cos(angle) * distance * progress.value },
      { translateY: Math.sin(angle) * distance * progress.value },
      { scale: 1 - progress.value * 0.4 },
    ],
  }));
  return <Animated.View style={[burstStyles.dot, { backgroundColor: color }, style]} />;
}

const burstStyles = StyleSheet.create({
  dot: { position: 'absolute', left: '50%', top: '50%', width: 12, height: 12, marginLeft: -6, marginTop: -6, borderRadius: 6 },
});

function SuccessView({ result, onDone, onHistory, styles, t }) {
  const ring = useSharedValue(0);
  const check = useSharedValue(0);
  const card = useSharedValue(0);
  useEffect(() => {
    ring.value = withRepeat(withSequence(withTiming(1, { duration: 1400 }), withTiming(0, { duration: 0 })), -1);
    check.value = withSpring(1, { damping: 9, stiffness: 140 });
    card.value = withDelay(350, withSpring(1, { damping: 14 }));
  }, [ring, check, card]);
  const ringStyle = useAnimatedStyle(() => ({ opacity: 0.55 * (1 - ring.value), transform: [{ scale: 1 + ring.value * 0.7 }] }));
  const checkStyle = useAnimatedStyle(() => ({ transform: [{ scale: check.value }, { rotate: `${(1 - check.value) * -45}deg` }] }));
  const cardStyle = useAnimatedStyle(() => ({ opacity: card.value, transform: [{ translateY: (1 - card.value) * 40 }] }));
  const boost = result.reward?.type === 'boost';
  return (
    <LinearGradient colors={CHECKIN_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.successRoot}>
      <View style={styles.successBadgeWrap}>
        <Animated.View style={[styles.successRing, ringStyle]} />
        <Burst />
        <Animated.View style={[styles.successBadge, checkStyle]}>
          <Icon name="checkmark" size={64} color={CHECKIN_ACCENT} />
        </Animated.View>
      </View>
      <Text style={styles.successTitle}>{t('checkIn.successTitle')}</Text>
      <Text style={styles.successShop} numberOfLines={2}>{result.checkIn?.shopName}</Text>
      <Animated.View style={[styles.rewardCard, cardStyle]}>
        <Text style={styles.rewardLabel}>{boost ? t('checkIn.youGotBoost') : t('checkIn.youGotCredit')}</Text>
        <Text style={styles.rewardValue}>+{rewardLabel(result.reward, t, formatPrice)}</Text>
        <View style={styles.rewardDivider} />
        <Text style={styles.rewardBalance}>
          {boost
            ? t('checkIn.boostBalance', { count: result.balance?.featuredCredits || 0 })
            : t('checkIn.walletBalance', { amount: formatPrice(result.balance?.walletCredit || 0) })}
        </Text>
        <Text style={styles.rewardNext}>{t('checkIn.nextVisit', { when: formatDateTime(result.nextEligibleAt) })}</Text>
      </Animated.View>
      <View style={styles.successActions}>
        <Pressable onPress={onDone} style={styles.successPrimary}>
          <Text style={styles.successPrimaryText}>{t('checkIn.done')}</Text>
        </Pressable>
        <Pressable onPress={onHistory} style={styles.successSecondary}>
          <Text style={styles.successSecondaryText}>{t('checkIn.viewHistory')}</Text>
        </Pressable>
      </View>
    </LinearGradient>
  );
}

function ScanLine() {
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = withRepeat(withSequence(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.quad) }), withTiming(0, { duration: 1600, easing: Easing.inOut(Easing.quad) })), -1);
  }, [y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * (FRAME - 4) }] }));
  return <Animated.View style={[scanLineStyle, style]} />;
}

const scanLineStyle = { position: 'absolute', left: 10, right: 10, top: 0, height: 3, borderRadius: 2, backgroundColor: '#FDBA74' };

export default function CheckInScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();

  const [tab, setTab] = useState(route?.params?.initialTab === 'history' ? 'history' : 'scan');
  const [phase, setPhase] = useState('scan');
  const [config, setConfig] = useState(null);
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const [toast, setToast] = useState('');
  const [history, setHistory] = useState(null);
  const [torch, setTorch] = useState(false);
  const lock = useRef(false);
  const toastTimer = useRef(null);

  const loadHistory = useCallback(async () => {
    const { data } = await api.getMyCheckIns();
    if (data) {
      setHistory(data);
      if (data.config) setConfig(data.config);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      api.getCheckInConfig().then(({ data }) => data?.config && setConfig(data.config));
      loadHistory();
    }, [loadHistory])
  );

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const showToast = (text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  };

  const reset = () => {
    setResult(null);
    setFailure(null);
    setPhase('scan');
    lock.current = false;
  };

  const submit = async (code) => {
    setPhase('locating');
    let position;
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') throw new Error('denied');
      position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    } catch {
      setFailure({ icon: 'location', title: t('checkIn.errNoGpsTitle'), body: t('checkIn.errNoGps'), code: 'NO_GPS' });
      setPhase('error');
      return;
    }
    setPhase('verifying');
    const { data, error } = await api.checkIn({
      code,
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
      mocked: Boolean(position.mocked),
    });
    if (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setFailure(checkInError(data, error, t, formatDateTime));
      setPhase('error');
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setResult(data);
    setPhase('success');
    loadHistory();
  };

  const onScanned = ({ data }) => {
    if (lock.current) return;
    if (!looksLikeCheckInCode(data)) {
      lock.current = true;
      showToast(t('checkIn.notCheckInQr'));
      setTimeout(() => {
        lock.current = false;
      }, 1800);
      return;
    }
    lock.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    submit(data);
  };

  if (phase === 'success' && result) {
    return (
      <View style={styles.root}>
        <ThemeStatusBar variant="light" />
        <SuccessView
          result={result}
          styles={styles}
          t={t}
          onDone={() => navigation.goBack()}
          onHistory={() => {
            reset();
            setTab('history');
          }}
        />
      </View>
    );
  }

  const configLine = config
    ? config.enabled
      ? t('checkIn.earnLine', {
          reward: rewardLabel({ type: config.rewardType, amount: config.rewardType === 'boost' ? config.boostCredits : config.creditAmount }, t, formatPrice),
          count: config.maxPerWeek,
        })
      : t('checkIn.errDisabled')
    : '';

  const renderScanner = () => {
    if (!permission) return <View style={styles.cameraFallback}><ActivityIndicator color="#FFFFFF" /></View>;
    if (!permission.granted) {
      return (
        <View style={styles.cameraFallback}>
          <View style={styles.permIcon}>
            <Icon name="camera" size={34} color={CHECKIN_ACCENT} />
          </View>
          <Text style={styles.permTitle}>{t('checkIn.cameraTitle')}</Text>
          <Text style={styles.permBody}>{t('checkIn.cameraBody')}</Text>
          <Pressable onPress={requestPermission} style={styles.permBtn}>
            <Text style={styles.permBtnText}>{t('checkIn.allowCamera')}</Text>
          </Pressable>
        </View>
      );
    }
    const scanning = phase === 'scan' && focused && tab === 'scan';
    return (
      <View style={styles.cameraWrap}>
        {focused && tab === 'scan' ? (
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
            {scanning ? <ScanLine /> : null}
          </View>
          <Text style={styles.frameHint}>{t('checkIn.pointAtQr')}</Text>
        </View>
        <Pressable onPress={() => setTorch((v) => !v)} style={[styles.torch, { bottom: 18 }]} hitSlop={10} accessibilityLabel={t('checkIn.torch')}>
          <Icon name={torch ? 'flashlight' : 'flashlight-outline'} size={20} color="#FFFFFF" />
        </Pressable>
        {toast ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}
        {phase === 'locating' || phase === 'verifying' ? (
          <View style={styles.busy}>
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text style={styles.busyText}>{phase === 'locating' ? t('checkIn.locating') : t('checkIn.verifying')}</Text>
          </View>
        ) : null}
        {phase === 'error' && failure ? (
          <View style={styles.errorSheet}>
            <View style={styles.errorIcon}>
              <Icon name={failure.icon} size={26} color={colors.error} />
            </View>
            <Text style={styles.errorTitle}>{failure.title}</Text>
            <Text style={styles.errorBody}>{failure.body}</Text>
            <Pressable onPress={reset} style={styles.errorBtn}>
              <Icon name="scan" size={16} color="#FFFFFF" />
              <Text style={styles.errorBtnText}>{t('checkIn.scanAgain')}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  };

  const renderHistory = () => {
    if (!history) return <ActivityIndicator style={{ marginTop: 40 }} color={CHECKIN_ACCENT} />;
    const totals = history.totals || {};
    return (
      <FlatList
        data={history.checkIns}
        keyExtractor={(item) => item.id}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={9}
        removeClippedSubviews
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 10 }}
        ListHeaderComponent={
          <LinearGradient colors={CHECKIN_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.totalsCard}>
            <Text style={styles.totalsLabel}>{t('checkIn.walletCredit')}</Text>
            <Text style={styles.totalsValue}>{formatPrice(history.balance?.walletCredit || 0)}</Text>
            <View style={styles.totalsRow}>
              {[
                [String(totals.count || 0), t('checkIn.statVisits')],
                [String(totals.shops || 0), t('checkIn.statShops')],
                [String(totals.boostEarned || 0), t('checkIn.statBoosts')],
              ].map(([value, label]) => (
                <View key={label} style={styles.totalsCell}>
                  <Text style={styles.totalsCellValue}>{value}</Text>
                  <Text style={styles.totalsCellLabel}>{label}</Text>
                </View>
              ))}
            </View>
          </LinearGradient>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Icon name="footsteps-outline" size={40} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>{t('checkIn.emptyTitle')}</Text>
            <Text style={styles.emptyBody}>{t('checkIn.emptyBody')}</Text>
            <Pressable onPress={() => setTab('scan')} style={styles.emptyBtn}>
              <Text style={styles.emptyBtnText}>{t('checkIn.scanNow')}</Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => navigation.navigate(ROUTES.SHOP_PROFILE, { shopId: item.shopId })} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}>
            <View style={styles.rowLogo}>
              {item.shopLogo ? (
                <Image source={{ uri: thumbUrl(item.shopLogo, 200) }} resizeMethod="resize" style={styles.rowLogoImg} />
              ) : (
                <Icon name="storefront" size={18} color={CHECKIN_ACCENT} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle} numberOfLines={1}>{item.shopName || t('checkIn.shop')}</Text>
              <Text style={styles.rowSub} numberOfLines={1}>{formatDateTime(item.scannedAt)}{item.shopLocation ? ` · ${item.shopLocation}` : ''}</Text>
            </View>
            <View style={styles.rowReward}>
              <Text style={styles.rowRewardText}>
                +{item.rewardType === 'boost' ? t('checkIn.boostReward', { count: item.boostCredits }) : formatPrice(item.creditGiven)}
              </Text>
            </View>
          </Pressable>
        )}
      />
    );
  };

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient colors={CHECKIN_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => navigation.goBack()} style={styles.navBtn} hitSlop={10}>
            <Icon name="chevron-back" size={20} color="#FFFFFF" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>{t('checkIn.title')}</Text>
            {configLine ? <Text style={styles.headerSub} numberOfLines={1}>{configLine}</Text> : null}
          </View>
        </View>
        <View style={styles.tabs}>
          {['scan', 'history'].map((key) => (
            <Pressable key={key} onPress={() => setTab(key)} style={[styles.tabBtn, tab === key && styles.tabOn]}>
              <Icon name={key === 'scan' ? 'scan' : 'time-outline'} size={15} color={tab === key ? CHECKIN_ACCENT : '#FFFFFF'} />
              <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{key === 'scan' ? t('checkIn.tabScan') : t('checkIn.tabHistory')}</Text>
            </Pressable>
          ))}
        </View>
      </LinearGradient>
      {tab === 'scan' ? (
        <View style={{ flex: 1 }}>
          {renderScanner()}
          <View style={[styles.how, { paddingBottom: insets.bottom + 14 }]}>
            {[
              ['qr-code-outline', t('checkIn.howScan')],
              ['location-outline', t('checkIn.howNear', { radius: config?.radiusMeters || 200 })],
              ['gift-outline', t('checkIn.howEarn')],
            ].map(([icon, text]) => (
              <View key={icon} style={styles.howItem}>
                <View style={styles.howIcon}>
                  <Icon name={icon} size={16} color={CHECKIN_ACCENT} />
                </View>
                <Text style={styles.howText} numberOfLines={2}>{text}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        renderHistory()
      )}
    </View>
  );
}

const CORNER = 34;

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 14, paddingBottom: 12, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  headerSub: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.9)', marginTop: 1 },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.15)' },
  tabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 10 },
  tabOn: { backgroundColor: '#FFFFFF' },
  tabText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  tabTextOn: { color: CHECKIN_ACCENT },
  cameraWrap: { flex: 1, backgroundColor: '#000000', overflow: 'hidden' },
  cameraFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10, backgroundColor: '#1C1917' },
  permIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF7ED' },
  permTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF', textAlign: 'center' },
  permBody: { fontSize: 13, lineHeight: 19, color: 'rgba(255,255,255,0.75)', textAlign: 'center' },
  permBtn: { marginTop: 6, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 14, backgroundColor: CHECKIN_ACCENT },
  permBtnText: { fontSize: 14, fontWeight: '900', color: '#FFFFFF' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.28)' },
  frame: { width: FRAME, height: FRAME, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.04)' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#FDBA74' },
  cTL: { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 22 },
  cTR: { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 22 },
  cBL: { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 22 },
  cBR: { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 22 },
  frameHint: { marginTop: 18, fontSize: 14, fontWeight: '800', color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  torch: { position: 'absolute', right: 18, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  toast: { position: 'absolute', top: 18, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.75)' },
  toastText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  busy: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: 'rgba(0,0,0,0.6)' },
  busyText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  errorSheet: { position: 'absolute', left: 16, right: 16, bottom: 16, padding: 18, gap: 8, alignItems: 'center', borderRadius: 22, backgroundColor: colors.surface },
  errorIcon: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.error}18` },
  errorTitle: { fontSize: 17, fontWeight: '900', color: colors.text, textAlign: 'center' },
  errorBody: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' },
  errorBtn: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, backgroundColor: CHECKIN_ACCENT },
  errorBtnText: { fontSize: 14, fontWeight: '900', color: '#FFFFFF' },
  how: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 14, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  howItem: { flex: 1, alignItems: 'center', gap: 6 },
  howIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: `${CHECKIN_ACCENT}18` },
  howText: { fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: colors.textSecondary, textAlign: 'center' },
  successRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  successBadgeWrap: { width: 220, height: 220, alignItems: 'center', justifyContent: 'center' },
  successRing: { position: 'absolute', width: 140, height: 140, borderRadius: 70, backgroundColor: '#FFFFFF' },
  successBadge: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
  successTitle: { marginTop: 6, fontSize: 26, fontWeight: '900', color: '#FFFFFF', textAlign: 'center' },
  successShop: { marginTop: 4, fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.92)', textAlign: 'center' },
  rewardCard: { marginTop: 22, alignSelf: 'stretch', padding: 18, borderRadius: 22, alignItems: 'center', backgroundColor: '#FFFFFF' },
  rewardLabel: { fontSize: 12.5, fontWeight: '800', color: '#9A3412' },
  rewardValue: { marginTop: 2, fontSize: 40, fontWeight: '900', color: CHECKIN_ACCENT },
  rewardDivider: { alignSelf: 'stretch', height: 1, marginVertical: 12, backgroundColor: '#FED7AA' },
  rewardBalance: { fontSize: 14, fontWeight: '800', color: '#1C1917' },
  rewardNext: { marginTop: 4, fontSize: 12, color: '#78716C', textAlign: 'center' },
  successActions: { marginTop: 22, alignSelf: 'stretch', gap: 10 },
  successPrimary: { paddingVertical: 15, borderRadius: 16, alignItems: 'center', backgroundColor: '#1C1917' },
  successPrimaryText: { fontSize: 15, fontWeight: '900', color: '#FFFFFF' },
  successSecondary: { paddingVertical: 13, borderRadius: 16, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.22)' },
  successSecondaryText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  totalsCard: { padding: 18, borderRadius: 22, marginBottom: 6 },
  totalsLabel: { fontSize: 12.5, fontWeight: '800', color: 'rgba(255,255,255,0.88)' },
  totalsValue: { fontSize: 32, fontWeight: '900', color: '#FFFFFF' },
  totalsRow: { flexDirection: 'row', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.3)' },
  totalsCell: { flex: 1, alignItems: 'center' },
  totalsCellValue: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  totalsCellLabel: { fontSize: 11, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 36, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: colors.text },
  emptyBody: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' },
  emptyBtn: { marginTop: 6, paddingHorizontal: 20, paddingVertical: 11, borderRadius: 14, backgroundColor: CHECKIN_ACCENT },
  emptyBtnText: { fontSize: 14, fontWeight: '900', color: '#FFFFFF' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  rowLogo: { width: 42, height: 42, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: `${CHECKIN_ACCENT}14` },
  rowLogoImg: { width: '100%', height: '100%' },
  rowTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  rowSub: { fontSize: 11.5, color: colors.textSecondary, marginTop: 2 },
  rowReward: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: `${colors.success}18` },
  rowRewardText: { fontSize: 12.5, fontWeight: '900', color: colors.success },
});
