import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import { AlertModal, showErrorAlert } from '../components/AlertModal';
import { GROUP_BUY_COLORS } from '../components/GroupBuyBanner';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { useAuth } from '../context/AuthContext';
import { useRequireLogin } from '../components/LoginPrompt';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { formatPrice, resolveMediaUrl, thumbUrl } from '../utils/listing';
import { countdownParts } from '../utils/groupBuy';

const ACCENT = '#7C3AED';
const DURATIONS = [24, 48, 72];
const SELLER_PERCENTS = [5, 10, 15, 20, 25];
const BUYER_PERCENTS = [5, 10, 15, 20];
const MAX_AVATARS = 7;

function Stepper({ value, min, max, onChange, styles, colors }) {
  return (
    <View style={styles.stepper}>
      <Pressable disabled={value <= min} onPress={() => onChange(value - 1)} style={[styles.stepBtn, value <= min && { opacity: 0.35 }]} hitSlop={6}>
        <Icon name="remove" size={18} color={colors.text} />
      </Pressable>
      <Text style={styles.stepValue}>{value}</Text>
      <Pressable disabled={value >= max} onPress={() => onChange(value + 1)} style={[styles.stepBtn, value >= max && { opacity: 0.35 }]} hitSlop={6}>
        <Icon name="add" size={18} color={colors.text} />
      </Pressable>
    </View>
  );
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

function Countdown({ endsAt, styles, t }) {
  const [parts, setParts] = useState(() => countdownParts(endsAt));
  useEffect(() => {
    setParts(countdownParts(endsAt));
    const timer = setInterval(() => setParts(countdownParts(endsAt)), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  const cells = [
    [parts.hours, t('groupBuy.hrs')],
    [parts.minutes, t('groupBuy.min')],
    [parts.seconds, t('groupBuy.sec')],
  ];
  return (
    <View style={styles.clock}>
      {cells.map(([value, label], index) => (
        <View key={label} style={styles.clockGroup}>
          {index > 0 ? <Text style={styles.clockColon}>:</Text> : null}
          <View style={styles.clockCell}>
            <Text style={styles.clockValue}>{value}</Text>
            <Text style={styles.clockLabel}>{label}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

export default function GroupBuyScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const requireLogin = useRequireLogin();
  const listingId = route?.params?.listingId;
  const groupBuyId = route?.params?.groupBuyId;

  const [groupBuy, setGroupBuy] = useState(null);
  const [listing, setListing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const [qty, setQty] = useState(1);
  const [target, setTarget] = useState(3);
  const [hours, setHours] = useState(24);
  const [mode, setMode] = useState('percent');
  const [percent, setPercent] = useState(10);
  const [fixedPrice, setFixedPrice] = useState('');

  const load = useCallback(async () => {
    const [gbRes, listingRes] = await Promise.all([
      groupBuyId ? api.getGroupBuy(groupBuyId) : listingId ? api.getGroupBuyForListing(listingId) : Promise.resolve({ data: null }),
      listingId ? api.getListing(listingId) : Promise.resolve({ data: null }),
    ]);
    let gb = gbRes.data?.groupBuy || null;
    // A notification can point at an old group buy; show the current one for the item instead.
    if (gb && groupBuyId && listingId && gb.status !== 'forming' && gb.status !== 'locked') {
      const latest = await api.getGroupBuyForListing(listingId);
      gb = latest.data?.groupBuy || gb;
    }
    setGroupBuy(gb);
    if (listingRes.data?.listing) setListing(listingRes.data.listing);
    setLoading(false);
  }, [groupBuyId, listingId]);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, 20 * 1000);
      return () => clearInterval(timer);
    }, [load])
  );

  const sellerId = String(listing?.seller?._id || listing?.seller?.id || listing?.sellerId || groupBuy?.sellerId || '');
  const isOwner = Boolean(user?.id && sellerId && String(user.id) === sellerId);
  const price = Number(listing?.price) || Number(groupBuy?.originalPrice) || 0;
  const previewPrice = useMemo(() => {
    if (mode === 'fixed' && isOwner) return Math.round(Number(fixedPrice)) || 0;
    return Math.max(1, Math.round(price * (1 - percent / 100)));
  }, [mode, isOwner, fixedPrice, price, percent]);

  const photo = groupBuy?.listing?.photo || listing?.photos?.[0] || '';
  const title = groupBuy?.listing?.title || listing?.title || '';
  const showing = groupBuy;
  const canStart = !groupBuy || groupBuy.status === 'expired' || groupBuy.status === 'cancelled';

  const runAction = async (fn, success) => {
    setBusy(true);
    const { data, error } = await fn();
    setBusy(false);
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('groupBuy.errorTitle'), message: data?.message || error }));
      load();
      return;
    }
    if (data?.groupBuy) setGroupBuy(data.groupBuy);
    if (success) setAlertConfig(success(data?.groupBuy));
  };

  const join = () =>
    requireLogin('chat', () =>
      runAction(
        () => api.joinGroupBuy(groupBuy.id, qty),
        (gb) =>
          gb?.status === 'locked'
            ? { type: 'success', title: t('groupBuy.lockedTitle'), message: t('groupBuy.lockedMsg', { price: formatPrice(gb.groupPrice) }), primaryButton: { text: t('groupBuy.ok') } }
            : { type: 'success', title: t('groupBuy.joinedTitle'), message: t('groupBuy.joinedMsg', { count: gb?.remainingQty || 0 }), primaryButton: { text: t('groupBuy.ok') } }
      )
    );

  const leave = () =>
    setAlertConfig({
      type: 'warning',
      title: t('groupBuy.leaveTitle'),
      message: t('groupBuy.leaveMsg'),
      primaryButton: { text: t('groupBuy.leave'), onPress: () => runAction(() => api.leaveGroupBuy(groupBuy.id)) },
      secondaryButton: { text: t('groupBuy.stay') },
    });

  const cancel = () =>
    setAlertConfig({
      type: 'warning',
      title: t('groupBuy.cancelTitle'),
      message: t('groupBuy.cancelMsg', { count: groupBuy?.participantCount || 0 }),
      primaryButton: { text: t('groupBuy.cancelConfirm'), onPress: () => runAction(() => api.cancelGroupBuy(groupBuy.id)) },
      secondaryButton: { text: t('groupBuy.keep') },
    });

  const start = () =>
    requireLogin('chat', () => {
      const payload = { listingId, targetQty: target, hours };
      if (isOwner && mode === 'fixed') Object.assign(payload, { discountType: 'fixed', groupPrice: previewPrice });
      else Object.assign(payload, { discountType: 'percent', discountPercent: percent });
      return runAction(
        () => api.createGroupBuy(payload),
        () => ({
          type: 'success',
          title: t('groupBuy.startedTitle'),
          message: isOwner ? t('groupBuy.startedSellerMsg') : t('groupBuy.startedBuyerMsg'),
          primaryButton: { text: t('groupBuy.ok') },
        })
      );
    });

  const share = () => {
    if (!groupBuy) return;
    Share.share({ message: t('groupBuy.shareMsg', { title, price: formatPrice(groupBuy.groupPrice), count: groupBuy.remainingQty }) }).catch(() => {});
  };

  const fixedInvalid = isOwner && mode === 'fixed' && (!(previewPrice > 0) || previewPrice >= price);
  const statusMeta = {
    forming: { icon: 'flame', label: t('groupBuy.statusForming') },
    locked: { icon: 'lock-closed', label: t('groupBuy.statusLocked') },
    expired: { icon: 'time-outline', label: t('groupBuy.statusExpired') },
    cancelled: { icon: 'close-circle-outline', label: t('groupBuy.statusCancelled') },
  };

  const renderHero = () => (
    <View style={styles.hero}>
      {photo ? (
        <Image source={{ uri: thumbUrl(photo, 900) }} style={styles.heroImg} resizeMode="cover" />
      ) : (
        <LinearGradient colors={GROUP_BUY_COLORS} style={styles.heroImg} />
      )}
      <LinearGradient colors={['rgba(0,0,0,0.5)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.75)']} style={styles.heroScrim} />
      <View style={[styles.heroNav, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} style={styles.heroBtn} hitSlop={10}>
          <Icon name="chevron-back" size={22} color="#FFFFFF" />
        </Pressable>
        {showing?.status === 'forming' ? (
          <Pressable onPress={share} style={styles.heroBtn} hitSlop={10} accessibilityLabel={t('groupBuy.share')}>
            <Icon name="share-social-outline" size={19} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.heroBottom}>
        <View style={styles.heroPill}>
          <Icon name={showing ? statusMeta[showing.status]?.icon || 'people' : 'people'} size={12} color="#FFFFFF" />
          <Text style={styles.heroPillText}>{showing ? statusMeta[showing.status]?.label : t('groupBuy.badge')}</Text>
        </View>
        <Text style={styles.heroTitle} numberOfLines={2}>{title}</Text>
      </View>
    </View>
  );

  const renderLive = (gb) => {
    const pct = Math.round(Math.min(1, gb.joinedCount / Math.max(1, gb.targetQty)) * 100);
    const shown = gb.participants.slice(0, MAX_AVATARS);
    const extra = gb.participantCount - shown.length;
    const forming = gb.status === 'forming';
    return (
      <>
        <View style={styles.card}>
          <View style={styles.priceRow}>
            <View>
              <Text style={styles.priceLabel}>{t('groupBuy.groupPrice')}</Text>
              <Text style={styles.groupPrice}>{formatPrice(gb.groupPrice)}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.priceLabel}>{t('groupBuy.originalPrice')}</Text>
              <Text style={styles.oldPrice}>{formatPrice(gb.originalPrice)}</Text>
            </View>
          </View>
          <View style={styles.savePill}>
            <Icon name="pricetag" size={12} color={colors.success} />
            <Text style={styles.saveText}>
              {t('groupBuy.youSave', { amount: formatPrice(gb.originalPrice - gb.groupPrice), pct: gb.discountPercent })}
            </Text>
          </View>

          <View style={styles.progressHead}>
            <Text style={styles.progressTitle}>{t('groupBuy.joinedOf', { joined: gb.joinedCount, target: gb.targetQty })}</Text>
            <Text style={styles.progressPct}>{pct}%</Text>
          </View>
          <View style={styles.track}>
            <LinearGradient colors={GROUP_BUY_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${Math.max(3, pct)}%` }]} />
          </View>
          <Text style={styles.progressSub}>
            {forming
              ? t('groupBuy.moreNeeded', { count: gb.remainingQty })
              : gb.status === 'locked'
                ? t('groupBuy.targetReached')
                : t('groupBuy.closedSub')}
          </Text>
        </View>

        {forming ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>{t('groupBuy.endsIn')}</Text>
            <Countdown endsAt={gb.endsAt} styles={styles} t={t} />
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.peopleHead}>
            <Text style={styles.sectionLabel}>{t('groupBuy.participants', { count: gb.participantCount })}</Text>
            {gb.initiator === 'buyer' ? <Text style={styles.startedBy}>{t('groupBuy.buyerStarted')}</Text> : null}
          </View>
          {gb.participantCount ? (
            <>
              <View style={styles.avatars}>
                {shown.map((p, index) => (
                  <View key={`${p.id}-${index}`} style={[styles.avatar, index > 0 && { marginLeft: -10 }]}>
                    {p.avatarUrl ? (
                      <Image source={{ uri: resolveMediaUrl(p.avatarUrl) }} style={styles.avatarImg} />
                    ) : (
                      <Text style={styles.avatarInitial}>{(p.name || '?').trim().charAt(0).toUpperCase()}</Text>
                    )}
                  </View>
                ))}
                {extra > 0 ? (
                  <View style={[styles.avatar, styles.avatarMore, { marginLeft: -10 }]}>
                    <Text style={styles.avatarMoreText}>+{extra}</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.names}>
                {shown.map((p, index) => (
                  <Text key={`${p.id}-n-${index}`} style={styles.nameText} numberOfLines={1}>
                    {p.id === String(user?.id) ? t('groupBuy.you') : p.name || t('groupBuy.buyer')}
                    {p.qty > 1 ? ` ×${p.qty}` : ''}
                  </Text>
                ))}
              </View>
            </>
          ) : (
            <Text style={styles.muted}>{t('groupBuy.beFirst')}</Text>
          )}
        </View>

        <View style={styles.note}>
          <Icon name="shield-checkmark-outline" size={16} color={ACCENT} />
          <Text style={styles.noteText}>{t('groupBuy.noPaymentNote')}</Text>
        </View>

        {forming && !gb.isSeller && !gb.joined ? (
          <View style={styles.card}>
            <View style={styles.joinRow}>
              <Text style={styles.sectionLabel}>{t('groupBuy.howMany')}</Text>
              <Stepper value={qty} min={1} max={5} onChange={setQty} styles={styles} colors={colors} />
            </View>
            <Pressable disabled={busy} onPress={join} style={({ pressed }) => [pressed && { opacity: 0.9 }]}>
              <LinearGradient colors={GROUP_BUY_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
                <Icon name="people" size={18} color="#FFFFFF" />
                <Text style={styles.primaryText}>{t('groupBuy.joinFor', { price: formatPrice(gb.groupPrice * qty) })}</Text>
              </LinearGradient>
            </Pressable>
          </View>
        ) : null}

        {forming && gb.joined ? (
          <View style={styles.joinedCard}>
            <Icon name="checkmark-circle" size={20} color={colors.success} />
            <Text style={styles.joinedText}>{t('groupBuy.youreIn', { count: gb.myQty })}</Text>
            <Pressable disabled={busy} onPress={leave} hitSlop={8}>
              <Text style={styles.leaveText}>{t('groupBuy.leave')}</Text>
            </Pressable>
          </View>
        ) : null}

        {forming && gb.isSeller ? (
          <Pressable disabled={busy} onPress={cancel} style={styles.dangerBtn}>
            <Icon name="close-circle-outline" size={18} color={colors.error} />
            <Text style={styles.dangerText}>{t('groupBuy.cancelGroupBuy')}</Text>
          </Pressable>
        ) : null}

        {gb.status === 'locked' && (gb.joined || gb.isSeller) ? (
          <Pressable onPress={() => navigation.navigate(ROUTES.ITEM_DETAIL, { listingId: gb.listingId })} style={({ pressed }) => [pressed && { opacity: 0.9 }]}>
            <LinearGradient colors={GROUP_BUY_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
              <Icon name="chatbubble-ellipses-outline" size={18} color="#FFFFFF" />
              <Text style={styles.primaryText}>{gb.isSeller ? t('groupBuy.openListing') : t('groupBuy.chatToPay')}</Text>
            </LinearGradient>
          </Pressable>
        ) : null}
      </>
    );
  };

  const renderStart = () => (
    <>
      {groupBuy && (groupBuy.status === 'expired' || groupBuy.status === 'cancelled') ? (
        <View style={styles.note}>
          <Icon name="information-circle-outline" size={16} color={ACCENT} />
          <Text style={styles.noteText}>{groupBuy.status === 'expired' ? t('groupBuy.lastExpired') : t('groupBuy.lastCancelled')}</Text>
        </View>
      ) : null}
      <View style={styles.card}>
        <Text style={styles.formTitle}>{isOwner ? t('groupBuy.enableTitle') : t('groupBuy.startTitle')}</Text>
        <Text style={styles.muted}>{isOwner ? t('groupBuy.enableHint') : t('groupBuy.startHint')}</Text>

        <View style={styles.joinRow}>
          <Text style={styles.sectionLabel}>{t('groupBuy.targetQty')}</Text>
          <Stepper value={target} min={2} max={isOwner ? 100 : 20} onChange={setTarget} styles={styles} colors={colors} />
        </View>

        {isOwner ? (
          <View style={styles.segment}>
            {['percent', 'fixed'].map((key) => (
              <Pressable key={key} onPress={() => setMode(key)} style={[styles.segmentBtn, mode === key && styles.segmentOn]}>
                <Text style={[styles.segmentText, mode === key && styles.segmentTextOn]}>
                  {key === 'percent' ? t('groupBuy.modePercent') : t('groupBuy.modeFixed')}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {isOwner && mode === 'fixed' ? (
          <TextInput
            value={fixedPrice}
            onChangeText={(text) => setFixedPrice(text.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            placeholder={t('groupBuy.fixedPlaceholder', { price: formatPrice(price) })}
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            maxLength={9}
          />
        ) : (
          <>
            <Text style={styles.sectionLabel}>{isOwner ? t('groupBuy.discount') : t('groupBuy.proposeDiscount')}</Text>
            <Chips options={isOwner ? SELLER_PERCENTS : BUYER_PERCENTS} value={percent} onChange={setPercent} render={(v) => `${v}%`} styles={styles} />
          </>
        )}

        <Text style={styles.sectionLabel}>{t('groupBuy.timeLimit')}</Text>
        <Chips options={DURATIONS} value={hours} onChange={setHours} render={(v) => t('groupBuy.hoursChip', { count: v })} styles={styles} />

        <View style={styles.preview}>
          <View>
            <Text style={styles.priceLabel}>{t('groupBuy.groupPrice')}</Text>
            <Text style={styles.previewPrice}>{previewPrice > 0 ? formatPrice(previewPrice) : '—'}</Text>
          </View>
          <Text style={styles.oldPrice}>{formatPrice(price)}</Text>
        </View>
        {fixedInvalid && fixedPrice ? <Text style={styles.errorText}>{t('groupBuy.fixedInvalid')}</Text> : null}

        <Pressable disabled={busy || fixedInvalid || listing?.status !== 'active'} onPress={start} style={({ pressed }) => [pressed && { opacity: 0.9 }, (fixedInvalid || listing?.status !== 'active') && { opacity: 0.45 }]}>
          <LinearGradient colors={GROUP_BUY_COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryBtn}>
            <Icon name="rocket-outline" size={18} color="#FFFFFF" />
            <Text style={styles.primaryText}>{isOwner ? t('groupBuy.enableBtn') : t('groupBuy.startBtn')}</Text>
          </LinearGradient>
        </Pressable>
        <Text style={styles.footnote}>{isOwner ? t('groupBuy.sellerFootnote') : t('groupBuy.buyerFootnote')}</Text>
      </View>
    </>
  );

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="light" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
        {renderHero()}
        <View style={styles.body}>{!loading && (canStart ? renderStart() : renderLive(groupBuy))}</View>
      </ScrollView>
      <AlertModal visible={!!alertConfig} onClose={() => setAlertConfig(null)} {...(alertConfig || {})} />
      {loading ? <ScreenSkeleton /> : null}
      {busy ? <ScreenLoader overlay label={t('groupBuy.working')} /> : null}
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  hero: { height: 270, width: '100%' },
  heroImg: { width: '100%', height: '100%' },
  heroScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  heroNav: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 14 },
  heroBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  heroBottom: { position: 'absolute', left: 16, right: 16, bottom: 30, gap: 8 },
  heroPill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: ACCENT },
  heroPillText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900', letterSpacing: 0.3 },
  heroTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  body: { marginTop: -18, paddingHorizontal: 14, gap: 12 },
  card: { padding: 16, gap: 10, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  priceLabel: { fontSize: 11.5, fontWeight: '700', color: colors.textMuted },
  groupPrice: { fontSize: 28, fontWeight: '900', color: ACCENT },
  oldPrice: { fontSize: 15, fontWeight: '700', color: colors.textMuted, textDecorationLine: 'line-through' },
  savePill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: `${colors.success}18` },
  saveText: { fontSize: 12, fontWeight: '800', color: colors.success },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  progressTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  progressPct: { fontSize: 14, fontWeight: '900', color: ACCENT },
  track: { height: 10, borderRadius: 5, backgroundColor: `${ACCENT}1F`, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5 },
  progressSub: { fontSize: 12.5, color: colors.textSecondary, fontWeight: '600' },
  sectionLabel: { fontSize: 13.5, fontWeight: '800', color: colors.text },
  clock: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  clockGroup: { flexDirection: 'row', alignItems: 'center' },
  clockColon: { fontSize: 24, fontWeight: '900', color: ACCENT, marginHorizontal: 6, marginBottom: 14 },
  clockCell: { minWidth: 64, alignItems: 'center', paddingVertical: 10, borderRadius: 14, backgroundColor: `${ACCENT}12` },
  clockValue: { fontSize: 26, fontWeight: '900', color: colors.text, fontVariant: ['tabular-nums'] },
  clockLabel: { fontSize: 10.5, fontWeight: '700', color: colors.textMuted, marginTop: 2 },
  peopleHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  startedBy: { fontSize: 11.5, fontWeight: '700', color: ACCENT },
  avatars: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: `${ACCENT}26`, borderWidth: 2, borderColor: colors.surface, overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  avatarInitial: { fontSize: 15, fontWeight: '900', color: ACCENT },
  avatarMore: { backgroundColor: ACCENT },
  avatarMoreText: { fontSize: 12, fontWeight: '900', color: '#FFFFFF' },
  names: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  nameText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.background, maxWidth: 140 },
  muted: { fontSize: 12.5, lineHeight: 18, color: colors.textMuted },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, backgroundColor: `${ACCENT}10`, borderWidth: 1, borderColor: `${ACCENT}33` },
  noteText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontWeight: '600', color: colors.text },
  joinRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 4, borderRadius: 999, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  stepBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  stepValue: { minWidth: 28, textAlign: 'center', fontSize: 16, fontWeight: '900', color: colors.text },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, borderRadius: 16 },
  primaryText: { fontSize: 15, fontWeight: '900', color: '#FFFFFF' },
  joinedCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: `${colors.success}14`, borderWidth: 1, borderColor: `${colors.success}40` },
  joinedText: { flex: 1, fontSize: 13.5, fontWeight: '800', color: colors.text },
  leaveText: { fontSize: 13, fontWeight: '800', color: colors.error },
  dangerBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 13, borderRadius: 14, borderWidth: 1, borderColor: `${colors.error}55`, backgroundColor: `${colors.error}0D` },
  dangerText: { fontSize: 14, fontWeight: '800', color: colors.error },
  formTitle: { fontSize: 17, fontWeight: '900', color: colors.text },
  segment: { flexDirection: 'row', padding: 4, borderRadius: 12, backgroundColor: colors.background },
  segmentBtn: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9 },
  segmentOn: { backgroundColor: ACCENT },
  segmentText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  segmentTextOn: { color: '#FFFFFF' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: ACCENT, backgroundColor: `${ACCENT}18` },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  chipTextOn: { color: ACCENT },
  input: { paddingHorizontal: 12, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, color: colors.text, fontSize: 15 },
  preview: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', padding: 12, borderRadius: 14, backgroundColor: `${ACCENT}0F` },
  previewPrice: { fontSize: 22, fontWeight: '900', color: ACCENT },
  errorText: { fontSize: 12, fontWeight: '700', color: colors.error },
  footnote: { fontSize: 11.5, lineHeight: 16, color: colors.textMuted, textAlign: 'center' },
});
