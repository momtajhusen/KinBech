import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import QRCode from 'react-native-qrcode-svg';
import Icon from '../components/Icon';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import EmptyState from '../components/EmptyState';
import { CheckInStatTiles } from '../components/CheckInStatsCard';
import { api, ensureFreshToken, getAuthToken } from '../services/api';
import { getApiBaseUrlCandidates } from '../config/apiUrl';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { formatPrice, resolveMediaUrl } from '../utils/listing';
import { CHECKIN_ACCENT, CHECKIN_COLORS, formatDateTime, rewardLabel } from '../utils/checkIn';

const QR_SIZE = 210;
const LOGO = require('../../assets/icons/app-icon.png');

function safeFileName(name) {
  return String(name || 'shop').trim().replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(0, 48) || 'shop';
}

export default function ShopCheckInQrScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const res = await api.getMyShopCheckIn();
    setLoading(false);
    if (res.error || !res.data?.url) {
      setError(res.status === 404 ? t('shopCheckIn.noShop') : res.error || t('shopCheckIn.loadError'));
      return;
    }
    setError('');
    setData(res.data);
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const download = async (pathSuffix, filename, mimeType) => {
    if (busy) return;
    setBusy(mimeType);
    try {
      await ensureFreshToken();
      const token = getAuthToken();
      const fileUri = `${FileSystem.cacheDirectory}${filename}`;
      let uri = null;
      for (const baseUrl of getApiBaseUrlCandidates()) {
        try {
          const result = await FileSystem.downloadAsync(`${baseUrl.replace(/\/+$/, '')}${pathSuffix}`, fileUri, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
          if (result.status === 200) {
            uri = result.uri;
            break;
          }
        } catch {
          /* try the next server address */
        }
      }
      if (!uri && mimeType === 'image/png' && data?.qrDataUrl?.includes(',')) {
        uri = fileUri;
        await FileSystem.writeAsStringAsync(uri, data.qrDataUrl.split(',')[1], { encoding: FileSystem.EncodingType.Base64 });
      }
      if (!uri) throw new Error(t('shopCheckIn.downloadError'));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType, dialogTitle: t('shopCheckIn.saveDialog'), UTI: mimeType === 'application/pdf' ? 'com.adobe.pdf' : 'public.png' });
      }
    } catch (err) {
      Alert.alert(t('shopCheckIn.downloadFailed'), err?.message || t('shopCheckIn.downloadError'));
    } finally {
      setBusy('');
    }
  };

  const header = (
    <LinearGradient colors={CHECKIN_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <Pressable onPress={() => navigation.goBack()} style={styles.navBtn} hitSlop={10}>
        <Icon name="chevron-back" size={20} color="#FFFFFF" />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle}>{t('shopCheckIn.title')}</Text>
        <Text style={styles.headerSub}>{t('shopCheckIn.subtitle')}</Text>
      </View>
    </LinearGradient>
  );

  if (loading && !data) return <ScreenSkeleton headerHeight={0} />;
  if (error || !data) {
    return (
      <View style={styles.root}>
        <ThemeStatusBar variant="light" />
        {header}
        <EmptyState compact icon="qr-code-outline" title={t('shopCheckIn.unavailable')} body={error} buttonLabel={t('shopCheckIn.back')} onButtonPress={() => navigation.goBack()} />
      </View>
    );
  }

  const { shop, config, stats } = data;
  const reward = rewardLabel({ type: config.rewardType, amount: config.rewardType === 'boost' ? config.boostCredits : config.creditAmount }, t, formatPrice);
  const name = safeFileName(shop.name);

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="light" />
      {header}
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]} showsVerticalScrollIndicator={false}>
        {!config.enabled ? (
          <View style={[styles.notice, styles.noticeWarn]}>
            <Icon name="pause-circle" size={18} color={colors.warning} />
            <Text style={styles.noticeText}>{t('shopCheckIn.paused')}</Text>
          </View>
        ) : null}
        {!shop.hasLocation ? (
          <Pressable onPress={() => navigation.navigate(ROUTES.EDIT_SHOP)} style={[styles.notice, styles.noticeError]}>
            <Icon name="location" size={18} color={colors.error} />
            <Text style={styles.noticeText}>{t('shopCheckIn.noLocation')}</Text>
            <Icon name="chevron-forward" size={16} color={colors.error} />
          </Pressable>
        ) : null}

        <View style={styles.poster}>
          <LinearGradient colors={CHECKIN_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.posterHero}>
            <View style={[styles.bubble, { width: 170, height: 170, top: -60, right: -50 }]} />
            <View style={[styles.bubble, { width: 100, height: 100, bottom: -40, left: -30 }]} />
            <Text style={styles.posterKicker}>{t('shopCheckIn.posterKicker')}</Text>
            <Text style={styles.posterReward}>{reward}</Text>
            <Text style={styles.posterLine}>{config.rewardType === 'boost' ? t('shopCheckIn.posterBoostLine') : t('shopCheckIn.posterWalletLine')}</Text>
          </LinearGradient>
          <View style={styles.qrCard}>
            {shop.logo ? (
              <Image source={{ uri: resolveMediaUrl(shop.logo) }} style={styles.shopLogo} />
            ) : null}
            <Text style={styles.shopName} numberOfLines={2}>{shop.name}</Text>
            {shop.location ? <Text style={styles.shopMeta} numberOfLines={1}>{shop.location}</Text> : null}
            <View style={styles.qrFrame}>
              {data.qrDataUrl ? (
                <Image source={{ uri: data.qrDataUrl }} style={{ width: QR_SIZE, height: QR_SIZE }} />
              ) : (
                <QRCode value={data.url} size={QR_SIZE} ecl="H" />
              )}
              <View style={styles.qrLogo}>
                <Image source={LOGO} style={{ width: '100%', height: '100%', borderRadius: 9 }} />
              </View>
            </View>
            <Text style={styles.scanText}>{t('shopCheckIn.scanText')}</Text>
          </View>
          <View style={styles.steps}>
            {[
              ['phone-portrait-outline', t('shopCheckIn.step1')],
              ['location-outline', t('shopCheckIn.step2')],
              ['gift-outline', t('shopCheckIn.step3')],
            ].map(([icon, text], i) => (
              <View key={icon} style={styles.step}>
                <View style={styles.stepIcon}>
                  <Icon name={icon} size={15} color="#FFFFFF" />
                  <Text style={styles.stepNum}>{i + 1}</Text>
                </View>
                <Text style={styles.stepText}>{text}</Text>
              </View>
            ))}
          </View>
        </View>

        <Pressable disabled={Boolean(busy)} onPress={() => download('/check-ins/my-shop/poster.pdf', `${name}-kinbech-checkin-poster.pdf`, 'application/pdf')} style={({ pressed }) => [pressed && { opacity: 0.9 }]}>
          <LinearGradient colors={CHECKIN_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
            {busy === 'application/pdf' ? <ActivityIndicator color="#FFFFFF" /> : <Icon name="print-outline" size={18} color="#FFFFFF" />}
            <View>
              <Text style={styles.primaryText}>{t('shopCheckIn.downloadPdf')}</Text>
              <Text style={styles.primarySub}>{t('shopCheckIn.downloadPdfSub')}</Text>
            </View>
          </LinearGradient>
        </Pressable>
        <Pressable disabled={Boolean(busy)} onPress={() => download('/check-ins/my-shop/qr.png', `${name}-kinbech-checkin-qr.png`, 'image/png')} style={styles.secondaryBtn}>
          {busy === 'image/png' ? <ActivityIndicator color={CHECKIN_ACCENT} /> : <Icon name="image-outline" size={16} color={CHECKIN_ACCENT} />}
          <Text style={styles.secondaryText}>{t('shopCheckIn.downloadPng')}</Text>
        </Pressable>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('shopCheckIn.visitsTitle')}</Text>
          <CheckInStatTiles stats={stats} />
          <Text style={styles.cardSub}>{t('shopCheckIn.repeatLine', { total: stats.total, unique: stats.uniqueAllTime, repeat: stats.repeatVisitors })}</Text>
        </View>

        {stats.recent?.length ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('shopCheckIn.recentTitle')}</Text>
            {stats.recent.map((row) => (
              <View key={row.id} style={styles.recentRow}>
                <View style={styles.avatar}>
                  {row.avatarUrl ? (
                    <Image source={{ uri: resolveMediaUrl(row.avatarUrl) }} style={{ width: '100%', height: '100%' }} />
                  ) : (
                    <Text style={styles.avatarText}>{(row.name || '?').charAt(0).toUpperCase()}</Text>
                  )}
                </View>
                <Text style={styles.recentName} numberOfLines={1}>{row.name || t('shopCheckIn.buyer')}</Text>
                <Text style={styles.recentTime}>{formatDateTime(row.scannedAt)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.tips}>
          {[
            ['shield-checkmark-outline', t('shopCheckIn.tipRadius', { radius: config.radiusMeters })],
            ['calendar-outline', t('shopCheckIn.tipLimit', { count: config.maxPerWeek })],
            ['cash-outline', t('shopCheckIn.tipFree')],
          ].map(([icon, text]) => (
            <View key={icon} style={styles.tipRow}>
              <Icon name={icon} size={14} color={CHECKIN_ACCENT} />
              <Text style={styles.tipText}>{text}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingBottom: 12 },
  navBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  headerTitle: { fontSize: 17, fontWeight: '900', color: '#FFFFFF' },
  headerSub: { fontSize: 11.5, color: 'rgba(255,255,255,0.88)' },
  content: { padding: 16, gap: 12 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, borderWidth: 1 },
  noticeWarn: { backgroundColor: `${colors.warning}12`, borderColor: `${colors.warning}40` },
  noticeError: { backgroundColor: `${colors.error}10`, borderColor: `${colors.error}40` },
  noticeText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontWeight: '700', color: colors.text },
  poster: { borderRadius: 22, overflow: 'hidden', backgroundColor: '#FFFBF5', borderWidth: 1, borderColor: colors.border, elevation: 5, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  posterHero: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 58, alignItems: 'center', overflow: 'hidden' },
  bubble: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)' },
  posterKicker: { fontSize: 15, fontWeight: '900', letterSpacing: 3, color: '#FFFFFF' },
  posterReward: { marginTop: 6, fontSize: 40, fontWeight: '900', color: '#FFFFFF' },
  posterLine: { marginTop: 2, fontSize: 12.5, fontWeight: '700', color: '#FFF7ED', textAlign: 'center' },
  qrCard: { marginHorizontal: 14, marginTop: -40, padding: 14, borderRadius: 18, alignItems: 'center', backgroundColor: '#FFFFFF', elevation: 3, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  shopLogo: { width: 50, height: 50, borderRadius: 14, marginBottom: 6, borderWidth: 2, borderColor: '#FFEDD5' },
  shopName: { fontSize: 22, fontWeight: '900', color: '#1C1917', textAlign: 'center' },
  shopMeta: { marginTop: 2, fontSize: 11.5, color: '#78716C' },
  qrFrame: { marginTop: 12, marginBottom: 10, padding: 10, borderRadius: 16, borderWidth: 3, borderColor: '#FDBA74', alignItems: 'center', justifyContent: 'center' },
  qrLogo: { position: 'absolute', width: 46, height: 46, padding: 4, borderRadius: 12, backgroundColor: '#FFFFFF' },
  scanText: { fontSize: 13, fontWeight: '800', color: '#1C1917', textAlign: 'center' },
  steps: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 14 },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  stepIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: CHECKIN_ACCENT },
  stepNum: { position: 'absolute', top: -5, right: -7, minWidth: 16, height: 16, borderRadius: 8, fontSize: 9, fontWeight: '900', textAlign: 'center', lineHeight: 14, color: CHECKIN_ACCENT, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: CHECKIN_ACCENT, overflow: 'hidden' },
  stepText: { fontSize: 11, fontWeight: '700', color: '#1C1917', textAlign: 'center', paddingHorizontal: 2 },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 54, borderRadius: 16 },
  primaryText: { fontSize: 14.5, fontWeight: '900', color: '#FFFFFF' },
  primarySub: { fontSize: 11, color: 'rgba(255,255,255,0.88)' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 14, borderWidth: 1.5, borderColor: CHECKIN_ACCENT, backgroundColor: colors.surface },
  secondaryText: { fontSize: 13.5, fontWeight: '800', color: CHECKIN_ACCENT },
  card: { padding: 14, gap: 10, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  cardTitle: { fontSize: 14.5, fontWeight: '900', color: colors.text },
  cardSub: { fontSize: 11.5, color: colors.textSecondary, textAlign: 'center' },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 32, height: 32, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: `${CHECKIN_ACCENT}1F` },
  avatarText: { fontSize: 13, fontWeight: '900', color: CHECKIN_ACCENT },
  recentName: { flex: 1, fontSize: 13.5, fontWeight: '700', color: colors.text },
  recentTime: { fontSize: 11.5, color: colors.textMuted },
  tips: { padding: 12, gap: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tipText: { flex: 1, fontSize: 12, lineHeight: 17, color: colors.textSecondary },
});
