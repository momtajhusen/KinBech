import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Image,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { useTheme, useThemedStyles } from '../theme';
import { useCategories } from '../utils/categories';
import { formatMoney } from '../utils/currency';
import { conditionLabel } from '../utils/listing';

const PRICE_MIN = 5000;
const PRICE_MAX = 100000;
const TRACK_PADDING = 12;

const CONDITIONS = ['All', 'New', 'Good', 'Fair'];

const DISTANCE_MIN = 1;
const DISTANCE_MAX = 50;
const DISTANCE_PRESETS = [1, 5, 10, 25];

// `label` doubles as the selected-sort value screens pass back in, so it stays English; screens show sortLabel().
const SORT_OPTIONS = [
  { label: 'Nearest First', key: 'distance' },
  { label: 'Most Relevant', key: 'relevance' },
  { label: 'For You', key: 'recommended' },
  { label: 'Newest First', key: 'newest' },
  { label: 'Trending', key: 'trending' },
  { label: 'Price: Low to High', key: 'price-low' },
  { label: 'Price: High to Low', key: 'price-high' },
];

const SORT_LABEL_KEYS = {
  distance: 'filterBottomSheet.sort.distance',
  relevance: 'filterBottomSheet.sort.relevance',
  recommended: 'filterBottomSheet.sort.recommended',
  newest: 'filterBottomSheet.sort.newest',
  trending: 'filterBottomSheet.sort.trending',
  'price-low': 'filterBottomSheet.sort.priceLow',
  'price-high': 'filterBottomSheet.sort.priceHigh',
  match: 'filterBottomSheet.sort.match',
};

/** Display text for a sort option key; `fallback` for keys this sheet does not know. */
export function sortLabel(key, fallback = '') {
  return SORT_LABEL_KEYS[key] ? i18n.t(SORT_LABEL_KEYS[key]) : fallback;
}

function formatPrice(value) {
  return formatMoney(Math.round(value));
}

