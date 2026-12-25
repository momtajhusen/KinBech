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
export default function GroupBuyBanner({ listing, navigation, isOwner }) {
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

  if (!listingId || listing?.status !== 'active') return null;
  const open = () => navigation.navigate(ROUTES.GROUP_BUY, { listingId: String(listingId), groupBuyId: groupBuy?.id });

  if (groupBuy?.status === 'forming') {
    const pct = Math.round(Math.min(1, groupBuy.joinedCount / Math.max(1, groupBuy.targetQty)) * 100);
    return (
      <Pressable onPress={open} style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.9 }]} accessibilityRole="button">
        <LinearGradient colors={GROUP_BUY_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
          <View style={styles.row}>
            <View style={styles.badge}>
              <Icon name="people" size={12} color="#FFFFFF" />
              <Text style={styles.badgeText}>{t('groupBuy.badge')}</Text>
            </View>
            <Text style={styles.timer}>{groupBuyTimeLeft(groupBuy.endsAt, t)}</Text>
          </View>
          <View style={styles.priceLine}>
            <Text style={styles.groupPrice}>{formatPrice(groupBuy.groupPrice)}</Text>
            <Text style={styles.oldPrice}>{formatPrice(groupBuy.originalPrice)}</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.max(4, pct)}%` }]} />
          </View>
          <View style={styles.row}>
            <Text style={styles.meta}>
              {t('groupBuy.joinedOf', { joined: groupBuy.joinedCount, target: groupBuy.targetQty })}
            </Text>
            <View style={styles.cta}>
              <Text style={styles.ctaText}>
                {isOwner ? t('groupBuy.manage') : groupBuy.joined ? t('groupBuy.youJoined') : t('groupBuy.join')}
              </Text>
              <Icon name="chevron-forward" size={14} color="#6D28D9" />
            </View>
          </View>
        </LinearGradient>
      </Pressable>
    );
  }

  if (groupBuy?.status === 'locked') {
    return (
      <Pressable onPress={open} style={({ pressed }) => [styles.lockedRow, pressed && { opacity: 0.85 }]}>
        <Icon name="lock-closed" size={15} color="#7C3AED" />
        <Text style={styles.lockedText} numberOfLines={1}>
          {t('groupBuy.lockedBanner', { price: formatPrice(groupBuy.groupPrice), count: groupBuy.joinedCount })}
        </Text>
        <Icon name="chevron-forward" size={15} color="#7C3AED" />
      </Pressable>
    );
  }

  return (
    <Pressable onPress={open} style={({ pressed }) => [styles.startRow, pressed && { opacity: 0.85 }]}>
      <View style={styles.startIcon}>
        <Icon name="people-outline" size={16} color="#7C3AED" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.startTitle}>{isOwner ? t('groupBuy.enableTitle') : t('groupBuy.startTitle')}</Text>
        <Text style={styles.startSub} numberOfLines={1}>
          {isOwner ? t('groupBuy.enableSub') : t('groupBuy.startSub')}
        </Text>
      </View>
      <Icon name="chevron-forward" size={16} color={colors.textMuted} />
    </Pressable>
  );
}

const createStyles = (colors) => ({
  wrap: { marginTop: 12 },
  card: { borderRadius: 18, padding: 14, gap: 9 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
  timer: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  priceLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  groupPrice: { color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  oldPrice: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '700', textDecorationLine: 'line-through' },
  track: { height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 7, borderRadius: 4, backgroundColor: '#FFFFFF' },
  meta: { color: 'rgba(255,255,255,0.92)', fontSize: 12, fontWeight: '700' },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
  },
  ctaText: { color: '#6D28D9', fontSize: 12.5, fontWeight: '900' },
  lockedRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#7C3AED14',
    borderWidth: 1,
    borderColor: '#7C3AED40',
  },
  lockedText: { flex: 1, fontSize: 13, fontWeight: '800', color: colors.text },
  startRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  startIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7C3AED16' },
  startTitle: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  startSub: { marginTop: 1, fontSize: 11.5, color: colors.textMuted },
});
