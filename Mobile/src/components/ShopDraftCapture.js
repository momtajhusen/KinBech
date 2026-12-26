import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { MAX_LISTING_PHOTOS } from '../utils/listingPhotos';
import { resolveMediaUrl } from '../utils/listing';
import { useTheme, useThemedStyles } from '../theme';
import { draftHasPrice } from '../services/publishShopDraft';
import { useIsOnline } from '../services/connectivity';

/** Photo-only capture for store draft mode. The form stays hidden until review. */
export default function ShopDraftCapture({
  photos,
  pickingIndex,
  photoError,
  draftCount,
  onPick,
  onRemove,
  onNext,
  onOpenDrafts,
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const filled = photos.filter((item) => item?.uri);
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [priceError, setPriceError] = useState('');
  const priceReady = draftHasPrice({ price });
  const canQueue = filled.length > 0 && priceReady;
  const online = useIsOnline();
  const priceRef = useRef(null);
  const stockRef = useRef(null);
  const filledCountRef = useRef(0);
  const priceReadyRef = useRef(false);

  useEffect(() => {
    if (pickingIndex != null) return undefined;
    const count = filled.length;
    const grew = count > filledCountRef.current;
    filledCountRef.current = count;
    if (!grew || price) return undefined;
    const timer = setTimeout(() => priceRef.current?.focus(), 280);
    return () => clearTimeout(timer);
  }, [filled.length, pickingIndex, price]);

  useEffect(() => {
    if (!priceReady) {
      priceReadyRef.current = false;
      return undefined;
    }
    if (priceReadyRef.current) return undefined;
    const timer = setTimeout(() => {
      priceReadyRef.current = true;
      stockRef.current?.focus();
    }, 700);
    return () => clearTimeout(timer);
  }, [price, priceReady]);

  const queueItem = () => {
    if (!filled.length) return;
    if (!priceReady) {
      setPriceError(t('shopDraft.needPriceNext'));
      return;
    }
    onNext({
      price: price.replace(/[^\d]/g, ''),
      stock: stock.replace(/[^\d]/g, ''),
    });
    setPrice('');
    setStock('');
    setPriceError('');
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.hint}>{t('shopDraft.captureHint')}</Text>
      {!online ? (
        <View style={styles.offlineNote}>
          <Icon name="cloud-offline" size={14} color={colors.textSecondary} />
          <Text style={styles.offlineText}>{t('shopDraft.offlineSaving')}</Text>
        </View>
      ) : null}
      <View style={styles.row}>
        {Array.from({ length: MAX_LISTING_PHOTOS }).map((_, index) => {
          const photo = photos[index];
          const loading = pickingIndex === index;
          return (
            <Pressable
              key={index}
              style={[styles.slot, index === 0 && styles.cover, photoError && index === 0 && styles.slotError]}
              onPress={() => onPick(index)}
              disabled={loading}
            >
              {photo?.uri ? (
                <>
                  <Image source={{ uri: resolveMediaUrl(photo.uri) }} style={styles.image} />
                  {index === 0 ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{t('postListing.cover')}</Text>
                    </View>
                  ) : null}
                  <Pressable style={styles.remove} onPress={() => onRemove(index)} hitSlop={6}>
                    <Icon name="close" size={12} color="#fff" />
                  </Pressable>
                </>
              ) : loading ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <>
                  <Icon name={index === 0 ? 'camera' : 'add'} size={20} color={colors.icon} />
                  <Text style={styles.slotLabel}>
                    {index === 0 ? t('postListing.cover') : t('shopDraft.photoN', { n: index + 1 })}
                  </Text>
                </>
              )}
            </Pressable>
          );
        })}
      </View>
      {photoError ? <Text style={styles.error}>{photoError}</Text> : null}
      <Text style={styles.count}>{t('shopDraft.photoCount', { count: filled.length, max: MAX_LISTING_PHOTOS })}</Text>

      <View style={styles.metaRow}>
        <View style={styles.metaField}>
          <Text style={styles.metaLabel}>{t('shopDraft.priceRequired')}</Text>
          <TextInput
            ref={priceRef}
            value={price}
            onChangeText={(text) => {
              setPrice(text.replace(/[^\d]/g, ''));
              setPriceError('');
            }}
            onSubmitEditing={() => {
              if (draftHasPrice({ price })) stockRef.current?.focus();
            }}
            returnKeyType="next"
            keyboardType="numeric"
            placeholder={t('postListing.priceNpr')}
            placeholderTextColor={colors.textTertiary}
            style={[styles.metaInput, priceError && styles.metaInputError]}
          />
        </View>
        <View style={styles.metaField}>
          <Text style={styles.metaLabel}>{t('shopDraft.stockOptional')}</Text>
          <TextInput
            ref={stockRef}
            value={stock}
            onChangeText={(text) => setStock(text.replace(/[^\d]/g, ''))}
            keyboardType="numeric"
            placeholder={t('postListing.stock')}
            placeholderTextColor={colors.textTertiary}
            style={styles.metaInput}
          />
        </View>
      </View>
      {priceError ? <Text style={styles.error}>{priceError}</Text> : null}

      <Pressable style={[styles.nextBtn, !canQueue && styles.nextOff]} onPress={queueItem} disabled={!filled.length}>
        <Text style={styles.nextText}>{t('shopDraft.next')}</Text>
      </Pressable>

      <Pressable style={styles.listBtn} onPress={onOpenDrafts}>
        <Icon name="albums-outline" size={16} color={colors.primary} />
        <Text style={styles.listText}>{t('shopDraft.openList', { count: draftCount })}</Text>
      </Pressable>
    </View>
  );
}

const createStyles = (colors) => ({
  wrap: { gap: 12 },
  hint: { fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  offlineNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  offlineText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.textSecondary },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: {
    width: '47%',
    aspectRatio: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  cover: { borderColor: colors.primary },
  slotError: { borderColor: colors.error },
  image: { width: '100%', height: '100%' },
  badge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  badgeText: { fontSize: 10, fontWeight: '800', color: '#fff' },
  remove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  slotLabel: { marginTop: 6, fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  error: { fontSize: 12, color: colors.error },
  count: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  metaRow: { flexDirection: 'row', gap: 8 },
  metaField: { flex: 1, gap: 4 },
  metaLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  metaInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: colors.text,
  },
  metaInputError: { borderColor: colors.error },
  nextBtn: {
    marginTop: 4,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  nextOff: { opacity: 0.55 },
  nextText: { fontSize: 16, fontWeight: '800', color: colors.onPrimary },
  listBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  listText: { fontSize: 14, fontWeight: '800', color: colors.primary },
});
