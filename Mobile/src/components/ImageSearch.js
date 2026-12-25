import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import Icon from './Icon';
import { api } from '../services/api';
import { useRequireLogin } from './LoginPrompt';
import { photoForAi } from '../hooks/useListingAiFill';
import { useTheme, useThemedStyles } from '../theme';

const TIPS = [
  { icon: 'scan-outline', key: 'imageSearch.tipWhole' },
  { icon: 'sunny-outline', key: 'imageSearch.tipLight' },
  { icon: 'albums-outline', key: 'imageSearch.tipOne' },
];

async function capture(source) {
  const permission = source === 'camera'
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return { error: 'permission' };
  const options = { mediaTypes: ['images'], allowsEditing: false, quality: 1 };
  const result = source === 'camera'
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.[0]?.uri) return { canceled: true };
  const prepared = await photoForAi(result.assets[0].uri);
  if (!prepared?.base64) return { error: 'read' };
  return { uri: prepared.uri, base64: prepared.base64 };
}

/**
 * Camera button for a search box. Opens a camera/gallery sheet, sends the photo to the AI and
 * calls `onResult(result, photoUri)`; errors and limits come back as `onResult({ status: 'error', message })`.
 */
export function ImageSearchButton({ size = 30, coords, onResult, onBusy, openRef }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const requireLogin = useRequireLogin();
  const [sheet, setSheet] = useState(false);
  const [busyUri, setBusyUri] = useState(null);
  const [notice, setNotice] = useState('');
  const pendingRef = useRef(null);

  const run = async (source) => {
    setNotice('');
    let picked;
    try {
      picked = await capture(source);
    } catch {
      picked = { error: 'read' };
    }
    if (picked.canceled) return;
    if (picked.error) {
      setNotice(t(picked.error === 'permission' ? `imageSearch.permission.${source}` : 'imageSearch.readFailed'));
      setSheet(true);
      return;
    }
    setBusyUri(picked.uri);
    onBusy?.(true);
    const { data, error, status } = await api.imageSearch({
      image: picked.base64,
      mimeType: 'image/jpeg',
      lat: coords?.lat ?? undefined,
      lng: coords?.lng ?? undefined,
    });
    setBusyUri(null);
    onBusy?.(false);
    if (error || !data?.status) {
      onResult?.(
        {
          status: 'error',
          message: status === 429 ? t('imageSearch.limit') : status === 503 ? t('imageSearch.aiOff') : t('imageSearch.failed'),
        },
        picked.uri
      );
      return;
    }
    onResult?.(data, picked.uri);
  };

  // The picker opens only after the sheet is gone: Android drops the picked photo otherwise.
  const choose = (source) => {
    setSheet(false);
    clearTimeout(pendingRef.current);
    pendingRef.current = setTimeout(() => run(source), 350);
  };

  const open = () => requireLogin('photoSearch', () => setSheet(true));
  if (openRef) openRef.current = open;

  return (
    <>
      <Pressable
        onPress={open}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('imageSearch.button')}
        style={[styles.button, { width: size, height: size, borderRadius: size / 2 }]}
      >
        <Icon name="camera-outline" size={Math.round(size * 0.55)} color={colors.primary} />
      </Pressable>

      <Modal
        visible={sheet}
        transparent
        animationType="slide"
        onRequestClose={() => setSheet(false)}
      >
        <Pressable style={styles.overlay} onPress={() => setSheet(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
            <View style={styles.handle} />
            <View style={styles.sheetHead}>
              <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.sheetIcon}>
                <Icon name="image-outline" size={22} color="#FFFFFF" />
              </LinearGradient>
              <View style={styles.flex}>
                <Text style={styles.sheetTitle}>{t('imageSearch.sheetTitle')}</Text>
                <Text style={styles.sheetSub}>{t('imageSearch.sheetSub')}</Text>
              </View>
            </View>
            {notice ? (
              <View style={styles.notice}>
                <Icon name="alert-circle-outline" size={15} color={colors.warning} />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}
            <View style={styles.options}>
              <Pressable style={({ pressed }) => [styles.option, styles.optionMain, pressed && styles.pressed]} onPress={() => choose('camera')}>
                <Icon name="camera" size={24} color={colors.onPrimary} />
                <Text style={styles.optionMainText}>{t('imageSearch.camera')}</Text>
              </Pressable>
              <Pressable style={({ pressed }) => [styles.option, pressed && styles.pressed]} onPress={() => choose('gallery')}>
                <Icon name="images-outline" size={24} color={colors.primary} />
                <Text style={styles.optionText}>{t('imageSearch.gallery')}</Text>
              </Pressable>
            </View>
            <View style={styles.tips}>
              {TIPS.map((tip) => (
                <View key={tip.key} style={styles.tip}>
                  <Icon name={tip.icon} size={14} color={colors.textMuted} />
                  <Text style={styles.tipText}>{t(tip.key)}</Text>
                </View>
              ))}
            </View>
            <Pressable style={styles.cancel} onPress={() => setSheet(false)}>
              <Text style={styles.cancelText}>{t('imageSearch.cancel')}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={Boolean(busyUri)} transparent animationType="fade" onRequestClose={() => {}}>
        <View style={styles.busyRoot}>
          <Animated.View entering={FadeIn} style={styles.busyCard}>
            {busyUri ? <Image source={{ uri: busyUri }} style={styles.busyPhoto} /> : null}
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.busyTitle}>{t('imageSearch.analyzing')}</Text>
            <Text style={styles.busySub}>{t('imageSearch.analyzingSub')}</Text>
          </Animated.View>
        </View>
      </Modal>
    </>
  );
}

