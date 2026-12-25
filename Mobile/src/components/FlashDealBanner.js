import { Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { ROUTES } from '../navigation/helpers';
import { useThemedStyles } from '../theme';
import { formatPrice } from '../utils/listing';
import { FLASH_ACCENT, FLASH_COLORS, clockLeft, isFlashLive, useNow } from '../utils/flashDeal';

/**
 * Flash deal strip on the item page: live countdown to the second, big discount badge and the
 * struck-through original price. Owners get a manage link, or a "run a flash deal" entry when idle.
 */
export default function FlashDealBanner({ listing, navigation, isOwner }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const deal = listing?.flashDeal;
  const live = isFlashLive(deal);
  const now = useNow(1000, live);
  const listingId = listing?.id || listing?._id;

  if (!listingId || listing?.status !== 'active') return null;
  const open = () => navigation.navigate(ROUTES.FLASH_DEAL, { listingId: String(listingId) });

  if (live && new Date(deal.endsAt).getTime() > now) {
    const body = (
      <LinearGradient colors={FLASH_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <View style={styles.discount}>
          <Text style={styles.discountValue}>-{deal.discountPercent}%</Text>
          <Text style={styles.discountOff}>{t('flashDeal.off')}</Text>
        </View>
        <View style={styles.middle}>
          <View style={styles.badge}>
            <Icon name="flash" size={11} color={FLASH_ACCENT} />
            <Text style={styles.badgeText}>{t('flashDeal.badge')}</Text>
          </View>
          <View style={styles.priceLine}>
            <Text style={styles.dealPrice}>{formatPrice(deal.dealPrice)}</Text>
            <Text style={styles.oldPrice}>{formatPrice(deal.originalPrice)}</Text>
          </View>
          <Text style={styles.save} numberOfLines={1}>
            {t('flashDeal.youSave', { amount: formatPrice(deal.originalPrice - deal.dealPrice) })}
          </Text>
        </View>
        <View style={styles.timerBox}>
          <Text style={styles.timerLabel}>{t('flashDeal.endsIn')}</Text>
          <Text style={styles.timer}>{clockLeft(deal.endsAt, now)}</Text>
          {isOwner ? (
            <View style={styles.manage}>
              <Text style={styles.manageText}>{t('flashDeal.manage')}</Text>
              <Icon name="chevron-forward" size={12} color="#FFFFFF" />
            </View>
          ) : null}
        </View>
      </LinearGradient>
    );
    if (!isOwner) return <View style={styles.wrap}>{body}</View>;
    return (
      <Pressable onPress={open} style={({ pressed }) => [styles.wrap, pressed && { opacity: 0.9 }]} accessibilityRole="button">
        {body}
      </Pressable>
    );
  }

  if (!isOwner || listing?.hasVariants) return null;
  if (listing?.groupBuy?.status === 'forming' || listing?.groupBuy?.status === 'locked') return null;
  return (
    <Pressable onPress={open} style={({ pressed }) => [styles.wrap, styles.idle, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <View style={styles.idleIcon}>
        <Icon name="flash" size={16} color={FLASH_ACCENT} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.idleTitle}>{t('flashDeal.runTitle')}</Text>
        <Text style={styles.idleHint} numberOfLines={2}>{t('flashDeal.runHint')}</Text>
      </View>
      <Icon name="chevron-forward" size={16} color={FLASH_ACCENT} />
    </Pressable>
  );
}

const createStyles = (colors) => ({
  wrap: { marginTop: 12, borderRadius: 18, overflow: 'hidden' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  discount: { width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  discountValue: { fontSize: 19, fontWeight: '900', color: '#DC2626', letterSpacing: -0.5 },
  discountOff: { fontSize: 10, fontWeight: '900', color: '#DC2626', marginTop: -2 },
  middle: { flex: 1, gap: 3 },
  badge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: '#FFF7ED' },
  badgeText: { fontSize: 10, fontWeight: '900', color: FLASH_ACCENT, letterSpacing: 0.4 },
  priceLine: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
  dealPrice: { fontSize: 20, fontWeight: '900', color: '#FFFFFF' },
  oldPrice: { fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.78)', textDecorationLine: 'line-through' },
  save: { fontSize: 11.5, fontWeight: '700', color: 'rgba(255,255,255,0.92)' },
  timerBox: { alignItems: 'flex-end', gap: 2 },
  timerLabel: { fontSize: 10, fontWeight: '800', color: 'rgba(255,255,255,0.85)' },
  timer: { fontSize: 17, fontWeight: '900', color: '#FFFFFF', fontVariant: ['tabular-nums'], paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.22)', overflow: 'hidden' },
  manage: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 2 },
  manageText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF' },
  idle: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, borderColor: `${FLASH_ACCENT}40`, backgroundColor: `${FLASH_ACCENT}0D` },
  idleIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: `${FLASH_ACCENT}1F` },
  idleTitle: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  idleHint: { fontSize: 11.5, color: colors.textSecondary, marginTop: 1 },
});
