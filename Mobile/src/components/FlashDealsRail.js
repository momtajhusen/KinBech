import { useCallback, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { api } from '../services/api';
import { openItemDetail } from '../navigation/helpers';
import { useThemedStyles } from '../theme';
import { formatPrice, resolveMediaUrl, thumbUrl, toCardItem } from '../utils/listing';
import { FLASH_COLORS, clockLeft, isFlashLive, useNow } from '../utils/flashDeal';

/** Home "Flash Deals" rail. Refetches on focus and each minute; hides itself when nothing is live. */
export default function FlashDealsRail({ navigation, coords }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [listings, setListings] = useState([]);
  const lat = coords?.lat ?? null;
  const lng = coords?.lng ?? null;

  const load = useCallback(async () => {
    const { data, error } = await api.getLiveFlashDeals(lat ?? undefined, lng ?? undefined);
    if (!error && Array.isArray(data?.listings)) setListings(data.listings);
  }, [lat, lng]);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, 60 * 1000);
      return () => clearInterval(timer);
    }, [load])
  );

  const now = useNow(1000, listings.length > 0);
  const live = useMemo(() => listings.filter((l) => isFlashLive(l.flashDeal, now)), [listings, now]);
  if (!live.length) return null;
  const soonest = live.reduce((min, l) => Math.min(min, new Date(l.flashDeal.endsAt).getTime()), Infinity);

  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <LinearGradient colors={FLASH_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.headIcon}>
          <Icon name="flash" size={16} color="#FFFFFF" />
        </LinearGradient>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('flashDeal.railTitle')}</Text>
          <Text style={styles.subtitle} numberOfLines={1}>{t('flashDeal.railSubtitle', { count: live.length })}</Text>
        </View>
        <View style={styles.headTimer}>
          <Icon name="time-outline" size={12} color="#DC2626" />
          <Text style={styles.headTimerText}>{clockLeft(soonest, now)}</Text>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {live.map((listing) => {
          const deal = listing.flashDeal;
          const photo = resolveMediaUrl(listing.photos?.[0] || '');
          return (
            <Pressable
              key={listing.id}
              onPress={() => openItemDetail(navigation, { listingId: listing.id, item: toCardItem(listing) })}
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] }]}
              accessibilityRole="button"
              accessibilityLabel={`${listing.title}, ${t('flashDeal.badge')} ${deal.discountPercent}%`}
            >
              <View style={styles.imageWrap}>
                {photo ? (
                  <Image source={{ uri: thumbUrl(photo, 400) }} style={styles.image} resizeMode="cover" />
                ) : (
                  <LinearGradient colors={FLASH_COLORS} style={styles.image} />
                )}
                <LinearGradient colors={FLASH_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.discount}>
                  <Text style={styles.discountValue}>-{deal.discountPercent}%</Text>
                </LinearGradient>
                <View style={styles.timer}>
                  <Icon name="flash" size={10} color="#FDE047" />
                  <Text style={styles.timerText}>{clockLeft(deal.endsAt, now)}</Text>
                </View>
              </View>
              <View style={styles.info}>
                <Text style={styles.cardTitle} numberOfLines={1}>{listing.title}</Text>
                <Text style={styles.dealPrice} numberOfLines={1}>{formatPrice(deal.dealPrice)}</Text>
                <Text style={styles.oldPrice} numberOfLines={1}>{formatPrice(deal.originalPrice)}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) => ({
  block: { marginTop: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, marginBottom: 10 },
  headIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '900', color: colors.text },
  subtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 1 },
  headTimer: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999, backgroundColor: '#DC262614' },
  headTimerText: { fontSize: 12, fontWeight: '900', color: '#DC2626', fontVariant: ['tabular-nums'] },
  row: { paddingHorizontal: 16, gap: 10 },
  card: { width: 148, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: '#F9731640' },
  imageWrap: { width: '100%', height: 128 },
  image: { width: '100%', height: '100%' },
  discount: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 },
  discountValue: { fontSize: 17, fontWeight: '900', color: '#FFFFFF', letterSpacing: -0.4 },
  timer: { position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.65)' },
  timerText: { fontSize: 12, fontWeight: '900', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  info: { padding: 9, gap: 1 },
  cardTitle: { fontSize: 12.5, fontWeight: '700', color: colors.text },
  dealPrice: { fontSize: 15.5, fontWeight: '900', color: '#DC2626' },
  oldPrice: { fontSize: 11.5, fontWeight: '600', color: colors.textMuted, textDecorationLine: 'line-through' },
});
