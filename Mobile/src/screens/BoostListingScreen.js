import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import EsewaCheckoutModal from '../components/EsewaCheckoutModal';
import { AlertModal, showErrorAlert } from '../components/AlertModal';
import { api } from '../services/api';
import { withCached } from '../services/swrCache';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { featuredTimeLeft } from '../utils/listing';
import { dateLocale } from '../i18n';

const BOOST_COLOR = '#F59E0B';
const MANUAL_METHODS = ['esewa', 'khalti', 'ime', 'bank'];
const METHOD_LABELS = { esewa: 'eSewa', khalti: 'Khalti', ime: 'IME Pay', bank: 'Bank' };

const npr = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;
const dateTimeLabel = (value) => {
  try {
    return new Date(value).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  } catch (_) {
    return '';
  }
};

export default function BoostListingScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const listing = route?.params?.listing || {};
  const [tiers, setTiers] = useState([]);
  const [refreshChoices, setRefreshChoices] = useState([0, 6, 12]);
  const [payment, setPayment] = useState({});
  const [gateways, setGateways] = useState({});
  const [tierId, setTierId] = useState('');
  const [refreshHours, setRefreshHours] = useState(12);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [checkout, setCheckout] = useState(null);
  const [alertConfig, setAlertConfig] = useState(null);
  const [manualMethod, setManualMethod] = useState('');
  const [reference, setReference] = useState('');
  const [sending, setSending] = useState(false);
  const intentRef = useRef(null);

  const applyPlans = useCallback((data) => {
    if (!data) return;
    const list = data.tiers || [];
    setTiers(list);
    setRefreshChoices(data.refreshChoices?.length ? data.refreshChoices : [0, 6, 12]);
    setPayment(data.payment || {});
    setGateways(data.gateways || {});
    setTierId((current) => (list.some((tier) => tier.id === current) ? current : list[1]?.id || list[0]?.id || ''));
  }, []);

  const load = useCallback(async () => {
    const { data } = await withCached(({ data: cached }) => {
      applyPlans(cached);
      setLoading(false);
    }, () => api.getBoostPlans());
    applyPlans(data);
    setLoading(false);
  }, [applyPlans]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const tier = tiers.find((row) => row.id === tierId);
  const hoursLabel = (hours) => (hours % 24 === 0 ? t('paidBoost.days', { count: hours / 24 }) : t('paidBoost.hours', { count: hours }));
  const runningLeft = featuredTimeLeft(listing.featuredUntil);
  const manualMethods = MANUAL_METHODS.filter((method) => payment?.[method]);
  const refreshUsable = (hours) => !hours || (tier && hours < tier.hours);

  useEffect(() => {
    if (tier && !refreshUsable(refreshHours)) setRefreshHours(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tierId, tiers]);

  const orderLabel = () => `${hoursLabel(tier.hours)} · ${npr(tier.price)}`;

  const showResult = (result, outcome) => {
    if (result.state === 'approved') {
      const endsAt = result.request?.endsAt;
      setAlertConfig({
        type: 'success',
        title: t('paidBoost.liveTitle'),
        message: endsAt ? t('paidBoost.liveUntil', { date: dateTimeLabel(endsAt) }) : t('paidBoost.liveMsg'),
        primaryButton: { text: t('paidBoost.backToListings'), onPress: () => navigation.goBack() },
      });
      return;
    }
    if (result.state === 'pending') {
      setAlertConfig({ type: 'info', title: t('paidBoost.checkingTitle'), message: result.message, primaryButton: { text: t('paidBoost.ok') } });
      return;
    }
    if (outcome) {
      setAlertConfig({
        type: 'warning',
        title: t('paidBoost.notCompletedTitle'),
        message: t('paidBoost.notCompletedMsg', { reason: result.message }),
        primaryButton: { text: t('paidBoost.ok') },
      });
    }
  };

  const openEsewaApp = async () => {
    const pay = intentRef.current;
    if (!pay) return;
    try {
      await Linking.openURL(pay.deeplink);
    } catch (_) {
      intentRef.current = null;
      api.verifyEsewaPayment(pay.paymentId, { outcome: 'failure' });
      setAlertConfig(showErrorAlert({ title: t('paidBoost.couldNotOpenEsewa'), message: t('paidBoost.installEsewa') }));
    }
  };

  const payWithEsewa = async () => {
    if (!tier) return;
    if (!gateways.esewa?.enabled) {
      setAlertConfig({
        type: 'info',
        title: t('paidBoost.esewaOffTitle'),
        message: manualMethods.length ? t('paidBoost.esewaOffManual') : t('paidBoost.esewaOffMsg'),
        primaryButton: { text: t('paidBoost.contactSupport'), onPress: () => navigation.navigate(ROUTES.CONTACT_US) },
        secondaryButton: { text: t('paidBoost.ok') },
      });
      return;
    }
    setConfirming(true);
    const { data, error } = await api.startBoostEsewa(listing.id, tier.id, refreshHours);
    setConfirming(false);
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('paidBoost.couldNotOpenEsewa'), message: data?.message || error }));
      return;
    }
    if (data.flow === 'intent' && data.deeplink) {
      intentRef.current = { paymentId: data.paymentId, deeplink: data.deeplink, away: false };
      openEsewaApp();
      return;
    }
    setCheckout(data);
  };

  /** eSewa links open only once, so trying again cancels the old booking and books a new one. */
  const payAgain = async () => {
    const pay = intentRef.current;
    if (!pay) return;
    intentRef.current = null;
    setConfirming(true);
    const { data: result } = await api.verifyEsewaPayment(pay.paymentId, { outcome: 'failure' });
    setConfirming(false);
    if (result?.state === 'approved' || result?.state === 'pending') {
      showResult(result, 'returned');
      return;
    }
    payWithEsewa();
  };

  const settleIntent = async (outcome) => {
    const pay = intentRef.current;
    if (!pay) return;
    setConfirming(true);
    const { data: result, error } = await api.verifyEsewaPayment(pay.paymentId, outcome ? { outcome } : {});
    setConfirming(false);
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('paidBoost.checkFailedTitle'), message: result?.message || error }));
      return;
    }
    if (result.state === 'unpaid') {
      setAlertConfig({
        type: 'info',
        title: t('paidBoost.notFinishedTitle'),
        message: t('paidBoost.notFinishedMsg'),
        primaryButton: { text: t('paidBoost.openEsewaAgain'), onPress: payAgain },
        secondaryButton: { text: t('paidBoost.cancelPayment'), onPress: () => settleIntent('failure') },
      });
      return;
    }
    intentRef.current = null;
    showResult(result, outcome || 'returned');
  };
  const settleIntentRef = useRef(settleIntent);
  settleIntentRef.current = settleIntent;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const pay = intentRef.current;
      if (!pay) return;
      if (state === 'background') pay.away = true;
      if (state === 'active' && pay.away) {
        pay.away = false;
        settleIntentRef.current();
      }
    });
    return () => subscription.remove();
  }, []);

  const finishEsewa = async ({ outcome, data } = {}) => {
    const paymentId = checkout?.paymentId;
    setCheckout(null);
    if (!paymentId) return;
    setConfirming(true);
    const { data: result, error } = await api.verifyEsewaPayment(paymentId, { outcome, data });
    setConfirming(false);
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('paidBoost.checkFailedTitle'), message: result?.message || error }));
      return;
    }
    showResult(result, outcome);
  };

  const sendManual = async () => {
    if (!tier || !manualMethod || reference.trim().length < 4) return;
    setSending(true);
    const { data, error } = await api.requestSubscription({
      boost: { listingId: listing.id, tier: tier.id, refreshHours },
      method: manualMethod,
      reference: reference.trim(),
    });
    setSending(false);
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('paidBoost.couldNotSend'), message: data?.message || error }));
      return;
    }
    setReference('');
    setAlertConfig({
      type: 'success',
      title: t('paidBoost.sentTitle'),
      message: t('paidBoost.sentMsg'),
      primaryButton: { text: t('paidBoost.backToListings'), onPress: () => navigation.goBack() },
    });
  };

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} style={styles.navBtn}>
          <Icon name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{t('paidBoost.title')}</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>{listing.title || ''}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled">
        <LinearGradient colors={['#F59E0B', '#EA580C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <Icon name="rocket" size={26} color="#FFFFFF" />
          <View style={{ flex: 1 }}>
            <Text style={styles.heroTitle}>{t('paidBoost.heroTitle')}</Text>
            <Text style={styles.heroSub}>{t('paidBoost.heroSub')}</Text>
          </View>
        </LinearGradient>

        {runningLeft ? (
          <View style={styles.note}>
            <Icon name="flash" size={15} color={BOOST_COLOR} />
            <Text style={styles.noteText}>{t('paidBoost.addsOnTop', { left: runningLeft })}</Text>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>{t('paidBoost.chooseLength')}</Text>
        {tiers.map((row) => {
          const selected = row.id === tierId;
          return (
            <Pressable key={row.id} onPress={() => setTierId(row.id)} style={[styles.tier, selected && styles.tierSelected]}>
              <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? BOOST_COLOR : colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={styles.tierName}>{hoursLabel(row.hours)}</Text>
                {row.hours > 24 ? (
                  <Text style={styles.tierSub}>{t('paidBoost.perDay', { price: npr(Math.round(row.price / (row.hours / 24))) })}</Text>
                ) : null}
              </View>
              <Text style={styles.tierPrice}>{npr(row.price)}</Text>
            </Pressable>
          );
        })}
        {!loading && !tiers.length ? <Text style={styles.muted}>{t('paidBoost.noTiers')}</Text> : null}

        <Text style={styles.sectionTitle}>{t('paidBoost.autoRefresh')}</Text>
        <Text style={styles.muted}>{t('paidBoost.autoRefreshHint')}</Text>
        <View style={styles.chips}>
          {refreshChoices.map((hours) => {
            const usable = refreshUsable(hours);
            const selected = hours === refreshHours;
            return (
              <Pressable
                key={hours}
                disabled={!usable}
                onPress={() => setRefreshHours(hours)}
                style={[styles.chip, selected && styles.chipSelected, !usable && { opacity: 0.4 }]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {hours ? t('paidBoost.everyHours', { count: hours }) : t('paidBoost.refreshOff')}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          disabled={!tier || confirming}
          onPress={payWithEsewa}
          style={({ pressed }) => [pressed && { opacity: 0.85 }, !tier && { opacity: 0.45 }]}
        >
          <LinearGradient colors={['#60BB46', '#3F8F2F']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.payBtn}>
            <View style={styles.esewaMark}>
              <Text style={styles.esewaMarkText}>e</Text>
            </View>
            <Text style={styles.payText}>{tier ? t('paidBoost.payWithEsewa', { price: npr(tier.price) }) : t('paidBoost.title')}</Text>
          </LinearGradient>
        </Pressable>
        {tier ? <Text style={styles.summary}>{orderLabel()}</Text> : null}

        {manualMethods.length && tier ? (
          <View style={styles.manual}>
            <Text style={styles.manualTitle}>{t('paidBoost.manualTitle')}</Text>
            <Text style={styles.muted}>{t('paidBoost.manualHint', { price: npr(tier.price) })}</Text>
            {manualMethods.map((method) => (
              <View key={method} style={styles.accountRow}>
                <Text style={styles.accountLabel}>{METHOD_LABELS[method]}</Text>
                <Text style={styles.accountValue} selectable>{payment[method]}</Text>
              </View>
            ))}
            <View style={styles.chips}>
              {manualMethods.map((method) => (
                <Pressable
                  key={method}
                  onPress={() => setManualMethod(method)}
                  style={[styles.chip, manualMethod === method && styles.chipSelected]}
                >
                  <Text style={[styles.chipText, manualMethod === method && styles.chipTextSelected]}>{METHOD_LABELS[method]}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={reference}
              onChangeText={setReference}
              placeholder={t('paidBoost.referencePlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              autoCapitalize="characters"
              maxLength={80}
            />
            <Pressable
              disabled={sending || !manualMethod || reference.trim().length < 4}
              onPress={sendManual}
              style={[styles.manualBtn, (sending || !manualMethod || reference.trim().length < 4) && { opacity: 0.45 }]}
            >
              <Text style={styles.manualBtnText}>{sending ? t('paidBoost.sending') : t('paidBoost.sendForReview')}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <EsewaCheckoutModal checkout={checkout} onReturn={finishEsewa} onClose={() => finishEsewa()} />
      <AlertModal visible={!!alertConfig} onClose={() => setAlertConfig(null)} {...(alertConfig || {})} />
      {loading ? <ScreenSkeleton /> : null}
      {confirming ? <ScreenLoader overlay label={t('paidBoost.talkingToEsewa')} /> : null}
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: colors.background },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  headerSubtitle: { fontSize: 11.5, color: colors.textMuted },
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 12 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: 22 },
  heroTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  heroSub: { marginTop: 3, fontSize: 12.5, lineHeight: 18, fontWeight: '600', color: 'rgba(255,255,255,0.9)' },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: `${BOOST_COLOR}14`,
    borderWidth: 1,
    borderColor: `${BOOST_COLOR}55`,
  },
  noteText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.text },
  sectionTitle: { marginTop: 6, fontSize: 16, fontWeight: '800', color: colors.text },
  muted: { fontSize: 12.5, lineHeight: 18, color: colors.textMuted },
  tier: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tierSelected: { borderColor: BOOST_COLOR, backgroundColor: `${BOOST_COLOR}10` },
  tierName: { fontSize: 15, fontWeight: '800', color: colors.text },
  tierSub: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  tierPrice: { fontSize: 16, fontWeight: '900', color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: { borderColor: BOOST_COLOR, backgroundColor: `${BOOST_COLOR}1A` },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  chipTextSelected: { color: colors.text },
  payBtn: { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 15, borderRadius: 16 },
  esewaMark: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  esewaMarkText: { fontSize: 15, fontWeight: '900', color: '#3F8F2F' },
  payText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },
  summary: { textAlign: 'center', fontSize: 12, color: colors.textMuted },
  manual: { marginTop: 10, padding: 14, gap: 10, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  manualTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  accountRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  accountLabel: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  accountValue: { flex: 1, textAlign: 'right', fontSize: 13, fontWeight: '700', color: colors.text },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    color: colors.text,
    fontSize: 14,
  },
  manualBtn: { alignItems: 'center', paddingVertical: 13, borderRadius: 14, backgroundColor: BOOST_COLOR },
  manualBtnText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
});
