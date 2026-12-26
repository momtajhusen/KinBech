import { useCallback, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import Icon from '../components/Icon';
import EmptyState from '../components/EmptyState';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import { api } from '../services/api';
import { withCached } from '../services/swrCache';
import { formatPrice, resolveMediaUrl } from '../utils/listing';
import { openItemDetail, ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';

export default function SellerDashboardScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    let shown = false;
    setLoading(true);
    setError('');
    const { data: res, error: err } = await withCached(({ data: cached }) => {
      shown = true;
      setData(cached);
      setLoading(false);
    }, () => api.getMyShopAnalytics('daily'));
    setLoading(false);
    if (err && shown) return;
    if (err) {
      setError(err.message || t('sellerDash.loadError'));
      setData(null);
      return;
    }
    setData(res);
  }, [t]);

  const { refreshing, onRefresh } = usePullRefresh(load);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const today = data?.today || {};
  const hot = today.hotItem;
  const cover = hot?.photos?.[0];

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient colors={[colors.primaryDark || colors.primary, colors.primary]} style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.backBtn}>
          <Icon name="chevron-back" size={22} color={colors.onPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('sellerDash.title')}</Text>
        <View style={styles.backBtn} />
      </LinearGradient>

      {loading && !data ? (
        <ScreenSkeleton />
      ) : error && !data ? (
        <EmptyState icon="storefront-outline" title={t('sellerDash.noShop')} body={error} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={refreshControl(colors, refreshing, onRefresh)}
        >
          <Text style={styles.shopName}>{data?.shop?.name || t('sellerDash.yourShop')}</Text>
          <Text style={styles.sub}>{t('sellerDash.today')}</Text>
          <View style={styles.stats}>
            <Stat icon="eye-outline" label={t('sellerDash.views')} value={today.listingViews || 0} colors={colors} styles={styles} />
            <Stat icon="call-outline" label={t('sellerDash.calls')} value={today.calls || 0} colors={colors} styles={styles} />
            <Stat icon="chatbubble-ellipses-outline" label={t('sellerDash.chats')} value={today.inquiries || 0} colors={colors} styles={styles} />
          </View>

          <Text style={styles.section}>{t('sellerDash.hot')}</Text>
          {hot ? (
            <Pressable style={styles.hotCard} onPress={() => openItemDetail(navigation, { listingId: hot.id })}>
              {cover ? (
                <Image source={{ uri: resolveMediaUrl(cover) }} style={styles.hotPhoto} />
              ) : (
                <View style={[styles.hotPhoto, styles.hotEmpty]}>
                  <Icon name="flame-outline" size={22} color={colors.primary} />
                </View>
              )}
              <View style={styles.hotCopy}>
                <Text style={styles.hotTitle} numberOfLines={2}>{hot.title}</Text>
                <Text style={styles.hotMeta}>
                  {formatPrice(hot.price)} · {t('sellerDash.hotMeta', { views: hot.views || 0, calls: hot.calls || 0, chats: hot.inquiries || 0 })}
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          ) : (
            <Text style={styles.sub}>{t('sellerDash.noHot')}</Text>
          )}

          <Pressable style={styles.moreBtn} onPress={() => navigation.navigate(ROUTES.SHOP_DASHBOARD)}>
            <Icon name="analytics-outline" size={18} color={colors.primary} />
            <Text style={styles.moreText}>{t('sellerDash.fullStats')}</Text>
          </Pressable>
          <Pressable style={styles.moreBtn} onPress={() => navigation.navigate(ROUTES.SALES_REPORT)}>
            <Icon name="document-text-outline" size={18} color={colors.primary} />
            <Text style={styles.moreText}>{t('sellerDash.salesReport')}</Text>
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

function Stat({ icon, label, value, colors, styles }) {
  return (
    <View style={styles.stat}>
      <Icon name={icon} size={18} color={colors.primary} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: colors.onGradient || colors.onPrimary },
  body: { padding: 16, gap: 10, paddingBottom: 32 },
  shopName: { fontSize: 20, fontWeight: '800', color: colors.text },
  sub: { fontSize: 13, color: colors.textSecondary },
  stats: { flexDirection: 'row', gap: 8, marginTop: 6 },
  stat: { flex: 1, backgroundColor: colors.surface, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: colors.border, gap: 4 },
  statValue: { fontSize: 22, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 12, color: colors.textSecondary },
  section: { marginTop: 10, fontSize: 15, fontWeight: '800', color: colors.text },
  hotCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hotPhoto: { width: 56, height: 56, borderRadius: 10, backgroundColor: colors.border },
  hotEmpty: { alignItems: 'center', justifyContent: 'center' },
  hotCopy: { flex: 1 },
  hotTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  hotMeta: { marginTop: 3, fontSize: 12, color: colors.textSecondary },
  moreBtn: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  moreText: { color: colors.primary, fontWeight: '800' },
});
