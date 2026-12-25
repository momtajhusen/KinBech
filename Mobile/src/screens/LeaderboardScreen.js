import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import Icon from '../components/Icon';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { useAuth } from '../context/AuthContext';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { formatPrice, resolveMediaUrl } from '../utils/listing';
import { LEADER_ACCENT, LEADER_COLORS, MEDALS, monthLabel, nepalPeriod, previousPeriod, timeLeft } from '../utils/leaderboard';

const METRIC_ICONS = {
  sales: 'bag-check-outline',
  revenue: 'cash-outline',
  rating: 'star-outline',
  purchases: 'cart-outline',
  reviews: 'chatbubble-ellipses-outline',
};

function metricValue(row, metric, t) {
  if (metric === 'revenue') return formatPrice(row.revenue);
  if (metric === 'rating') return `★ ${Number(row.rating || 0).toFixed(1)}`;
  return t(`leaderboard.metricCount.${metric}`, { count: row[metric] || 0 });
}

function subLine(row, board, metric, t) {
  if (board === 'sellers') {
    const parts = [];
    if (metric !== 'sales') parts.push(t('leaderboard.metricCount.sales', { count: row.sales || 0 }));
    if (metric !== 'revenue' && row.revenue) parts.push(formatPrice(row.revenue));
    if (metric !== 'rating' && row.ratingCount) parts.push(`★ ${Number(row.rating).toFixed(1)} (${row.ratingCount})`);
    if (metric === 'rating') parts.push(t('leaderboard.reviewsCount', { count: row.ratingCount || 0 }));
    return parts.join(' · ');
  }
  const other = metric === 'purchases' ? 'reviews' : 'purchases';
  return t(`leaderboard.metricCount.${other}`, { count: row[other] || 0 });
}

function Avatar({ uri, size, ring, styles, colors }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, borderColor: ring || 'transparent' }]}>
      {uri ? (
        <Image source={{ uri: resolveMediaUrl(uri) }} style={{ width: '100%', height: '100%' }} />
      ) : (
        <Icon name="person" size={size * 0.45} color={colors.textMuted} />
      )}
    </View>
  );
}

function Podium({ rows, board, metric, rewards, onOpen, styles, colors, t }) {
  const slots = [rows[1], rows[0], rows[2]];
  const heights = [74, 98, 58];
  const order = [1, 0, 2];
  return (
    <View style={styles.podium}>
      {slots.map((row, i) => {
        const place = order[i];
        if (!row) return <View key={`empty-${i}`} style={styles.podiumCol} />;
        const medal = MEDALS[place];
        const credits = rewards?.[place] || 0;
        return (
          <Animated.View key={row.userId} entering={FadeInUp.delay(120 * (2 - place)).springify()} style={styles.podiumCol}>
            <Pressable onPress={() => onOpen(row)} disabled={board !== 'sellers'} style={styles.podiumPerson}>
              {place === 0 ? <Icon name="trophy" size={20} color={medal} /> : null}
              <Avatar uri={row.shopLogo || row.avatarUrl} size={place === 0 ? 64 : 52} ring={medal} styles={styles} colors={colors} />
              <Text style={styles.podiumName} numberOfLines={1}>
                {row.isMe ? t('leaderboard.you') : row.shopName || row.name}
              </Text>
              <Text style={styles.podiumValue} numberOfLines={1}>{metricValue(row, metric, t)}</Text>
            </Pressable>
            <LinearGradient colors={[`${medal}`, `${medal}AA`]} style={[styles.podiumBlock, { height: heights[i] }]}>
              <Text style={styles.podiumRank}>{place + 1}</Text>
              {credits > 0 ? (
                <View style={styles.podiumReward}>
                  <Icon name="rocket" size={10} color="#FFFFFF" />
                  <Text style={styles.podiumRewardText}>{credits}</Text>
                </View>
              ) : null}
            </LinearGradient>
          </Animated.View>
        );
      })}
    </View>
  );
}

