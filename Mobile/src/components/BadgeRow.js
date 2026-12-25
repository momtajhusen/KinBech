import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { api } from '../services/api';
import { useTheme, useThemedStyles } from '../theme';
import { pickLang } from '../utils/leaderboard';

export function BadgeChip({ badge, size = 'md' }) {
  const styles = useThemedStyles(createStyles);
  const { i18n } = useTranslation();
  const small = size === 'sm';
  return (
    <View style={[styles.chip, small && styles.chipSm, { borderColor: `${badge.color}55`, backgroundColor: `${badge.color}14` }]}>
      <View style={[styles.chipIcon, small && styles.chipIconSm, { backgroundColor: badge.color }]}>
        <Icon name={badge.icon} size={small ? 11 : 13} color="#FFFFFF" />
      </View>
      <Text style={[styles.chipText, small && styles.chipTextSm]} numberOfLines={1}>
        {pickLang(badge.name, i18n.language)}
      </Text>
      {badge.count > 1 ? <Text style={[styles.chipCount, { color: badge.color }]}>×{badge.count}</Text> : null}
    </View>
  );
}

/**
 * Earned badges for a profile. Renders nothing when the user has none, unless `emptyHint` is set
 * (own profile), which shows a nudge toward the showcase.
 */
export default function BadgeRow({ userId, title, onSeeAll, emptyHint = false, style }) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [badges, setBadges] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      if (!userId) return undefined;
      api.getUserBadges(userId).then(({ data }) => {
        if (alive && data?.badges) setBadges(data.badges);
      });
      return () => {
        alive = false;
      };
    }, [userId])
  );

  if (!badges) return null;
  if (!badges.length && !emptyHint) return null;

  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.head}>
        <Icon name="ribbon" size={15} color={colors.primary} />
        <Text style={styles.title}>{title || t('badges.profileTitle')}</Text>
        {badges.length ? <Text style={styles.count}>{badges.length}</Text> : null}
        <View style={styles.flex1} />
        {onSeeAll ? (
          <Pressable onPress={onSeeAll} hitSlop={8} style={styles.seeAll}>
            <Text style={styles.seeAllText}>{t('badges.seeAll')}</Text>
            <Icon name="chevron-forward" size={13} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
      {badges.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {badges.map((badge) => (
            <BadgeChip key={badge.key} badge={badge} />
          ))}
        </ScrollView>
      ) : (
        <Pressable onPress={onSeeAll} style={styles.empty}>
          <Icon name="trophy-outline" size={16} color={colors.textMuted} />
          <Text style={styles.emptyText}>{t('badges.emptyNudge')}</Text>
        </Pressable>
      )}
    </View>
  );
}

const createStyles = (colors) => ({
  flex1: { flex: 1 },
  wrap: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 14, fontWeight: '800', color: colors.text },
  count: {
    minWidth: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    overflow: 'hidden',
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    backgroundColor: `${colors.primary}18`,
  },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAllText: { fontSize: 12, fontWeight: '800', color: colors.primary },
  row: { gap: 8, paddingRight: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 4, paddingRight: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  chipSm: { paddingRight: 8, paddingVertical: 3, gap: 4 },
  chipIcon: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  chipIconSm: { width: 18, height: 18, borderRadius: 9 },
  chipText: { fontSize: 12, fontWeight: '800', color: colors.text, maxWidth: 150 },
  chipTextSm: { fontSize: 11 },
  chipCount: { fontSize: 11, fontWeight: '900' },
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  emptyText: { flex: 1, fontSize: 12, fontWeight: '600', color: colors.textSecondary },
});
