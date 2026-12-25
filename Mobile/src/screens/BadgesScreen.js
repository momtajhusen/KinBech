import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import Icon from '../components/Icon';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { LEADER_ACCENT, LEADER_COLORS, TIER_COLORS, monthLabel, nepalPeriod, pickLang } from '../utils/leaderboard';
import { formatDateTime } from '../utils/checkIn';

function BadgeTile({ badge, focused, onPress, styles, colors, t, language }) {
  const locked = !badge.earned;
  const progress = badge.progress;
  const pct = progress ? Math.min(1, progress.value / Math.max(progress.target, 1)) : 0;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tile, focused && { borderColor: badge.color }, pressed && styles.pressed]}>
      <View style={[styles.medal, { backgroundColor: locked ? colors.border : badge.color }]}>
        <Icon name={locked ? 'lock-closed' : badge.icon} size={locked ? 18 : 24} color="#FFFFFF" />
        {!locked && badge.count > 1 ? (
          <View style={styles.countPill}>
            <Text style={styles.countText}>×{badge.count}</Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.tileName, locked && styles.locked]} numberOfLines={2}>
        {pickLang(badge.name, language)}
      </Text>
      <View style={[styles.tier, { backgroundColor: `${TIER_COLORS[badge.tier] || badge.color}22` }]}>
        <Text style={[styles.tierText, { color: TIER_COLORS[badge.tier] || badge.color }]}>{t(`badges.tier.${badge.tier}`)}</Text>
      </View>
      {locked && progress ? (
        <View style={styles.progressWrap}>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct * 100}%`, backgroundColor: badge.color }]} />
          </View>
          <Text style={styles.progressText}>
            {progress.value}/{progress.target}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function BadgesScreen({ navigation, route }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [focus, setFocus] = useState(route?.params?.badge || null);

  const load = useCallback(async () => {
    const res = await api.getMyBadges();
    if (res.error) setError(res.error);
    else {
      setError('');
      setData(res.data);
    }
    setRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const groups = useMemo(() => {
    const badges = data?.badges || [];
    return [
      { key: 'seller', title: t('badges.sellerSection'), icon: 'storefront-outline', items: badges.filter((b) => b.audience === 'seller') },
      { key: 'buyer', title: t('badges.buyerSection'), icon: 'bag-handle-outline', items: badges.filter((b) => b.audience === 'buyer') },
    ].filter((g) => g.items.length);
  }, [data, t]);

  const focused = data?.badges?.find((b) => b.key === focus) || null;
  const pct = data?.totalCount ? Math.round((data.earnedCount / data.totalCount) * 100) : 0;

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="light" />
      <LinearGradient colors={LEADER_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerRow}>
          <Pressable style={styles.navBtn} onPress={() => navigation.goBack()} hitSlop={10}>
            <Icon name="chevron-back" size={20} color="#FFFFFF" />
          </Pressable>
          <Text style={[styles.headerTitle, styles.flex1]}>{t('badges.title')}</Text>
          <Pressable style={styles.navBtn} onPress={() => navigation.navigate(ROUTES.LEADERBOARD)} hitSlop={10}>
            <Icon name="podium-outline" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
        {data ? (
          <Animated.View entering={FadeIn} style={styles.summary}>
            <View style={styles.summaryRing}>
              <Text style={styles.summaryNum}>{data.earnedCount}</Text>
              <Text style={styles.summaryOf}>/{data.totalCount}</Text>
            </View>
            <View style={styles.flex1}>
              <Text style={styles.summaryTitle}>{t('badges.earnedLine', { count: data.earnedCount })}</Text>
              <View style={styles.summaryTrack}>
                <View style={[styles.summaryFill, { width: `${pct}%` }]} />
              </View>
              <Text style={styles.summaryStats} numberOfLines={1}>
                {t('badges.statsLine', { sales: data.stats?.sales || 0, purchases: data.stats?.purchases || 0, reviews: data.stats?.reviews || 0 })}
              </Text>
            </View>
          </Animated.View>
        ) : null}
      </LinearGradient>

      {!data ? (
        error ? (
          <View style={styles.center}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable style={styles.retry} onPress={load}>
              <Text style={styles.retryText}>{t('leaderboard.retry')}</Text>
            </Pressable>
          </View>
        ) : (
          <ActivityIndicator style={{ marginTop: 40 }} color={LEADER_ACCENT} />
        )
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: insets.bottom + 24, gap: 16 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor={LEADER_ACCENT}
              colors={[LEADER_ACCENT]}
            />
          }
        >
          {focused ? (
            <Animated.View key={focused.key} entering={ZoomIn.springify()} style={[styles.detail, { borderColor: `${focused.color}66` }]}>
              <View style={[styles.detailMedal, { backgroundColor: focused.earned ? focused.color : colors.border }]}>
                <Icon name={focused.earned ? focused.icon : 'lock-closed'} size={30} color="#FFFFFF" />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.detailName}>{pickLang(focused.name, i18n.language)}</Text>
                <Text style={styles.detailDesc}>{pickLang(focused.description, i18n.language)}</Text>
                <Text style={[styles.detailMeta, { color: focused.earned ? focused.color : colors.textMuted }]}>
                  {focused.earned
                    ? focused.metric === 'champion'
                      ? t('badges.championMeta', { count: focused.count, rank: focused.bestRank || 1 })
                      : t('badges.earnedOn', { date: formatDateTime(focused.awardedAt) })
                    : focused.progress
                      ? t('badges.toGo', { count: Math.max(focused.progress.target - focused.progress.value, 0) })
                      : t('badges.championHow')}
                </Text>
              </View>
              <Pressable onPress={() => setFocus(null)} hitSlop={10}>
                <Icon name="close" size={18} color={colors.textMuted} />
              </Pressable>
            </Animated.View>
          ) : null}

          {groups.map((group, gi) => (
            <Animated.View key={group.key} entering={FadeInDown.delay(gi * 80)} style={styles.section}>
              <View style={styles.sectionHead}>
                <Icon name={group.icon} size={16} color={LEADER_ACCENT} />
                <Text style={styles.sectionTitle}>{group.title}</Text>
                <Text style={styles.sectionCount}>
                  {group.items.filter((b) => b.earned).length}/{group.items.length}
                </Text>
              </View>
              <View style={styles.grid}>
                {group.items.map((badge) => (
                  <BadgeTile
                    key={badge.key}
                    badge={badge}
                    focused={focus === badge.key}
                    onPress={() => setFocus(badge.key === focus ? null : badge.key)}
                    styles={styles}
                    colors={colors}
                    t={t}
                    language={i18n.language}
                  />
                ))}
              </View>
            </Animated.View>
          ))}

          <Pressable style={styles.cta} onPress={() => navigation.navigate(ROUTES.LEADERBOARD)}>
            <Icon name="trophy" size={20} color={LEADER_ACCENT} />
            <View style={styles.flex1}>
              <Text style={styles.ctaTitle}>{t('badges.ctaTitle')}</Text>
              <Text style={styles.ctaBody}>{t('badges.ctaBody', { month: monthLabel(nepalPeriod(), i18n.language) })}</Text>
            </View>
            <Icon name="chevron-forward" size={16} color={colors.textMuted} />
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  flex1: { flex: 1 },
  pressed: { opacity: 0.85 },
  center: { alignItems: 'center', padding: 28, gap: 10 },
  errorText: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  retry: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12, backgroundColor: LEADER_ACCENT },
  retryText: { fontSize: 13, fontWeight: '900', color: '#FFFFFF' },
  header: { paddingHorizontal: 14, paddingBottom: 14, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)' },
  summaryRing: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    paddingTop: 14,
  },
  summaryNum: { fontSize: 22, fontWeight: '900', color: '#FFFFFF' },
  summaryOf: { fontSize: 12, fontWeight: '800', color: 'rgba(255,255,255,0.8)' },
  summaryTitle: { fontSize: 14, fontWeight: '900', color: '#FFFFFF' },
  summaryTrack: { height: 6, borderRadius: 3, marginTop: 6, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  summaryFill: { height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
  summaryStats: { fontSize: 11, fontWeight: '600', color: 'rgba(255,255,255,0.9)', marginTop: 6 },
  detail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
  },
  detailMedal: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  detailName: { fontSize: 16, fontWeight: '900', color: colors.text },
  detailDesc: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, marginTop: 2 },
  detailMeta: { fontSize: 12, fontWeight: '800', marginTop: 6 },
  section: { gap: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { flex: 1, fontSize: 15, fontWeight: '900', color: colors.text },
  sectionCount: { fontSize: 12, fontWeight: '800', color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    width: '31%',
    flexGrow: 1,
    maxWidth: '32%',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  medal: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  countPill: { position: 'absolute', right: -6, bottom: -4, paddingHorizontal: 5, borderRadius: 8, backgroundColor: '#111827' },
  countText: { fontSize: 10, fontWeight: '900', color: '#FFFFFF' },
  tileName: { fontSize: 12, fontWeight: '800', color: colors.text, textAlign: 'center', minHeight: 30 },
  locked: { color: colors.textMuted },
  tier: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  tierText: { fontSize: 10, fontWeight: '900', textTransform: 'uppercase' },
  progressWrap: { width: '100%', alignItems: 'center', gap: 3, paddingHorizontal: 4 },
  progressTrack: { width: '100%', height: 5, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 5, borderRadius: 3 },
  progressText: { fontSize: 10, fontWeight: '800', color: colors.textMuted },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: `${LEADER_ACCENT}12`,
    borderWidth: 1,
    borderColor: `${LEADER_ACCENT}33`,
  },
  ctaTitle: { fontSize: 14, fontWeight: '900', color: colors.text },
  ctaBody: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
});