export default function LeaderboardScreen({ navigation, route }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [board, setBoard] = useState(route?.params?.board === 'buyers' ? 'buyers' : 'sellers');
  const [metric, setMetric] = useState(null);
  const [period, setPeriod] = useState(route?.params?.period || 'current');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);

  const load = useCallback(
    async ({ quiet = false } = {}) => {
      const id = ++request.current;
      if (!quiet) setLoading(true);
      const res = await api.getLeaderboard({ board, metric: metric || undefined, period });
      if (id !== request.current) return;
      if (res.error) setError(res.error);
      else {
        setError('');
        setData(res.data);
      }
      setLoading(false);
      setRefreshing(false);
    },
    [board, metric, period]
  );

  useFocusEffect(
    useCallback(() => {
      load({ quiet: Boolean(data) });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load])
  );

  useEffect(() => {
    if (route?.params?.board) setBoard(route.params.board === 'buyers' ? 'buyers' : 'sellers');
    if (route?.params?.period) setPeriod(route.params.period);
  }, [route?.params?.board, route?.params?.period]);

  const switchBoard = (next) => {
    if (next === board) return;
    setMetric(null);
    setData(null);
    setBoard(next);
  };

  const thisMonth = nepalPeriod();
  const lastMonth = previousPeriod(thisMonth);

  const rows = data?.rows || [];
  const activeMetric = data?.metric || metric;
  const left = data?.isCurrent ? timeLeft(data.endsAt) : null;
  const me = data?.me;
  const meVisible = me && me.rank <= 3;
  const rest = rows.slice(3);

  const openRow = (row) => {
    if (board !== 'sellers' || !row?.userId) return;
    navigation.navigate(ROUTES.SELLER_PROFILE, { sellerId: row.userId });
  };

  const headerSub = useMemo(() => {
    if (!data?.period) return '';
    const label = monthLabel(data.period, i18n.language);
    if (left) return t('leaderboard.endsIn', { month: label, days: left.days, hours: left.hours });
    return data.finalized ? t('leaderboard.finalMonth', { month: label }) : label;
  }, [data, left, i18n.language, t]);

  const rewardText = useMemo(() => {
    const rewards = data?.rewards || [];
    if (!rewards.some((n) => n > 0)) return '';
    return t('leaderboard.rewardsLine', {
      first: rewards[0] || 0,
      second: rewards[1] || 0,
      third: rewards[2] || 0,
      metric: t(`leaderboard.metric.${data.rewardMetric}`),
    });
  }, [data, t]);

  const listHeader = (
    <View style={styles.listHead}>
      <View style={styles.chips}>
        {(data?.metrics || (board === 'sellers' ? ['sales', 'revenue', 'rating'] : ['purchases', 'reviews'])).map((m) => {
          const on = m === activeMetric;
          return (
            <Pressable key={m} onPress={() => setMetric(m)} style={[styles.chip, on && styles.chipOn]}>
              <Icon name={METRIC_ICONS[m]} size={14} color={on ? '#FFFFFF' : colors.textSecondary} />
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{t(`leaderboard.metric.${m}`)}</Text>
            </Pressable>
          );
        })}
      </View>

      {rewardText && data?.isCurrent ? (
        <Animated.View entering={FadeInDown} style={styles.rewardBanner}>
          <Icon name="gift" size={18} color={LEADER_ACCENT} />
          <Text style={styles.rewardText}>{rewardText}</Text>
        </Animated.View>
      ) : null}

      {activeMetric === 'rating' ? (
        <Text style={styles.note}>{t('leaderboard.ratingRule', { count: data?.minRatingReviews || 3 })}</Text>
      ) : null}
      {board === 'buyers' ? <Text style={styles.note}>{t('leaderboard.buyerPrivacy')}</Text> : null}

      {rows.length ? (
        <Podium
          rows={rows}
          board={board}
          metric={activeMetric}
          rewards={data?.isCurrent || data?.finalized ? data?.rewards : null}
          onOpen={openRow}
          styles={styles}
          colors={colors}
          t={t}
        />
      ) : null}
    </View>
  );

  const renderRow = ({ item, index }) => (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 10) * 40)}>
      <Pressable
        onPress={() => openRow(item)}
        disabled={board !== 'sellers'}
        style={({ pressed }) => [styles.row, item.isMe && styles.rowMe, pressed && styles.pressed]}
      >
        <Text style={styles.rank}>{item.rank}</Text>
        <Avatar uri={item.shopLogo || item.avatarUrl} size={40} styles={styles} colors={colors} />
        <View style={styles.flex1}>
          <Text style={styles.rowName} numberOfLines={1}>
            {item.isMe ? `${item.name} · ${t('leaderboard.you')}` : item.shopName || item.name}
          </Text>
          <Text style={styles.rowSub} numberOfLines={1}>{subLine(item, board, activeMetric, t)}</Text>
        </View>
        <Text style={styles.rowValue}>{metricValue(item, activeMetric, t)}</Text>
      </Pressable>
    </Animated.View>
  );

  const empty = loading ? (
    <ActivityIndicator style={{ marginTop: 40 }} color={LEADER_ACCENT} />
  ) : (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={data && !data.enabled ? 'pause-circle-outline' : 'podium-outline'} size={34} color={LEADER_ACCENT} />
      </View>
      <Text style={styles.emptyTitle}>
        {error ? t('leaderboard.loadFailed') : data && !data.enabled ? t('leaderboard.offTitle') : t('leaderboard.emptyTitle')}
      </Text>
      <Text style={styles.emptyBody}>
        {error || (data && !data.enabled ? t('leaderboard.offBody') : t(`leaderboard.emptyBody.${board}`))}
      </Text>
      {error ? (
        <Pressable style={styles.retry} onPress={() => load()}>
          <Text style={styles.retryText}>{t('leaderboard.retry')}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="light" />
      <LinearGradient colors={LEADER_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerRow}>
          <Pressable style={styles.navBtn} onPress={() => navigation.goBack()} hitSlop={10}>
            <Icon name="chevron-back" size={20} color="#FFFFFF" />
          </Pressable>
          <View style={styles.flex1}>
            <Text style={styles.headerTitle}>{t('leaderboard.title')}</Text>
            {headerSub ? <Text style={styles.headerSub} numberOfLines={1}>{headerSub}</Text> : null}
          </View>
          {user ? (
            <Pressable style={styles.navBtn} onPress={() => navigation.navigate(ROUTES.BADGES)} hitSlop={10}>
              <Icon name="ribbon-outline" size={18} color="#FFFFFF" />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.tabs}>
          {['sellers', 'buyers'].map((b) => (
            <Pressable key={b} onPress={() => switchBoard(b)} style={[styles.tabBtn, board === b && styles.tabOn]}>
              <Icon name={b === 'sellers' ? 'storefront-outline' : 'bag-handle-outline'} size={15} color={board === b ? LEADER_ACCENT : '#FFFFFF'} />
              <Text style={[styles.tabText, board === b && styles.tabTextOn]}>{t(`leaderboard.board.${b}`)}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.periods}>
          {[
            { key: 'current', label: t('leaderboard.thisMonth') },
            { key: lastMonth, label: t('leaderboard.lastMonth') },
          ].map((p) => {
            const on = p.key === (period === thisMonth ? 'current' : period);
            return (
              <Pressable key={p.key} onPress={() => setPeriod(p.key)} style={[styles.periodBtn, on && styles.periodOn]}>
                <Text style={[styles.periodText, on && styles.periodTextOn]}>{p.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </LinearGradient>

      <FlatList
        data={rows.length ? rest : []}
        keyExtractor={(item) => item.userId}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={9}
        removeClippedSubviews
        renderItem={renderRow}
        ListHeaderComponent={rows.length || !loading ? listHeader : null}
        ListEmptyComponent={rows.length ? null : empty}
        contentContainerStyle={{ padding: 14, paddingBottom: insets.bottom + (me && !meVisible ? 96 : 24), gap: 8 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load({ quiet: true });
            }}
            tintColor={LEADER_ACCENT}
            colors={[LEADER_ACCENT]}
          />
        }
      />

      {me && !meVisible ? (
        <View style={[styles.meBar, { paddingBottom: insets.bottom + 10 }]}>
          <LinearGradient colors={LEADER_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.meCard}>
            <Text style={styles.meRank}>#{me.rank}</Text>
            <View style={styles.flex1}>
              <Text style={styles.meTitle}>{t('leaderboard.yourRank')}</Text>
              <Text style={styles.meSub} numberOfLines={1}>
                {t('leaderboard.ofRanked', { count: data?.totalRanked || 0 })}
              </Text>
            </View>
            <Text style={styles.meValue}>{metricValue(me, activeMetric, t)}</Text>
          </LinearGradient>
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  flex1: { flex: 1 },
  pressed: { opacity: 0.85 },
  header: { paddingHorizontal: 14, paddingBottom: 12, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  headerSub: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.9)', marginTop: 1 },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.15)' },
  tabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: 10 },
  tabOn: { backgroundColor: '#FFFFFF' },
  tabText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  tabTextOn: { color: LEADER_ACCENT },
  periods: { flexDirection: 'row', gap: 8 },
  periodBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  periodOn: { backgroundColor: 'rgba(255,255,255,0.25)', borderColor: '#FFFFFF' },
  periodText: { fontSize: 12, fontWeight: '700', color: 'rgba(255,255,255,0.9)' },
  periodTextOn: { color: '#FFFFFF', fontWeight: '900' },
  listHead: { gap: 10, marginBottom: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: LEADER_ACCENT, borderColor: LEADER_ACCENT },
  chipText: { fontSize: 12, fontWeight: '800', color: colors.textSecondary },
  chipTextOn: { color: '#FFFFFF' },
  rewardBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: `${LEADER_ACCENT}14`,
    borderWidth: 1,
    borderColor: `${LEADER_ACCENT}33`,
  },
  rewardText: { flex: 1, fontSize: 12, lineHeight: 17, fontWeight: '700', color: colors.text },
  note: { fontSize: 11, lineHeight: 15, color: colors.textMuted },
  podium: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8 },
  podiumCol: { flex: 1, alignItems: 'center' },
  podiumPerson: { alignItems: 'center', gap: 4, marginBottom: 8, width: '100%' },
  podiumName: { fontSize: 12, fontWeight: '800', color: colors.text, maxWidth: '100%' },
  podiumValue: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  podiumBlock: { width: '100%', borderTopLeftRadius: 14, borderTopRightRadius: 14, alignItems: 'center', paddingTop: 8, gap: 4 },
  podiumRank: { fontSize: 22, fontWeight: '900', color: '#FFFFFF' },
  podiumReward: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  podiumRewardText: { fontSize: 10, fontWeight: '900', color: '#FFFFFF' },
  avatar: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 3, backgroundColor: colors.surface },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowMe: { borderColor: LEADER_ACCENT, backgroundColor: `${LEADER_ACCENT}0F` },
  rank: { width: 26, textAlign: 'center', fontSize: 14, fontWeight: '900', color: colors.textSecondary },
  rowName: { fontSize: 14, fontWeight: '800', color: colors.text },
  rowSub: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  rowValue: { fontSize: 13, fontWeight: '900', color: LEADER_ACCENT },
  empty: { alignItems: 'center', paddingTop: 36, paddingHorizontal: 24, gap: 8 },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: `${LEADER_ACCENT}14` },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: colors.text, textAlign: 'center' },
  emptyBody: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' },
  retry: { marginTop: 6, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12, backgroundColor: LEADER_ACCENT },
  retryText: { fontSize: 13, fontWeight: '900', color: '#FFFFFF' },
  meBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingTop: 8 },
  meCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16 },
  meRank: { fontSize: 20, fontWeight: '900', color: '#FFFFFF' },
  meTitle: { fontSize: 13, fontWeight: '900', color: '#FFFFFF' },
  meSub: { fontSize: 11, color: 'rgba(255,255,255,0.85)' },
  meValue: { fontSize: 14, fontWeight: '900', color: '#FFFFFF' },
});
