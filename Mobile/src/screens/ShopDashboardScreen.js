import { useCallback, useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import Icon from '../components/Icon';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import i18n from 'i18next';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import { api } from '../services/api';
import { withCached } from '../services/swrCache';
import { formatPrice, resolveMediaUrl, thumbUrl } from '../utils/listing';
import { convertFromNpr, currencySymbol } from '../utils/currency';
import { openItemDetail, ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';
import EmptyState from '../components/EmptyState';
import GroupBuyStatsCard from '../components/GroupBuyStatsCard';
import FlashDealStatsCard from '../components/FlashDealStatsCard';
import CheckInStatsCard from '../components/CheckInStatsCard';

const PERIODS = [
  { key: 'daily', label: 'shopDashboard.periodToday', compare: 'shopDashboard.compareYesterday' },
  { key: 'weekly', label: 'shopDashboard.period7', compare: 'shopDashboard.comparePrev7' },
  { key: 'monthly', label: 'shopDashboard.period30', compare: 'shopDashboard.comparePrev30' },
];

const CHART_MODES = [
  { key: 'sales', label: 'shopDashboard.modeSales', icon: 'cash-outline' },
  { key: 'views', label: 'shopDashboard.modeViews', icon: 'eye-outline' },
  { key: 'chats', label: 'shopDashboard.modeChats', icon: 'chatbubbles-outline' },
];

const PRODUCT_TABS = [
  { key: 'best', label: 'shopDashboard.tabTop5' },
  { key: 'worst', label: 'shopDashboard.tabNeedsWork' },
  { key: 'conversion', label: 'shopDashboard.tabViewsVsSales' },
];

const INSIGHT_TABS = [
  { key: 'areas', label: 'shopDashboard.tabAreas' },
  { key: 'hours', label: 'shopDashboard.tabActiveHours' },
  { key: 'categories', label: 'shopDashboard.tabCategories' },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function compactNumber(value) {
  const n = Number(value) || 0;
  if (n >= 10000000) return `${(n / 10000000).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (n >= 100000) return `${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

function compactPrice(value) {
  return `${currencySymbol()}${compactNumber(convertFromNpr(value))}`;
}

function pct(part, whole) {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function dayLabel(dateKey, short) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateKey;
  return short
    ? i18n.t(`shopDashboard.weekdays.${WEEKDAYS[d.getUTCDay()]}`)
    : i18n.t('shopDashboard.dayMonth', { day: d.getUTCDate(), month: i18n.t(`shopDashboard.months.${MONTHS[d.getUTCMonth()]}`) });
}

function chartValue(row, mode) {
  if (mode === 'sales') return Number(row.salesRevenue) || 0;
  if (mode === 'views') return (Number(row.listingViews) || 0) + (Number(row.profileViews) || 0);
  return Number(row.inquiries) || 0;
}

function TrendChip({ trend, styles, colors, light }) {
  const { t } = useTranslation();
  if (!trend) return null;
  const { changePct, current } = trend;
  if (changePct == null) {
    if (!current) return null;
    return (
      <View style={[styles.trendChip, light ? styles.trendChipLight : { backgroundColor: `${colors.info}1A` }]}>
        <Text style={[styles.trendText, { color: light ? colors.white : colors.info }]}>{t('shopDashboard.new')}</Text>
      </View>
    );
  }
  const up = changePct >= 0;
  const tint = up ? colors.success : colors.danger;
  return (
    <View style={[styles.trendChip, light ? styles.trendChipLight : { backgroundColor: `${tint}1A` }]}>
      <Icon name={up ? 'arrow-up' : 'arrow-down'} size={10} color={light ? colors.white : tint} />
      <Text style={[styles.trendText, { color: light ? colors.white : tint }]}>
        {Math.abs(changePct)}%
      </Text>
    </View>
  );
}

function Tabs({ tabs, value, onChange, styles }) {
  const { t } = useTranslation();
  return (
    <View style={styles.tabs}>
      {tabs.map((tab) => {
        const active = tab.key === value;
        return (
          <Pressable
            key={tab.key}
            style={[styles.tab, active && styles.tabActive]}
            onPress={() => onChange(tab.key)}
          >
            <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={1}>
              {t(tab.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Kpi({ icon, tint, value, label, trend, sub, styles, colors }) {
  return (
    <View style={styles.kpi}>
      <View style={styles.kpiTop}>
        <View style={[styles.kpiIcon, { backgroundColor: `${tint}1F` }]}>
          <Icon name={icon} size={14} color={tint} />
        </View>
        <TrendChip trend={trend} styles={styles} colors={colors} />
      </View>
      <Text style={styles.kpiValue} numberOfLines={1}>{value}</Text>
      <Text style={styles.kpiLabel} numberOfLines={1}>{label}</Text>
      {sub ? <Text style={styles.kpiSub} numberOfLines={1}>{sub}</Text> : null}
    </View>
  );
}

function ActivityChart({ chart, mode, colors, styles }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);
  const rows = useMemo(() => (chart || []).slice(-30), [chart]);
  const values = rows.map((row) => chartValue(row, mode));
  const max = Math.max(...values, 1);
  const total = values.reduce((sum, v) => sum + v, 0);
  const bestIndex = values.indexOf(Math.max(...values));
  const tint = mode === 'sales' ? colors.success : mode === 'views' ? colors.info : colors.warning;
  const format = (v) => (mode === 'sales' ? formatPrice(v) : String(v));
  const short = rows.length <= 7;
  const focus = selected != null && rows[selected] ? selected : null;

  if (!rows.length) {
    return <Text style={styles.emptyText}>{t('shopDashboard.noDataPeriod')}</Text>;
  }

  return (
    <View style={styles.chartWrap}>
      <View style={styles.chartSummary}>
        <View>
          <Text style={styles.chartTotal}>
            {focus != null ? format(values[focus]) : format(total)}
          </Text>
          <Text style={styles.chartCaption}>
            {focus != null
              ? dayLabel(rows[focus].date, false)
              : t('shopDashboard.totalLastDays', { count: rows.length })}
          </Text>
        </View>
        {total > 0 && focus == null ? (
          <View style={styles.bestDay}>
            <Icon name="trophy-outline" size={12} color={tint} />
            <Text style={styles.bestDayText}>
              {t('shopDashboard.bestDay', { day: dayLabel(rows[bestIndex].date, short) })} · {mode === 'sales' ? compactPrice(values[bestIndex]) : values[bestIndex]}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.chartBars}>
        {rows.map((row, index) => {
          const value = values[index];
          const height = value > 0 ? Math.max(8, Math.round((value / max) * 100)) : 3;
          const active = focus === index;
          return (
            <Pressable
              key={row.date}
              style={styles.chartCol}
              onPress={() => setSelected(active ? null : index)}
              hitSlop={{ top: 8, bottom: 8 }}
            >
              <View
                style={[
                  styles.chartBar,
                  {
                    height: `${height}%`,
                    backgroundColor: tint,
                    opacity: focus == null || active ? (value > 0 ? 0.9 : 0.25) : 0.3,
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      <View style={styles.chartAxis}>
        {short
          ? rows.map((row) => (
              <Text key={`l-${row.date}`} style={[styles.axisText, styles.axisCell]}>
                {dayLabel(row.date, true)}
              </Text>
            ))
          : [rows[0], rows[Math.floor(rows.length / 2)], rows[rows.length - 1]].map((row, i) => (
              <Text key={`l-${i}`} style={styles.axisText}>{dayLabel(row.date, false)}</Text>
            ))}
      </View>
    </View>
  );
}

function ProductRow({ item, rank, colors, styles, onPress, showHint }) {
  const { t } = useTranslation();
  const sold = item.sold || item.status === 'sold';
  return (
    <Pressable style={({ pressed }) => [styles.productRow, pressed && styles.pressed]} onPress={onPress}>
      {rank != null ? <Text style={styles.rank}>{rank}</Text> : null}
      <View style={styles.productThumb}>
        {item.photos?.[0] ? (
          <Image source={{ uri: thumbUrl(item.photos[0], 200) }} resizeMethod="resize" style={styles.fill} />
        ) : (
          <Icon name="cube-outline" size={18} color={colors.textMuted} />
        )}
      </View>
      <View style={styles.productInfo}>
        <View style={styles.productTitleRow}>
          <Text style={styles.productTitle} numberOfLines={1}>{item.title}</Text>
          {sold ? (
            <View style={styles.soldTag}>
              <Text style={styles.soldTagText}>{t('shopDashboard.soldTag')}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.productMetaRow}>
          <Text style={styles.productPrice}>{formatPrice(item.price)}</Text>
          <View style={styles.metaChip}>
            <Icon name="eye-outline" size={11} color={colors.textMuted} />
            <Text style={styles.metaChipText}>{item.views ?? 0}</Text>
          </View>
          <View style={styles.metaChip}>
            <Icon name="chatbubble-outline" size={11} color={colors.textMuted} />
            <Text style={styles.metaChipText}>{item.inquiries ?? 0}</Text>
          </View>
          <View style={styles.metaChip}>
            <Icon name="trending-up-outline" size={11} color={colors.textMuted} />
            <Text style={styles.metaChipText}>{item.conversion ?? 0}%</Text>
          </View>
        </View>
        {showHint && item.hint ? (
          <View style={styles.hintRow}>
            <Icon name="bulb-outline" size={12} color={colors.warning} />
            <Text style={styles.hintText} numberOfLines={2}>{item.hint}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function BarRow({ label, value, sub, ratio, tint, styles }) {
  return (
    <View style={styles.barRow}>
      <View style={styles.barHead}>
        <Text style={styles.barLabel} numberOfLines={1}>{label}</Text>
        <Text style={styles.barValue}>{value}</Text>
      </View>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${Math.max(6, Math.round(ratio * 100))}%`, backgroundColor: tint }]} />
      </View>
      {sub ? <Text style={styles.barSub}>{sub}</Text> : null}
    </View>
  );
}

function HourHeat({ hours, colors, styles }) {
  const { t } = useTranslation();
  const max = Math.max(...(hours || []).map((h) => h.count || 0), 1);
  return (
    <View style={styles.hourWrap}>
      <View style={styles.hourRow}>
        {(hours || []).map((h) => (
          <View
            key={h.hour}
            style={[styles.hourCell, { backgroundColor: colors.primary, opacity: 0.1 + ((h.count || 0) / max) * 0.9 }]}
          />
        ))}
      </View>
      <View style={styles.hourLabels}>
        {['hour12am', 'hour6am', 'hour12pm', 'hour6pm', 'hour11pm'].map((label) => (
          <Text key={label} style={styles.axisText}>{t(`shopDashboard.${label}`)}</Text>
        ))}
      </View>
    </View>
  );
}

export default function ShopDashboardScreen({ navigation }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [period, setPeriod] = useState('monthly');
  const [chartMode, setChartMode] = useState('sales');
  const [productTab, setProductTab] = useState('best');
  const [insightTab, setInsightTab] = useState('areas');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    let shown = false;
    setLoading(true);
    setError('');
    const { data: res, error: err } = await withCached(({ data: cached }) => {
      shown = true;
      setData(cached);
      setLoading(false);
    }, () => api.getMyShopAnalytics(period));
    setLoading(false);
    if (err && shown) return;
    if (err) {
      setError(err.message || i18n.t('shopDashboard.loadError'));
      setData(null);
      return;
    }
    setData(res);
  }, [period]);

  const { refreshing, onRefresh } = usePullRefresh(loadAnalytics);

  useFocusEffect(
    useCallback(() => {
      loadAnalytics();
    }, [loadAnalytics]),
  );

  const summary = data?.summary || {};
  const sales = data?.salesSummary || {};
  const shop = data?.shop;
  const trends = data?.trends || {};
  const inventory = data?.inventory;
  const funnel = data?.funnel || [];
  const insights = data?.customerInsights || {};
  const periodInfo = PERIODS.find((p) => p.key === period) || PERIODS[2];
  const revenue = sales.revenue ?? summary.salesRevenue ?? 0;
  const units = sales.units ?? summary.salesCount ?? 0;
  const avgOrder = sales.avgOrderValue ?? summary.avgOrderValue ?? 0;
  const itemViews = trends.listingViews?.current ?? 0;
  const dash = loading && !data;

  const sparkline = useMemo(() => {
    const rows = (data?.salesChart || data?.chart || []).slice(-14);
    const max = Math.max(...rows.map((r) => Number(r.salesRevenue) || 0), 1);
    return rows.map((r) => ({ date: r.date, h: Math.max(6, Math.round(((Number(r.salesRevenue) || 0) / max) * 100)) }));
  }, [data]);

  const productRows = productTab === 'best'
    ? data?.bestItems || data?.topProducts || []
    : productTab === 'worst'
      ? data?.worstItems || []
      : (data?.conversionReport || []).slice(0, 8);

  const healthItems = inventory ? [
    { key: 'active', icon: 'cube-outline', label: t('shopDashboard.healthActive'), value: inventory.active, tint: colors.primary },
    { key: 'sold', icon: 'bag-check-outline', label: t('shopDashboard.healthSold'), value: inventory.sold, tint: colors.success },
    { key: 'noViews', icon: 'eye-off-outline', label: t('shopDashboard.healthNoViews'), value: inventory.noViews, tint: colors.warning, warn: true },
    { key: 'noInquiries', icon: 'chatbubble-ellipses-outline', label: t('shopDashboard.healthNoChats'), value: inventory.noInquiries, tint: colors.warning, warn: true },
    { key: 'stale', icon: 'time-outline', label: t('shopDashboard.healthStale'), value: inventory.stale, tint: colors.danger, warn: true },
    { key: 'noPhotos', icon: 'image-outline', label: t('shopDashboard.healthNoPhoto'), value: inventory.noPhotos, tint: colors.danger, warn: true },
  ] : [];

  const healthTip = !inventory
    ? ''
    : inventory.noPhotos > 0
      ? t('shopDashboard.tipNoPhotos', { count: inventory.noPhotos })
      : inventory.stale > 0
        ? t('shopDashboard.tipStale', { count: inventory.stale })
        : inventory.noViews > 0
          ? t('shopDashboard.tipNoViews', { count: inventory.noViews })
          : inventory.active === 0
            ? t('shopDashboard.tipNoProducts')
            : t('shopDashboard.tipHealthy');

  if (!loading && error && !data) {
    return (
      <View style={styles.container}>
        <ThemeStatusBar variant="header" />
        <View style={[styles.plainHeader, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.navBtn} accessibilityLabel={t('shopDashboard.back')}>
            <Icon name="chevron-back" size={24} color={colors.onPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>{t('shopDashboard.title')}</Text>
          <View style={styles.navBtn} />
        </View>
        <EmptyState
          icon="storefront-outline"
          title={t('shopDashboard.noShopTitle')}
          body={error}
          buttonLabel={t('shopDashboard.createShop')}
          onButtonPress={() => navigation.navigate(ROUTES.CREATE_SHOP)}
        />
      </View>
    );
  }

  const quickActions = [
    { key: 'add', icon: 'add-circle-outline', label: t('shopDashboard.actionAddItem'), onPress: () => navigation.navigate(ROUTES.SHOP_POST_LISTING) },
    { key: 'list', icon: 'albums-outline', label: t('shopDashboard.actionListings'), onPress: () => navigation.navigate(ROUTES.MY_LISTINGS) },
    { key: 'qr', icon: 'qr-code-outline', label: t('shopDashboard.actionStoreQr'), onPress: () => navigation.navigate(ROUTES.SHOP_STOREFRONT_QR) },
    { key: 'view', icon: 'storefront-outline', label: t('shopDashboard.actionViewStore'), onPress: () => navigation.navigate(ROUTES.SHOP_PROFILE, { shopId: shop?.id }) },
    { key: 'demand', icon: 'flash-outline', label: t('shopDashboard.actionLiveDemand'), onPress: () => navigation.navigate(ROUTES.LIVE_DEMAND) },
  ];

  return (
    <View style={styles.container}>
      <ThemeStatusBar variant="header" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}
        refreshControl={refreshControl(colors, refreshing, onRefresh)}
      >
        <LinearGradient
          colors={[colors.primary, colors.gradientEnd || colors.primaryBright || colors.primary]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { paddingTop: insets.top + 6 }]}
        >
          <View style={styles.headerRow}>
            <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.navBtn} accessibilityLabel={t('shopDashboard.back')}>
              <Icon name="chevron-back" size={22} color={colors.onPrimary} />
            </Pressable>
            <Text style={styles.headerTitle}>{t('shopDashboard.heroTitle')}</Text>
            <Pressable onPress={() => navigation.navigate(ROUTES.EDIT_SHOP)} hitSlop={12} style={styles.navBtn} accessibilityLabel={t('shopDashboard.editShop')}>
              <Icon name="create-outline" size={20} color={colors.onPrimary} />
            </Pressable>
          </View>

          <View style={styles.shopRow}>
            <View style={styles.shopLogo}>
              {shop?.logo ? (
                <Image source={{ uri: resolveMediaUrl(shop.logo) }} style={styles.fill} />
              ) : (
                <Icon name="storefront" size={22} color={colors.onPrimary} />
              )}
            </View>
            <View style={styles.shopMeta}>
              <Text style={styles.shopName} numberOfLines={1}>{shop?.name || t('shopDashboard.yourShop')}</Text>
              <View style={styles.shopSubRow}>
                <Text style={styles.shopSub} numberOfLines={1}>{shop?.category || t('shopDashboard.shop')}</Text>
                <Text style={styles.shopDot}>·</Text>
                <Icon name="star" size={11} color="#FBBF24" />
                <Text style={styles.shopSub}>
                  {Number(shop?.ratingAverage) > 0 ? Number(shop.ratingAverage).toFixed(1) : t('shopDashboard.new')}
                  {shop?.reviewCount ? ` (${shop.reviewCount})` : ''}
                </Text>
              </View>
            </View>
            <Pressable
              style={[styles.verifyPill, shop?.isVerified && styles.verifyPillOn]}
              onPress={() => navigation.navigate(ROUTES.SHOP_VERIFICATION)}
            >
              <Icon
                name={shop?.isVerified ? 'shield-checkmark' : 'shield-outline'}
                size={12}
                color={shop?.isVerified ? colors.primary : colors.onPrimary}
              />
              <Text style={[styles.verifyText, shop?.isVerified && styles.verifyTextOn]}>
                {shop?.isVerified ? t('shopDashboard.verified') : t('shopDashboard.getVerified')}
              </Text>
            </Pressable>
          </View>

          <View style={styles.periodTrack}>
            {PERIODS.map((p) => {
              const active = period === p.key;
              return (
                <Pressable
                  key={p.key}
                  onPress={() => setPeriod(p.key)}
                  style={[styles.periodTab, active && styles.periodTabActive]}
                >
                  <Text style={[styles.periodText, active && styles.periodTextActive]}>{t(p.label)}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.revenueCard}>
            <View style={styles.revenueLeft}>
              <Text style={styles.revenueLabel}>{t('shopDashboard.revenue', { period: t(periodInfo.label) })}</Text>
              <View style={styles.revenueValueRow}>
                <Text style={styles.revenueValue} numberOfLines={1}>{dash ? '…' : formatPrice(revenue)}</Text>
                <TrendChip trend={trends.revenue} styles={styles} colors={colors} light />
              </View>
              <Text style={styles.revenueSub} numberOfLines={1}>
                {t('shopDashboard.revenueSub', { units, avg: formatPrice(avgOrder), compare: t(periodInfo.compare) })}
              </Text>
            </View>
            <View style={styles.spark}>
              {sparkline.map((bar) => (
                <View key={bar.date} style={[styles.sparkBar, { height: `${bar.h}%` }]} />
              ))}
            </View>
          </View>
        </LinearGradient>

        <View style={styles.body}>
          <View style={styles.kpiGrid}>
            <Kpi
              icon="bag-check-outline"
              tint={colors.success}
              value={dash ? '…' : String(units)}
              label={t('shopDashboard.kpiUnitsSold')}
              trend={trends.units}
              styles={styles}
              colors={colors}
            />
            <Kpi
              icon="eye-outline"
              tint={colors.info}
              value={dash ? '…' : compactNumber(itemViews)}
              label={t('shopDashboard.kpiItemViews')}
              trend={trends.listingViews}
              sub={summary.totalListingViews ? t('shopDashboard.allTime', { value: compactNumber(summary.totalListingViews) }) : null}
              styles={styles}
              colors={colors}
            />
            <Kpi
              icon="storefront-outline"
              tint={colors.primary}
              value={dash ? '…' : compactNumber(summary.profileViews ?? 0)}
              label={t('shopDashboard.kpiStoreVisits')}
              trend={trends.profileViews}
              sub={t('showroom.dashboardVisits', { count: summary.showroomVisits ?? 0 })}
              styles={styles}
              colors={colors}
            />
            <Kpi
              icon="chatbubbles-outline"
              tint={colors.warning}
              value={dash ? '…' : compactNumber(summary.totalInquiries ?? 0)}
              label={t('shopDashboard.kpiChats')}
              trend={trends.inquiries}
              sub={summary.totalInquiriesAllTime ? t('shopDashboard.allTime', { value: summary.totalInquiriesAllTime }) : null}
              styles={styles}
              colors={colors}
            />
            <Kpi
              icon="trending-up-outline"
              tint={colors.favorite}
              value={dash ? '…' : `${summary.salesConversionRate ?? 0}%`}
              label={t('shopDashboard.kpiViewToSale')}
              sub={t('shopDashboard.viewToChat', { pct: summary.conversionRate ?? 0 })}
              styles={styles}
              colors={colors}
            />
            <Kpi
              icon="wallet-outline"
              tint={colors.info}
              value={dash ? '…' : compactPrice(inventory?.stockValue ?? 0)}
              label={t('shopDashboard.kpiStockValue')}
              sub={t('shopDashboard.activeItems', { count: inventory?.active ?? summary.activeListings ?? 0 })}
              styles={styles}
              colors={colors}
            />
          </View>

          <GroupBuyStatsCard style={{ marginHorizontal: 0, marginTop: 0 }} />
          <FlashDealStatsCard style={{ marginHorizontal: 0, marginTop: 0 }} />
          <CheckInStatsCard navigation={navigation} style={{ marginHorizontal: 0, marginTop: 0 }} />

          {funnel.length ? (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.cardTitle}>{t('shopDashboard.salesFunnel')}</Text>
                <Text style={styles.cardMeta}>{t(periodInfo.label)}</Text>
              </View>
              <View style={styles.funnel}>
                {funnel.map((step, index) => {
                  const prev = funnel[index - 1];
                  return (
                    <View key={step.key} style={styles.funnelStepWrap}>
                      {index > 0 ? (
                        <View style={styles.funnelArrow}>
                          <Icon name="chevron-forward" size={12} color={colors.textTertiary} />
                          <Text style={styles.funnelRate}>{pct(step.value, prev.value)}%</Text>
                        </View>
                      ) : null}
                      <View style={[styles.funnelStep, { backgroundColor: `${colors.primary}${['26', '1F', '17', '10'][index] || '10'}` }]}>
                        <Text style={styles.funnelValue}>{compactNumber(step.value)}</Text>
                        <Text style={styles.funnelLabel} numberOfLines={1}>{step.label}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>{t('shopDashboard.trends')}</Text>
              <View style={styles.modeRow}>
                {CHART_MODES.map((m) => {
                  const active = chartMode === m.key;
                  return (
                    <Pressable
                      key={m.key}
                      style={[styles.modeBtn, active && styles.modeBtnActive]}
                      onPress={() => setChartMode(m.key)}
                    >
                      <Icon name={m.icon} size={12} color={active ? colors.onPrimary : colors.textMuted} />
                      <Text style={[styles.modeText, active && styles.modeTextActive]}>{t(m.label)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            {!dash ? (
              <ActivityChart
                key={`${chartMode}-${period}`}
                chart={data?.chart}
                mode={chartMode}
                colors={colors}
                styles={styles}
              />
            ) : null}
          </View>

          {inventory ? (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <Text style={styles.cardTitle}>{t('shopDashboard.listingHealth')}</Text>
                <Pressable onPress={() => navigation.navigate(ROUTES.MY_LISTINGS)} hitSlop={8}>
                  <Text style={styles.linkText}>{t('shopDashboard.manage')}</Text>
                </Pressable>
              </View>
              <View style={styles.healthGrid}>
                {healthItems.map((item) => {
                  const alert = item.warn && item.value > 0;
                  return (
                    <View
                      key={item.key}
                      style={[styles.healthCell, alert && { borderColor: `${item.tint}66`, backgroundColor: `${item.tint}10` }]}
                    >
                      <Icon name={item.icon} size={14} color={alert || !item.warn ? item.tint : colors.textTertiary} />
                      <Text style={[styles.healthValue, alert && { color: item.tint }]}>{item.value}</Text>
                      <Text style={styles.healthLabel} numberOfLines={1}>{item.label}</Text>
                    </View>
                  );
                })}
              </View>
              {healthTip ? (
                <View style={styles.tipRow}>
                  <Icon name="bulb-outline" size={13} color={colors.warning} />
                  <Text style={styles.tipText}>{healthTip}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>{t('shopDashboard.products')}</Text>
              <Pressable onPress={() => navigation.navigate(ROUTES.MY_LISTINGS)} hitSlop={8}>
                <Text style={styles.linkText}>{t('shopDashboard.allListings')}</Text>
              </Pressable>
            </View>
            <Tabs tabs={PRODUCT_TABS} value={productTab} onChange={setProductTab} styles={styles} />
            {productTab === 'conversion' ? (
              <Text style={styles.cardHint}>{t('shopDashboard.conversionHint')}</Text>
            ) : null}
            {productRows.length ? (
              productRows.map((item, index) => (
                <ProductRow
                  key={`${productTab}-${String(item.id)}`}
                  item={item}
                  rank={productTab === 'best' ? index + 1 : null}
                  colors={colors}
                  styles={styles}
                  showHint={productTab !== 'best'}
                  onPress={() => openItemDetail(navigation, { listingId: item.id })}
                />
              ))
            ) : (
              <Text style={styles.emptyText}>
                {productTab === 'best' ? t('shopDashboard.emptyBest') : t('shopDashboard.emptyNotEnough')}
              </Text>
            )}
          </View>

          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>{t('shopDashboard.customerInsights')}</Text>
              <Text style={styles.cardMeta}>{t('shopDashboard.buyersCount', { count: insights.totalCustomers ?? 0 })}</Text>
            </View>
            <Tabs tabs={INSIGHT_TABS} value={insightTab} onChange={setInsightTab} styles={styles} />

            {insightTab === 'areas' ? (
              (insights.topAreas || []).length ? (
                insights.topAreas.map((row) => (
                  <BarRow
                    key={row.area}
                    label={row.area}
                    value={`${row.customers} · ${row.share ?? 0}%`}
                    ratio={(row.customers || 0) / Math.max(insights.topAreas[0]?.customers || 1, 1)}
                    tint={colors.primary}
                    styles={styles}
                  />
                ))
              ) : (
                <Text style={styles.emptyText}>{t('shopDashboard.emptyAreas')}</Text>
              )
            ) : null}

            {insightTab === 'hours' ? (
              (insights.activeHours || []).some((h) => h.count > 0) ? (
                <>
                  {insights.peakWindow ? (
                    <View style={styles.peakRow}>
                      <Icon name="time" size={13} color={colors.icon} />
                      <Text style={styles.peakText}>{t('shopDashboard.peakTime', { window: insights.peakWindow })}</Text>
                    </View>
                  ) : null}
                  <HourHeat hours={insights.activeHours} colors={colors} styles={styles} />
                </>
              ) : (
                <Text style={styles.emptyText}>{t('shopDashboard.emptyHours')}</Text>
              )
            ) : null}

            {insightTab === 'categories' ? (
              (data?.categoryPerformance || []).length ? (
                data.categoryPerformance.map((row) => (
                  <BarRow
                    key={row.category}
                    label={row.category}
                    value={formatPrice(row.revenue || 0)}
                    sub={t('shopDashboard.categorySub', { sold: row.sold || 0, views: row.views || 0, share: row.share || 0 })}
                    ratio={(row.revenue || 0) / Math.max(data.categoryPerformance[0]?.revenue || 1, 1)}
                    tint={colors.success}
                    styles={styles}
                  />
                ))
              ) : (
                <Text style={styles.emptyText}>{t('shopDashboard.emptyCategories')}</Text>
              )
            ) : null}
          </View>

          <View style={styles.actionsGrid}>
            {quickActions.map((action) => (
              <Pressable
                key={action.key}
                style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                onPress={action.onPress}
              >
                <View style={styles.actionIcon}>
                  <Icon name={action.icon} size={20} color={colors.icon} />
                </View>
                <Text style={styles.actionText} numberOfLines={1}>{action.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>
      {loading && !data ? <ScreenSkeleton /> : null}
    </View>
  );
}

const createStyles = (colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  fill: {
    width: '100%',
    height: '100%',
  },
  pressed: {
    opacity: 0.7,
  },
  hero: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    overflow: 'hidden',
    gap: 12,
  },
  plainHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.primary,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.onPrimary,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  shopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  shopLogo: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.6)',
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  shopMeta: {
    flex: 1,
    minWidth: 0,
  },
  shopName: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.onPrimary,
  },
  shopSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  shopSub: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.85)',
    flexShrink: 1,
  },
  shopDot: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
  },
  verifyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  verifyPillOn: {
    backgroundColor: colors.white,
    borderColor: colors.white,
  },
  verifyText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.onPrimary,
  },
  verifyTextOn: {
    color: colors.primary,
  },
  periodTrack: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  periodTab: {
    flex: 1,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodTabActive: {
    backgroundColor: colors.white,
  },
  periodText: {
    fontSize: 12,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.85)',
  },
  periodTextActive: {
    color: colors.primary,
  },
  revenueCard: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  revenueLeft: {
    flex: 1,
    minWidth: 0,
  },
  revenueLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
    color: 'rgba(255,255,255,0.8)',
  },
  revenueValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  revenueValue: {
    flexShrink: 1,
    fontSize: 26,
    fontWeight: '900',
    color: colors.white,
  },
  revenueSub: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.8)',
  },
  spark: {
    width: 92,
    height: 44,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  sparkBar: {
    flex: 1,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.75)',
  },
  trendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  trendChipLight: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  trendText: {
    fontSize: 10,
    fontWeight: '800',
  },

  body: {
    paddingHorizontal: 12,
    paddingTop: 12,
    gap: 12,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpi: {
    width: '31.5%',
    flexGrow: 1,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kpiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  kpiIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiValue: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 1,
  },
  kpiSub: {
    fontSize: 10,
    color: colors.textTertiary,
    marginTop: 2,
  },
  card: {
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  cardMeta: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  cardHint: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 8,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.link || colors.primary,
  },
  emptyText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
    paddingVertical: 8,
  },
  funnel: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  funnelStepWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  funnelArrow: {
    alignItems: 'center',
    width: 30,
  },
  funnelRate: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textMuted,
  },
  funnelStep: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
  },
  funnelValue: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  funnelLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.textMuted,
    marginTop: 1,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 4,
  },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.iconBackground,
  },
  modeBtnActive: {
    backgroundColor: colors.primary,
  },
  modeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  modeTextActive: {
    color: colors.onPrimary,
  },
  chartWrap: {
    gap: 8,
  },
  chartSummary: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  chartTotal: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  chartCaption: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 1,
  },
  bestDay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: colors.iconBackground,
  },
  bestDayText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  chartBars: {
    height: 90,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
  },
  chartCol: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  chartBar: {
    width: '100%',
    borderRadius: 3,
  },
  chartAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  axisCell: {
    flex: 1,
    textAlign: 'center',
  },
  axisText: {
    fontSize: 9,
    fontWeight: '600',
    color: colors.textMuted,
  },
  healthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  healthCell: {
    width: '31.5%',
    flexGrow: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  healthValue: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  healthLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 10,
    padding: 8,
    borderRadius: 10,
    backgroundColor: `${colors.warning}14`,
  },
  tipText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.text,
  },
  tabs: {
    flexDirection: 'row',
    padding: 3,
    gap: 3,
    borderRadius: 10,
    backgroundColor: colors.iconBackground,
  },
  tab: {
    flex: 1,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  tabActive: {
    backgroundColor: colors.surface,
  },
  tabText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  tabTextActive: {
    color: colors.text,
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rank: {
    width: 16,
    fontSize: 13,
    fontWeight: '800',
    color: colors.textTertiary,
    textAlign: 'center',
  },
  productThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  productInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  productTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  productTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  soldTag: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: `${colors.success}1F`,
  },
  soldTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.success,
  },
  productMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  productPrice: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.price,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  hintText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    color: colors.textSecondary,
  },
  barRow: {
    marginTop: 10,
    gap: 4,
  },
  barHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  barLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  barValue: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.iconBackground,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
  },
  barSub: {
    fontSize: 10,
    color: colors.textMuted,
  },
  peakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 10,
  },
  peakText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  hourWrap: {
    gap: 6,
    marginTop: 10,
  },
  hourRow: {
    flexDirection: 'row',
    gap: 2,
    height: 24,
  },
  hourCell: {
    flex: 1,
    borderRadius: 3,
  },
  hourLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  actionsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  action: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: `${colors.primary}14`,
  },
  actionText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
  },
});
