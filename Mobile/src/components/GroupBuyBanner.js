import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles } from '../theme';
import { formatPrice } from '../utils/listing';
import { groupBuyTimeLeft } from '../utils/groupBuy';

export const GROUP_BUY_COLORS = ['#7C3AED', '#DB2777'];

/**
 * Group buy strip on the item page. Refetches on every focus (and each minute while visible)
 * so the count, countdown and status never go stale after joining or another buyer's join.
 */
export default function GroupBuyBanner({ listing, navigation, isOwner, sibling = null }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const listingId = listing?.id || listing?._id;
  const [groupBuy, setGroupBuy] = useState(listing?.groupBuy || null);
  const [, setTick] = useState(0);

  useEffect(() => {
    setGroupBuy(listing?.groupBuy || null);
  }, [listing?.groupBuy]);

  const refresh = useCallback(async () => {
    if (!listingId) return;
    const { data, error } = await api.getGroupBuyForListing(listingId);
    if (!error && data) setGroupBuy(data.groupBuy || null);
  }, [listingId]);

  useFocusEffect(
    useCallback(() => {
      refresh();
      const timer = setInterval(() => {
        setTick((n) => n + 1);
        refresh();
      }, 60 * 1000);
      return () => clearInterval(timer);
    }, [refresh])
  );

  const canGroupBuy = Boolean(listingId && listing?.status === 'active');
  const open = () => navigation.navigate(ROUTES.GROUP_BUY, { listingId: String(listingId), groupBuyId: groupBuy?.id });

  if (!canGroupBuy) return sibling ? <View style={styles.siblingWrap}>{sibling}</View> : null;

  if (groupBuy?.status === 'forming') {
    const pct = Math.round(Math.min(1, groupBuy.joinedCount / Math.max(1, groupBuy.targetQty)) * 100);
    return (
      <View>
        <Pressable onPress={open} style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.9 }]} accessibilityRole="button">
          <LinearGradient colors={GROUP_BUY_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
            <View style={styles.row}>
              <View style={styles.badge}>
                <Icon name="people" size={11} color="#FFFFFF" />
                <Text style={styles.badgeText}>{t('groupBuy.badge')}</Text>
              </View>
              <Text style={styles.timer}>{groupBuyTimeLeft(groupBuy.endsAt, t)}</Text>
            </View>
            <View style={styles.priceLine}>
              <Text style={styles.groupPrice}>{formatPrice(groupBuy.groupPrice)}</Text>
              <Text style={styles.oldPrice}>{formatPrice(groupBuy.originalPrice)}</Text>
              <Text style={styles.meta} numberOfLines={1}>
                {t('groupBuy.joinedOf', { joined: groupBuy.joinedCount, target: groupBuy.targetQty })}
              </Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(4, pct)}%` }]} />
            </View>
            <View style={styles.ctaRow}>
              <Text style={styles.ctaText}>
                {isOwner ? t('groupBuy.manage') : groupBuy.joined ? t('groupBuy.youJoined') : t('groupBuy.join')}
              </Text>
              <Icon name="chevron-forward" size={13} color="#FFFFFF" />
            </View>
          </LinearGradient>
        </Pressable>
        {sibling ? <View style={styles.siblingWrap}>{sibling}</View> : null}
      </View>
    );
  }

  if (groupBuy?.status === 'locked') {
    return (
      <View>
        <Pressable onPress={open} style={({ pressed }) => [styles.chip, styles.lockedChip, pressed && { opacity: 0.85 }]} accessibilityRole="button">
          <Icon name="lock-closed" size={14} color="#7C3AED" />
          <Text style={styles.lockedText} numberOfLines={1}>
            {t('groupBuy.lockedBanner', { price: formatPrice(groupBuy.groupPrice), count: groupBuy.joinedCount })}
          </Text>
          <Icon name="chevron-forward" size={14} color="#7C3AED" />
        </Pressable>
        {sibling ? <View style={styles.siblingWrap}>{sibling}</View> : null}
      </View>
    );
  }

  const idleLabel = isOwner ? t('groupBuy.enableTitle') : t('groupBuy.startTitle');
  return (
    <View style={styles.actionRow}>
      <Pressable
        onPress={open}
        style={({ pressed }) => [styles.chip, styles.startChip, styles.actionChip, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
        accessibilityLabel={idleLabel}
      >
        <View style={styles.startIcon}>
          <Icon name="people-outline" size={15} color="#7C3AED" />
        </View>
        <Text style={styles.startTitle} numberOfLines={1}>{t('groupBuy.chip')}</Text>
        <Icon name="chevron-forward" size={14} color={colors.textMuted} />
      </Pressable>
      {sibling}
    </View>
  );
}

const createStyles = (colors) => ({
  wrap: { marginTop: 10 },
  card: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900', letterSpacing: 0.4 },
  timer: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  priceLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  groupPrice: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  oldPrice: { color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '700', textDecorationLine: 'line-through' },
  track: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3, backgroundColor: '#FFFFFF' },
  meta: { flex: 1, color: 'rgba(255,255,255,0.92)', fontSize: 11, fontWeight: '700', textAlign: 'right' },
  ctaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  ctaText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  actionRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  siblingWrap: { marginTop: 8 },
  actionChip: {
    flex: 1,
    marginTop: 0,
  },
  chip: {
    marginTop: 10,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
  },
  lockedChip: {
    backgroundColor: '#7C3AED14',
    borderWidth: 1,
    borderColor: '#7C3AED40',
  },
  lockedText: { flex: 1, fontSize: 12.5, fontWeight: '800', color: colors.text },
  startChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  startIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#7C3AED16',
  },
  startTitle: { flex: 1, fontSize: 13, fontWeight: '800', color: colors.text },
});