const cap = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : '');

/**
 * Sits above image search results: the photo, what the AI saw, and chips to refine. With no good
 * match it becomes the friendly fallback (retake, type instead, or a category to browse).
 */
export function ImageMatchBanner({ result, photoUri, categories = [], onSearchText, onBrowseCategory, onRetry, onTypeInstead, onClose }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const match = result?.match;
  const failed = result?.status === 'no_match' || result?.status === 'blocked' || result?.status === 'error';

  if (failed) {
    const guess = match || result?.guess;
    const reason = result?.status === 'error'
      ? result.message
      : t(`imageSearch.reason.${result?.status === 'blocked' ? 'blocked' : result?.reason || 'unclear'}`, {
        product: guess?.product || '',
        defaultValue: t('imageSearch.reason.unclear'),
      });
    return (
      <Animated.View entering={FadeInDown} style={styles.fallback}>
        <View style={styles.fallbackHead}>
          {photoUri ? <Image source={{ uri: photoUri }} style={styles.thumb} /> : null}
          <View style={styles.flex}>
            <Text style={styles.fallbackTitle}>
              {result?.reason === 'no_listings' && guess?.product
                ? t('imageSearch.noListingsTitle', { product: guess.product })
                : t('imageSearch.noMatchTitle')}
            </Text>
            <Text style={styles.fallbackBody}>{reason}</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10}>
            <Icon name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </View>
        <View style={styles.actions}>
          <Pressable style={[styles.action, styles.actionMain]} onPress={onRetry}>
            <Icon name="camera-outline" size={16} color={colors.onPrimary} />
            <Text style={styles.actionMainText}>{t('imageSearch.tryAnother')}</Text>
          </Pressable>
          <Pressable style={styles.action} onPress={onTypeInstead}>
            <Icon name="create-outline" size={16} color={colors.text} />
            <Text style={styles.actionText}>{t('imageSearch.typeInstead')}</Text>
          </Pressable>
        </View>
        {guess?.product && result?.reason !== 'no_listings' ? (
          <Pressable style={styles.guess} onPress={() => onSearchText(guess.product)}>
            <Icon name="search" size={14} color={colors.primary} />
            <Text style={styles.guessText}>{t('imageSearch.searchGuess', { product: guess.product })}</Text>
          </Pressable>
        ) : null}
        {guess?.category || categories.length ? (
          <>
            <Text style={styles.browseTitle}>{t('imageSearch.browseInstead')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {[...new Set([guess?.category, ...categories.slice(0, 6).map((c) => c.label)].filter(Boolean))].map((label) => (
                <Pressable key={label} style={styles.chip} onPress={() => onBrowseCategory(label)}>
                  <Icon name="grid-outline" size={13} color={colors.primary} />
                  <Text style={styles.chipText}>{label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : null}
      </Animated.View>
    );
  }

  if (!match) return null;
  const counts = result.counts || {};
  const weak = result.status === 'weak';
  return (
    <Animated.View entering={FadeInDown} style={styles.banner}>
      <View style={styles.bannerHead}>
        {photoUri ? <Image source={{ uri: photoUri }} style={styles.thumb} /> : null}
        <View style={styles.flex}>
          <Text style={styles.bannerLabel}>{weak ? t('imageSearch.mightBe') : t('imageSearch.looksLike')}</Text>
          <Text style={styles.bannerTitle} numberOfLines={1}>{cap(match.product)}</Text>
          {match.category ? <Text style={styles.bannerSub} numberOfLines={1}>{t('imageSearch.inCategory', { category: match.category })}</Text> : null}
        </View>
        <View style={styles.bannerSide}>
          <Pressable onPress={onRetry} hitSlop={8} style={styles.iconBtn}>
            <Icon name="camera-reverse-outline" size={17} color={colors.primary} />
          </Pressable>
          <Pressable onPress={onClose} hitSlop={8} style={styles.iconBtn}>
            <Icon name="close" size={17} color={colors.textMuted} />
          </Pressable>
        </View>
      </View>
      {weak ? <Text style={styles.weakNote}>{t('imageSearch.weakNote')}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
        {counts.exact ? (
          <Pressable style={[styles.chip, styles.chipOn]} onPress={() => onSearchText(match.product, match)}>
            <Icon name="checkmark-circle" size={13} color={colors.onPrimary} />
            <Text style={[styles.chipText, styles.chipTextOn]}>{t('imageSearch.tierExact', { count: counts.exact })}</Text>
          </Pressable>
        ) : null}
        {match.category && counts.category ? (
          <Pressable style={styles.chip} onPress={() => onBrowseCategory(match.category)}>
            <Icon name="grid-outline" size={13} color={colors.primary} />
            <Text style={styles.chipText}>{t('imageSearch.tierCategory', { category: match.category, count: counts.category })}</Text>
          </Pressable>
        ) : null}
        {(match.similar || []).slice(0, 4).map((term) => (
          <Pressable key={term} style={styles.chip} onPress={() => onSearchText(term)}>
            <Icon name="sparkles-outline" size={13} color={colors.primary} />
            <Text style={styles.chipText}>{cap(term)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </Animated.View>
  );
}

const createStyles = (colors) => ({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  button: { alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.primary}14` },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { paddingHorizontal: 18, paddingTop: 10, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.surface, gap: 14 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 17, fontWeight: '900', color: colors.text },
  sheetSub: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, marginTop: 2 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: `${colors.warning}18` },
  noticeText: { flex: 1, fontSize: 12, lineHeight: 17, color: colors.text },
  options: { flexDirection: 'row', gap: 10 },
  option: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingVertical: 18,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  optionMain: { backgroundColor: colors.primary, borderColor: colors.primary },
  optionText: { fontSize: 14, fontWeight: '800', color: colors.text },
  optionMainText: { fontSize: 14, fontWeight: '800', color: colors.onPrimary },
  tips: { gap: 6 },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tipText: { flex: 1, fontSize: 12, color: colors.textSecondary },
  cancel: { alignItems: 'center', paddingVertical: 10 },
  cancelText: { fontSize: 14, fontWeight: '700', color: colors.textSecondary },
  busyRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)', padding: 32 },
  busyCard: { width: '100%', maxWidth: 300, alignItems: 'center', gap: 10, padding: 20, borderRadius: 22, backgroundColor: colors.surface },
  busyPhoto: { width: 120, height: 120, borderRadius: 16, marginBottom: 4 },
  busyTitle: { fontSize: 16, fontWeight: '900', color: colors.text, textAlign: 'center' },
  busySub: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, textAlign: 'center' },
  thumb: { width: 54, height: 54, borderRadius: 12, backgroundColor: colors.background },
  banner: {
    gap: 10,
    padding: 12,
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: `${colors.primary}33`,
    backgroundColor: `${colors.primary}0D`,
  },
  bannerHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bannerLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
  bannerTitle: { fontSize: 17, fontWeight: '900', color: colors.text },
  bannerSub: { fontSize: 12, color: colors.textSecondary, marginTop: 1 },
  bannerSide: { gap: 6 },
  iconBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  weakNote: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  chips: { gap: 8, paddingRight: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: colors.text },
  chipTextOn: { color: colors.onPrimary },
  fallback: { gap: 12, padding: 14, marginBottom: 12, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  fallbackHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  fallbackTitle: { fontSize: 16, fontWeight: '900', color: colors.text },
  fallbackBody: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, marginTop: 3 },
  actions: { flexDirection: 'row', gap: 8 },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionMain: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionText: { fontSize: 13, fontWeight: '800', color: colors.text },
  actionMainText: { fontSize: 13, fontWeight: '800', color: colors.onPrimary },
  guess: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: `${colors.primary}10` },
  guessText: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.primary },
  browseTitle: { fontSize: 12, fontWeight: '800', color: colors.textMuted },
});