const createStyles = (colors) => ({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '88%',
    width: '100%',
    paddingTop: 10,
  },
  scroll: {
    flexShrink: 1,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginTop: 14,
  },
  scrollBody: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  sectionSpacing: {
    marginTop: 18,
    marginBottom: 10,
  },
  priceRangeText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.price,
  },
  sliderTrackWrap: {
    height: 40,
    justifyContent: 'center',
    marginTop: 20,
  },
  sliderBase: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginHorizontal: TRACK_PADDING,
  },
  sliderActive: {
    position: 'absolute',
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
  thumb: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 2.5,
    shadowColor: colors.shadow,
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  thumbMin: {
    borderColor: colors.primary,
  },
  thumbMax: {
    borderColor: colors.secondary,
  },
  priceLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  priceLabel: {
    fontSize: 13,
    color: colors.textMuted,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryIcon: {
    width: 16,
    height: 16,
    borderRadius: 4,
  },
  categoryLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
  },
  categoryLabelActive: {
    color: colors.onPrimary,
  },
  conditionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  conditionPill: {
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: colors.background,
  },
  conditionPillActive: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  conditionText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  conditionTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  radioGroup: {
    gap: 18,
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: colors.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  radioLabel: {
    fontSize: 15,
    color: colors.text,
  },
  sortGroup: {
    gap: 14,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sortLabel: {
    fontSize: 15,
    color: colors.text,
    flex: 1,
  },
  checkIcon: {
    marginLeft: 'auto',
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  resetBtn: {
    flex: 1,
    height: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.primary,
  },
  applyBtnWrap: {
    flex: 1.6,
  },
  applyBtn: {
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.onPrimary,
  },
});

function RangeSlider({ min, max, valueMin, valueMax, onChange }) {
  const styles = useThemedStyles(createStyles);
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const valueMinRef = useRef(valueMin);
  const valueMaxRef = useRef(valueMax);
  const dragStartPixel = useRef(0);

  widthRef.current = width;
  valueMinRef.current = valueMin;
  valueMaxRef.current = valueMax;

  const posFromValue = (value) => ((value - min) / (max - min)) * widthRef.current;
  const valueFromPos = (pos) => min + (pos / widthRef.current) * (max - min);

  const createResponder = (isMin) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragStartPixel.current = posFromValue(
          isMin ? valueMinRef.current : valueMaxRef.current
        );
      },
      onPanResponderMove: (_, gesture) => {
        if (!widthRef.current) return;
        const rawPos = Math.max(
          0,
          Math.min(widthRef.current, dragStartPixel.current + gesture.dx)
        );
        const span = max - min;
        const step = span <= 5000 ? 50 : span <= 20000 ? 100 : 500;
        const newValue = Math.round(valueFromPos(rawPos) / step) * step;

        if (isMin) {
          const clamped = Math.min(newValue, valueMaxRef.current - 1000);
          onChange(Math.max(min, clamped), valueMaxRef.current);
        } else {
          const clamped = Math.max(newValue, valueMinRef.current + 1000);
          onChange(valueMinRef.current, Math.min(max, clamped));
        }
      },
    });

  const minResponder = useRef(createResponder(true)).current;
  const maxResponder = useRef(createResponder(false)).current;

  const minPos = width ? posFromValue(valueMin) : 0;
  const maxPos = width ? posFromValue(valueMax) : width;

  return (
    <View
      style={styles.sliderTrackWrap}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width - TRACK_PADDING * 2;
        setWidth(w);
      }}
    >
      <View style={styles.sliderBase} />
      {width > 0 && (
        <>
          <View
            style={[
              styles.sliderActive,
              { left: minPos + TRACK_PADDING, width: Math.max(0, maxPos - minPos) },
            ]}
          />
          <View
            {...minResponder.panHandlers}
            style={{
              position: 'absolute',
              left: minPos + TRACK_PADDING - 30,
              top: 0,
              width: 60,
              height: 40,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={[styles.thumb, styles.thumbMin]} />
          </View>
          <View
            {...maxResponder.panHandlers}
            style={{
              position: 'absolute',
              left: maxPos + TRACK_PADDING - 30,
              top: 0,
              width: 60,
              height: 40,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={[styles.thumb, styles.thumbMax]} />
          </View>
        </>
      )}
    </View>
  );
}

function SingleSlider({ min, max, step = 1, value, onChange }) {
  const styles = useThemedStyles(createStyles);
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const valueRef = useRef(value);
  const dragStartPixel = useRef(0);

  widthRef.current = width;
  valueRef.current = value;

  const posFromValue = (next) => ((next - min) / (max - min)) * widthRef.current;
  const valueFromPos = (pos) => min + (pos / widthRef.current) * (max - min);

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragStartPixel.current = posFromValue(valueRef.current);
      },
      onPanResponderMove: (_, gesture) => {
        if (!widthRef.current) return;
        const rawPos = Math.max(0, Math.min(widthRef.current, dragStartPixel.current + gesture.dx));
        const snapped = Math.round(valueFromPos(rawPos) / step) * step;
        onChange(Math.max(min, Math.min(max, snapped)));
      },
    })
  ).current;

  const pos = width ? posFromValue(value) : 0;

  return (
    <View
      style={styles.sliderTrackWrap}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width - TRACK_PADDING * 2;
        setWidth(w);
      }}
    >
      <View style={styles.sliderBase} />
      {width > 0 ? (
        <>
          <View
            style={[
              styles.sliderActive,
              { left: TRACK_PADDING, width: Math.max(0, pos) },
            ]}
          />
          <View
            {...responder.panHandlers}
            style={{
              position: 'absolute',
              left: pos + TRACK_PADDING - 30,
              top: 0,
              width: 60,
              height: 40,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View style={[styles.thumb, styles.thumbMin]} />
          </View>
        </>
      ) : null}
    </View>
  );
}

