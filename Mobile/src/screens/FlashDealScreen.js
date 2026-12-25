import { useCallback, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import { AlertModal, showErrorAlert } from '../components/AlertModal';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { formatPrice, thumbUrl } from '../utils/listing';
import { FLASH_ACCENT, FLASH_COLORS, clockLeft, durationLabel, formatWhen, useNow } from '../utils/flashDeal';

const PERCENTS = [10, 15, 20, 25, 30, 40, 50];
const DURATIONS = [60, 120, 180, 360, 720, 1440];
const STARTS = ['now', 'in1h', 'in3h', 'evening', 'tomorrow'];
const ERROR_KEYS = { OVERLAP: 'flashDeal.errOverlap', GROUP_BUY: 'flashDeal.errGroupBuy', HAS_VARIANTS: 'flashDeal.errVariants', NOT_ACTIVE: 'flashDeal.errNotActive' };

function startDate(key) {
  const now = new Date();
  if (key === 'in1h') return new Date(now.getTime() + 60 * 60 * 1000);
  if (key === 'in3h') return new Date(now.getTime() + 3 * 60 * 60 * 1000);
  if (key === 'evening') {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    return d;
  }
  if (key === 'tomorrow') return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10, 0, 0);
  return now;
}

function Chips({ options, value, onChange, render, styles }) {
  return (
    <View style={styles.chips}>
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable key={String(option)} onPress={() => onChange(option)} style={[styles.chip, selected && styles.chipOn]}>
            <Text style={[styles.chipText, selected && styles.chipTextOn]}>{render(option)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function FlashDealScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const listingId = route?.params?.listingId;

  const [listing, setListing] = useState(null);
  const [deals, setDeals] = useState({ isOwner: false, active: null, upcoming: [], past: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const [mode, setMode] = useState('percent');
  const [percent, setPercent] = useState(20);
  const [fixedPrice, setFixedPrice] = useState('');
  const [start, setStart] = useState('now');
  const [duration, setDuration] = useState(120);

  const load = useCallback(async () => {
    if (!listingId) return;
    const [dealRes, listingRes] = await Promise.all([api.getFlashDealsForListing(listingId), api.getListing(listingId)]);
    if (dealRes.data) setDeals({ isOwner: false, active: null, upcoming: [], past: [], ...dealRes.data });
    if (listingRes.data?.listing) setListing(listingRes.data.listing);
    setLoading(false);
  }, [listingId]);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, 30 * 1000);
      return () => clearInterval(timer);
    }, [load])
  );

  const active = deals.active;
  const now = useNow(1000, Boolean(active));
  const basePrice = Number(active?.originalPrice || listing?.flashDeal?.originalPrice || listing?.price) || 0;
  const previewPrice = useMemo(() => {
    if (mode === 'fixed') return Math.round(Number(fixedPrice)) || 0;
    return Math.max(1, Math.round(basePrice * (1 - percent / 100)));
  }, [mode, fixedPrice, basePrice, percent]);
  const previewPercent = basePrice > 0 ? Math.round((1 - previewPrice / basePrice) * 100) : 0;
  const fixedInvalid = mode === 'fixed' && (!(previewPrice > 0) || previewPrice >= basePrice);
  const startsAt = startDate(start);
  const endsAt = new Date(startsAt.getTime() + duration * 60 * 1000);
  const blockedReason = !listing
    ? ''
    : listing.status !== 'active'
      ? t('flashDeal.errNotActive')
      : listing.hasVariants
        ? t('flashDeal.errVariants')
        : listing.groupBuy?.status === 'forming' || listing.groupBuy?.status === 'locked'
          ? t('flashDeal.errGroupBuy')
          : '';

  const runAction = async (fn, success) => {
    setBusy(true);
    const { data, error } = await fn();
    setBusy(false);
    if (error) {
      const key = ERROR_KEYS[data?.code];
      setAlertConfig(showErrorAlert({ title: t('flashDeal.errorTitle'), message: key ? t(key) : data?.message || error }));
      load();
      return;
    }
    await load();
    if (success) setAlertConfig(success(data?.flashDeal));
  };

  const create = () => {
    const payload = { listingId, durationMinutes: duration, startsAt: start === 'now' ? undefined : startsAt.toISOString() };
    if (mode === 'fixed') Object.assign(payload, { discountType: 'fixed', dealPrice: previewPrice });
    else Object.assign(payload, { discountType: 'percent', discountPercent: percent });
    return runAction(
      () => api.createFlashDeal(payload),
      (deal) => ({
        type: 'success',
        title: deal?.status === 'active' ? t('flashDeal.liveTitle') : t('flashDeal.scheduledTitle'),
        message: deal?.status === 'active'
          ? t('flashDeal.liveMsg', { price: formatPrice(deal.dealPrice), time: formatWhen(deal.endsAt, t) })
          : t('flashDeal.scheduledMsg', { time: formatWhen(deal?.startsAt, t) }),
        primaryButton: { text: t('flashDeal.ok') },
      })
    );
  };

  const cancel = (deal) =>
    setAlertConfig({
      type: 'warning',
      title: deal.status === 'active' ? t('flashDeal.endNowTitle') : t('flashDeal.cancelTitle'),
      message: deal.status === 'active'
        ? t('flashDeal.endNowMsg', { price: formatPrice(deal.originalPrice) })
        : t('flashDeal.cancelMsg', { time: formatWhen(deal.startsAt, t) }),
      primaryButton: { text: deal.status === 'active' ? t('flashDeal.endNow') : t('flashDeal.cancelDeal'), onPress: () => runAction(() => api.cancelFlashDeal(deal.id)) },
      secondaryButton: { text: t('flashDeal.keep') },
    });

  const photo = listing?.photos?.[0] || '';
  const pastLabel = (deal) => {
    if (deal.status === 'cancelled') return t('flashDeal.pastCancelled');
    if (deal.endReason && deal.endReason !== 'time' && !deal.activatedAt) return t('flashDeal.pastSkipped');
    return t('flashDeal.pastSold', { count: deal.unitsSold, revenue: formatPrice(deal.revenue) });
  };

  const renderHero = () => (
    <View style={styles.hero}>
      {photo ? (
        <Image source={{ uri: thumbUrl(photo, 900) }} style={styles.heroImg} resizeMode="cover" />
      ) : (
        <LinearGradient colors={FLASH_COLORS} style={styles.heroImg} />
      )}
      <LinearGradient colors={['rgba(0,0,0,0.5)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.78)']} style={styles.heroScrim} />
      <View style={[styles.heroNav, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} style={styles.heroBtn} hitSlop={10}>
          <Icon name="chevron-back" size={22} color="#FFFFFF" />
        </Pressable>
      </View>
      <View style={styles.heroBottom}>
        <LinearGradient colors={FLASH_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.heroPill}>
          <Icon name="flash" size={12} color="#FFFFFF" />
          <Text style={styles.heroPillText}>{active ? t('flashDeal.liveNow') : t('flashDeal.badge')}</Text>
        </LinearGradient>
        <Text style={styles.heroTitle} numberOfLines={2}>{listing?.title || ''}</Text>
      </View>
    </View>
  );

  const renderActive = () => (
    <LinearGradient colors={FLASH_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.liveCard}>
      <View style={styles.liveTop}>
        <View style={styles.liveDiscount}>
          <Text style={styles.liveDiscountText}>-{active.discountPercent}%</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.liveDeal}>{formatPrice(active.dealPrice)}</Text>
          <Text style={styles.liveOld}>{formatPrice(active.originalPrice)}</Text>
        </View>
      </View>
      <Text style={styles.liveLabel}>{t('flashDeal.endsIn')}</Text>
      <Text style={styles.liveClock}>{clockLeft(active.endsAt, now)}</Text>
      <Text style={styles.liveMeta}>
        {t('flashDeal.liveMeta', { time: formatWhen(active.endsAt, t), count: active.alertedCount })}
      </Text>
      {deals.isOwner ? (
        <Pressable disabled={busy} onPress={() => cancel(active)} style={styles.liveEnd}>
          <Icon name="stop-circle-outline" size={16} color="#FFFFFF" />
          <Text style={styles.liveEndText}>{t('flashDeal.endNow')}</Text>
        </Pressable>
      ) : null}
    </LinearGradient>
  );

  const renderForm = () => (
    <View style={styles.card}>
      <Text style={styles.formTitle}>{active ? t('flashDeal.scheduleNext') : t('flashDeal.createTitle')}</Text>
      <Text style={styles.muted}>{t('flashDeal.createHint')}</Text>

      <View style={styles.segment}>
        {['percent', 'fixed'].map((key) => (
          <Pressable key={key} onPress={() => setMode(key)} style={[styles.segmentBtn, mode === key && styles.segmentOn]}>
            <Text style={[styles.segmentText, mode === key && styles.segmentTextOn]}>
              {key === 'percent' ? t('flashDeal.modePercent') : t('flashDeal.modeFixed')}
            </Text>
          </Pressable>
        ))}
      </View>

      {mode === 'fixed' ? (
        <TextInput
          value={fixedPrice}
          onChangeText={(text) => setFixedPrice(text.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          placeholder={t('flashDeal.fixedPlaceholder', { price: formatPrice(basePrice) })}
          placeholderTextColor={colors.textMuted}
          style={styles.input}
          maxLength={9}
        />
      ) : (
        <>
          <Text style={styles.sectionLabel}>{t('flashDeal.discount')}</Text>
          <Chips options={PERCENTS} value={percent} onChange={setPercent} render={(v) => `${v}%`} styles={styles} />
        </>
      )}

      <Text style={styles.sectionLabel}>{t('flashDeal.startsLabel')}</Text>
      <Chips options={active ? STARTS.slice(1) : STARTS} value={active && start === 'now' ? null : start} onChange={setStart} render={(v) => t(`flashDeal.start_${v}`)} styles={styles} />

      <Text style={styles.sectionLabel}>{t('flashDeal.durationLabel')}</Text>
      <Chips options={DURATIONS} value={duration} onChange={setDuration} render={(v) => durationLabel(v, t)} styles={styles} />

      <View style={styles.preview}>
        <View style={{ flex: 1 }}>
          <Text style={styles.priceLabel}>{t('flashDeal.dealPrice')}</Text>
          <View style={styles.previewLine}>
            <Text style={styles.previewPrice}>{previewPrice > 0 ? formatPrice(previewPrice) : '—'}</Text>
            <Text style={styles.oldPrice}>{formatPrice(basePrice)}</Text>
          </View>
          <Text style={styles.previewWhen}>
            {t('flashDeal.runsFromTo', { from: start === 'now' ? t('flashDeal.start_now') : formatWhen(startsAt, t), to: formatWhen(endsAt, t) })}
          </Text>
        </View>
        {previewPercent > 0 && !fixedInvalid ? (
          <LinearGradient colors={FLASH_COLORS} style={styles.previewBadge}>
            <Text style={styles.previewBadgeText}>-{previewPercent}%</Text>
          </LinearGradient>
        ) : null}
      </View>
      {fixedInvalid && fixedPrice ? <Text style={styles.errorText}>{t('flashDeal.fixedInvalid')}</Text> : null}
      {blockedReason ? <Text style={styles.errorText}>{blockedReason}</Text> : null}

      {(() => {
        const disabled = busy || fixedInvalid || Boolean(blockedReason) || (active && start === 'now');
        return (
          <Pressable disabled={disabled} onPress={create} style={({ pressed }) => [pressed && { opacity: 0.9 }, disabled && { opacity: 0.45 }]}>
            <LinearGradient colors={FLASH_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
              <Icon name="flash" size={18} color="#FFFFFF" />
              <Text style={styles.primaryText}>{start === 'now' && !active ? t('flashDeal.startNowBtn') : t('flashDeal.scheduleBtn')}</Text>
            </LinearGradient>
          </Pressable>
        );
      })()}
      <Text style={styles.footnote}>{t('flashDeal.footnote')}</Text>
    </View>
  );

  const renderUpcoming = () =>
    deals.upcoming.length ? (
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>{t('flashDeal.upcoming', { count: deals.upcoming.length })}</Text>
        {deals.upcoming.map((deal) => (
          <View key={deal.id} style={styles.dealRow}>
            <View style={styles.dealBadge}>
              <Text style={styles.dealBadgeText}>-{deal.discountPercent}%</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.dealRowTitle}>{formatPrice(deal.dealPrice)}</Text>
              <Text style={styles.dealRowSub} numberOfLines={1}>
                {formatWhen(deal.startsAt, t)} · {durationLabel(Math.round((new Date(deal.endsAt) - new Date(deal.startsAt)) / 60000), t)}
              </Text>
            </View>
            <Pressable disabled={busy} onPress={() => cancel(deal)} hitSlop={8} style={styles.rowCancel}>
              <Text style={styles.rowCancelText}>{t('flashDeal.cancelDeal')}</Text>
            </Pressable>
          </View>
        ))}
      </View>
    ) : null;

  const renderPast = () =>
    deals.past.length ? (
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>{t('flashDeal.history')}</Text>
        {deals.past.map((deal) => (
          <View key={deal.id} style={styles.dealRow}>
            <Icon
              name={deal.status === 'cancelled' ? 'close-circle-outline' : deal.unitsSold ? 'checkmark-circle' : 'time-outline'}
              size={18}
              color={deal.unitsSold ? colors.success : colors.textMuted}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.dealRowTitle}>
                {formatPrice(deal.dealPrice)} · -{deal.discountPercent}%
              </Text>
              <Text style={styles.dealRowSub} numberOfLines={1}>
                {formatWhen(deal.startsAt, t)} · {pastLabel(deal)}
              </Text>
            </View>
          </View>
        ))}
      </View>
    ) : null;

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="light" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
        {renderHero()}
        {!loading ? (
          <View style={styles.body}>
            {active ? renderActive() : null}
            {deals.isOwner ? (
              <>
                {renderForm()}
                {renderUpcoming()}
                {renderPast()}
              </>
            ) : !active ? (
              <View style={styles.card}>
                <Text style={styles.muted}>{t('flashDeal.noneLive')}</Text>
              </View>
            ) : null}
            {!deals.isOwner ? (
              <Pressable onPress={() => navigation.navigate(ROUTES.ITEM_DETAIL, { listingId })} style={styles.linkBtn}>
                <Text style={styles.linkText}>{t('flashDeal.viewItem')}</Text>
                <Icon name="chevron-forward" size={14} color={FLASH_ACCENT} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      <AlertModal visible={!!alertConfig} onClose={() => setAlertConfig(null)} {...(alertConfig || {})} />
      {loading ? <ScreenSkeleton /> : null}
      {busy ? <ScreenLoader overlay label={t('flashDeal.working')} /> : null}
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  hero: { height: 250, width: '100%' },
  heroImg: { width: '100%', height: '100%' },
  heroScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  heroNav: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', paddingHorizontal: 14 },
  heroBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  heroBottom: { position: 'absolute', left: 16, right: 16, bottom: 30, gap: 8 },
  heroPill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  heroPillText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900', letterSpacing: 0.3 },
  heroTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  body: { marginTop: -18, paddingHorizontal: 14, gap: 12 },
  card: { padding: 16, gap: 10, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  liveCard: { padding: 18, borderRadius: 22, gap: 4 },
  liveTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  liveDiscount: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  liveDiscountText: { fontSize: 22, fontWeight: '900', color: '#DC2626', letterSpacing: -0.6 },
  liveDeal: { fontSize: 28, fontWeight: '900', color: '#FFFFFF' },
  liveOld: { fontSize: 15, fontWeight: '700', color: 'rgba(255,255,255,0.8)', textDecorationLine: 'line-through' },
  liveLabel: { fontSize: 11.5, fontWeight: '800', color: 'rgba(255,255,255,0.85)', textAlign: 'center' },
  liveClock: { fontSize: 40, fontWeight: '900', color: '#FFFFFF', textAlign: 'center', fontVariant: ['tabular-nums'], letterSpacing: 1 },
  liveMeta: { fontSize: 12, fontWeight: '600', color: 'rgba(255,255,255,0.9)', textAlign: 'center' },
  liveEnd: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10, paddingVertical: 11, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.22)' },
  liveEndText: { fontSize: 14, fontWeight: '900', color: '#FFFFFF' },
  formTitle: { fontSize: 17, fontWeight: '900', color: colors.text },
  muted: { fontSize: 12.5, lineHeight: 18, color: colors.textMuted },
  sectionLabel: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  segment: { flexDirection: 'row', padding: 4, borderRadius: 12, backgroundColor: colors.background },
  segmentBtn: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9 },
  segmentOn: { backgroundColor: FLASH_ACCENT },
  segmentText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  segmentTextOn: { color: '#FFFFFF' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: FLASH_ACCENT, backgroundColor: `${FLASH_ACCENT}18` },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  chipTextOn: { color: FLASH_ACCENT },
  input: { paddingHorizontal: 12, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, color: colors.text, fontSize: 15 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: `${FLASH_ACCENT}0F` },
  priceLabel: { fontSize: 11.5, fontWeight: '700', color: colors.textMuted },
  previewLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  previewPrice: { fontSize: 22, fontWeight: '900', color: '#DC2626' },
  oldPrice: { fontSize: 14, fontWeight: '700', color: colors.textMuted, textDecorationLine: 'line-through' },
  previewWhen: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginTop: 2 },
  previewBadge: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12 },
  previewBadgeText: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  errorText: { fontSize: 12, fontWeight: '700', color: colors.error },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, borderRadius: 16 },
  primaryText: { fontSize: 15, fontWeight: '900', color: '#FFFFFF' },
  footnote: { fontSize: 11.5, lineHeight: 16, color: colors.textMuted, textAlign: 'center' },
  dealRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border },
  dealBadge: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, backgroundColor: `${FLASH_ACCENT}18` },
  dealBadgeText: { fontSize: 13, fontWeight: '900', color: FLASH_ACCENT },
  dealRowTitle: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  dealRowSub: { fontSize: 11.5, color: colors.textSecondary, marginTop: 1 },
  rowCancel: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: `${colors.error}55` },
  rowCancelText: { fontSize: 12, fontWeight: '800', color: colors.error },
  linkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 12 },
  linkText: { fontSize: 13.5, fontWeight: '800', color: FLASH_ACCENT },
});