/**
 * `priceBounds`, `categoryChoices` and `sortOptions` let a screen fit the sheet to its own results;
 * left out, the sheet shows the full catalog ranges.
 */
export default function FilterBottomSheet({
  visible,
  onClose,
  onApply,
  initial,
  priceBounds,
  categoryChoices,
  sortOptions = SORT_OPTIONS,
  showCondition = true,
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const productCategories = useCategories('product');
  const PRICE_LO = priceBounds?.[0] ?? PRICE_MIN;
  const PRICE_HI = priceBounds?.[1] ?? PRICE_MAX;
  const defaultSort = sortOptions[0].label;
  const categoryOptions = [
    { label: 'All', icon: 'apps-outline' },
    ...(categoryChoices || productCategories),
  ];
  const [priceMin, setPriceMin] = useState(initial?.priceMin ?? PRICE_LO);
  const [priceMax, setPriceMax] = useState(initial?.priceMax ?? PRICE_HI);
  const [category, setCategory] = useState(initial?.category ?? 'All');
  const [condition, setCondition] = useState(initial?.condition ?? 'All');
  const [radiusKm, setRadiusKm] = useState(initial?.radiusKm ?? null);
  const [sortBy, setSortBy] = useState(initial?.sortBy ?? defaultSort);
  const distanceValue = radiusKm == null ? DISTANCE_MAX : radiusKm;
  const distanceLabel = radiusKm == null ? t('filterBottomSheet.anyDistance') : t('filterBottomSheet.withinKm', { km: radiusKm });

  useEffect(() => {
    if (!visible) return;
    setPriceMin(initial?.priceMin ?? PRICE_LO);
    setPriceMax(initial?.priceMax ?? PRICE_HI);
    setCategory(initial?.category && initial.category !== 'More' ? initial.category : 'All');
    setCondition(initial?.condition && initial.condition !== 'All' ? initial.condition : 'All');
    setRadiusKm(initial?.radiusKm == null ? null : Number(initial.radiusKm));
    setSortBy(initial?.sortBy ?? defaultSort);
  }, [visible]);

  const reset = () => {
    setPriceMin(PRICE_LO);
    setPriceMax(PRICE_HI);
    setCategory('All');
    setCondition('All');
    setRadiusKm(null);
    setSortBy(defaultSort);
  };

  const apply = () => {
    const sortItem = sortOptions.find((s) => s.label === sortBy) || sortOptions[0];
    const km = radiusKm == null || radiusKm >= DISTANCE_MAX ? null : radiusKm;
    const filters = {
      priceMin,
      priceMax,
      category,
      condition,
      distance: km == null ? 'All Distances' : `Within ${km} km`,
      radiusKm: km,
      sortBy,
      sortKey: sortItem.key,
    };
    if (onApply) onApply(filters);
    else onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <Text style={styles.title}>{t('filterBottomSheet.title')}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Icon name="close" size={22} color={colors.text} />
            </Pressable>
          </View>
          <View style={styles.headerDivider} />

          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('filterBottomSheet.priceRange')}</Text>
              <Text style={styles.priceRangeText}>
                {formatPrice(priceMin)} - {formatPrice(priceMax)}
              </Text>
            </View>

            <RangeSlider
              min={PRICE_LO}
              max={PRICE_HI}
              valueMin={priceMin}
              valueMax={priceMax}
              onChange={(lo, hi) => {
                setPriceMin(lo);
                setPriceMax(hi);
              }}
            />
            <View style={styles.priceLabelsRow}>
              <Text style={styles.priceLabel}>{formatPrice(PRICE_LO)}</Text>
              <Text style={styles.priceLabel}>{formatPrice(PRICE_HI)}</Text>
            </View>

            <Text style={[styles.sectionTitle, styles.sectionSpacing]}>{t('filterBottomSheet.category')}</Text>
            <View style={styles.categoryGrid}>
              {(categoryOptions || []).map((item) => {
                const active = category === item.label;
                return (
                  <Pressable
                    key={item.label}
                    style={[styles.categoryChip, active && styles.categoryChipActive]}
                    onPress={() => setCategory(item.label)}
                  >
                    {item.imageUrl ? (
                      <Image source={{ uri: item.imageUrl }} style={styles.categoryIcon} />
                    ) : (
                      <Icon
                        name={item.icon || 'pricetag-outline'}
                        size={14}
                        color={active ? colors.onPrimary : colors.textSecondary}
                      />
                    )}
                    <Text
                      style={[styles.categoryLabel, active && styles.categoryLabelActive]}
                      numberOfLines={1}
                    >
                      {item.label === 'All' && !item.imageUrl ? t('filterBottomSheet.all') : item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {showCondition ? <Text style={[styles.sectionTitle, styles.sectionSpacing]}>{t('filterBottomSheet.condition')}</Text> : null}
            {showCondition ? (
            <View style={styles.conditionRow}>
              {(CONDITIONS || []).map((item) => {
                const active = condition === item;
                return (
                  <Pressable
                    key={item}
                    style={[styles.conditionPill, active && styles.conditionPillActive]}
                    onPress={() => setCondition(item)}
                  >
                    <Text
                      style={[styles.conditionText, active && styles.conditionTextActive]}
                    >
                      {item === 'All' ? t('filterBottomSheet.all') : conditionLabel(item)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            ) : null}

            <View style={[styles.sectionHeaderRow, styles.sectionSpacing]}>
              <Text style={styles.sectionTitle}>{t('filterBottomSheet.distance')}</Text>
              <Text style={styles.priceRangeText}>{distanceLabel}</Text>
            </View>
            <SingleSlider
              min={DISTANCE_MIN}
              max={DISTANCE_MAX}
              step={1}
              value={distanceValue}
              onChange={(km) => setRadiusKm(km >= DISTANCE_MAX ? null : km)}
            />
            <View style={styles.priceLabelsRow}>
              <Text style={styles.priceLabel}>{DISTANCE_MIN} km</Text>
              <Text style={styles.priceLabel}>{t('filterBottomSheet.any')}</Text>
            </View>
            <View style={styles.presetRow}>
              <Pressable
                style={[styles.conditionPill, radiusKm == null && styles.conditionPillActive]}
                onPress={() => setRadiusKm(null)}
              >
                <Text style={[styles.conditionText, radiusKm == null && styles.conditionTextActive]}>
                  {t('filterBottomSheet.any')}
                </Text>
              </Pressable>
              {DISTANCE_PRESETS.map((km) => {
                const active = radiusKm === km;
                return (
                  <Pressable
                    key={km}
                    style={[styles.conditionPill, active && styles.conditionPillActive]}
                    onPress={() => setRadiusKm(km)}
                  >
                    <Text style={[styles.conditionText, active && styles.conditionTextActive]}>
                      {km} km
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.sectionTitle, styles.sectionSpacing]}>{t('filterBottomSheet.sortBy')}</Text>
            <View style={styles.categoryGrid}>
              {sortOptions.map((item) => {
                const active = sortBy === item.label;
                return (
                  <Pressable
                    key={item.key}
                    style={[styles.conditionPill, active && styles.conditionPillActive]}
                    onPress={() => setSortBy(item.label)}
                  >
                    <Text style={[styles.conditionText, active && styles.conditionTextActive]}>
                      {sortLabel(item.key, item.label)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            <Pressable style={styles.resetBtn} onPress={reset}>
              <Text style={styles.resetText}>{t('filterBottomSheet.reset')}</Text>
            </Pressable>
            <Pressable style={styles.applyBtnWrap} onPress={apply}>
              <LinearGradient
                colors={colors.gradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.applyBtn}
              >
                <Text style={styles.applyText}>{t('filterBottomSheet.apply')}</Text>
              </LinearGradient>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
