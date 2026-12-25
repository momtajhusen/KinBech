import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import EsewaCheckoutModal from '../components/EsewaCheckoutModal';
import { BillRow, ReceiptSheet } from '../components/PlanBill';
import { AlertModal, showErrorAlert } from '../components/AlertModal';
import { api } from '../services/api';
import { withCached } from '../services/swrCache';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';
import { timeUntil } from '../hooks/usePostQuota';
import { dateLocale } from '../i18n';

const STEP_ICONS = ['hand-left-outline', 'wallet-outline', 'rocket-outline'];
const SCREEN_TEXT_FIELDS = ['headerSubtitle', 'freePlanName', 'sectionTitle', 'sectionNote', 'stepsTitle', 'helpText'];
const STEP_KEYS = ['pick', 'pay', 'post'];

/** Admins can rewrite this copy; text still equal to the English default is shown in the app language. */
function localizeScreen(server, t) {
  const tEn = i18n.getFixedT('en');
  const pick = (value, key) => (!value || value === tEn(key) ? t(key) : value);
  const screen = { ...server };
  SCREEN_TEXT_FIELDS.forEach((field) => {
    screen[field] = pick(server[field], `subscription.screen.${field}`);
  });
  const steps = Array.isArray(server.steps) && server.steps.length ? server.steps : STEP_KEYS.map(() => ({}));
  screen.steps = steps.map((step, index) => {
    const key = STEP_KEYS[index];
    if (!key) return step;
    return {
      title: pick(step?.title, `subscription.steps.${key}.title`),
      sub: pick(step?.sub, `subscription.steps.${key}.sub`),
    };
  });
  return screen;
}

const npr = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;
const dateLabel = (value) => {
  try {
    return new Date(value).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (_) {
    return '';
  }
};

function planTiles(plan, t) {
  const both = plan.shopDailyListings != null;
  const tile = (key, icon, value, label) => ({ key, icon, value: value === 0 ? t('subscription.noLimit') : String(value), label });
  return [
    both ? tile('shop', 'storefront-outline', plan.shopDailyListings, t('subscription.tile.shopPerDay')) : null,
    plan.individualDailyListings != null
      ? tile('own', 'person-outline', plan.individualDailyListings, both ? t('subscription.tile.ownPerDay') : t('subscription.tile.postsPerDay'))
      : null,
    tile('days', 'calendar-outline', plan.durationDays, t('subscription.tile.days', { count: plan.durationDays })),
  ].filter(Boolean);
}

function planSummary(plan, t) {
  const days = t('subscription.days', { count: plan.durationDays });
  const count = (value, what) =>
    value === 0 ? t(`subscription.qty.${what}Unlimited`) : t(`subscription.qty.${what}`, { count: value });
  if (plan.shopDailyListings != null) {
    const shop = count(plan.shopDailyListings, 'shopItems');
    if (plan.individualDailyListings != null) {
      return t('subscription.summary.shopAndOwn', { shop, own: count(plan.individualDailyListings, 'ownItems'), days });
    }
    return t('subscription.summary.single', { items: shop, days });
  }
  return t('subscription.summary.single', { items: count(plan.individualDailyListings, 'items'), days });
}

function planIcon(plan) {
  if (plan.icon) return plan.icon;
  if (plan.shopDailyListings != null) return 'storefront';
  return plan.highlight ? 'rocket' : 'flash';
}

function PlanCard({ plan, current, disabled, onChoose, styles, colors }) {
  const { t } = useTranslation();
  const tiles = planTiles(plan, t);
  const perDay = plan.durationDays > 1 ? Math.max(1, Math.round(plan.price / plan.durationDays)) : null;
  return (
    <View style={[styles.planCard, plan.highlight && styles.planCardHighlight]}>
      {plan.highlight ? (
        <LinearGradient colors={['#F59E0B', '#EA580C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ribbon}>
          <Icon name="star" size={11} color="#FFFFFF" />
          <Text style={styles.ribbonText}>{plan.badge || t('subscription.mostPopular')}</Text>
        </LinearGradient>
      ) : null}

      <View style={styles.planHead}>
        <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.planIcon}>
          <Icon name={planIcon(plan)} size={20} color="#FFFFFF" />
        </LinearGradient>
        <View style={styles.planHeadCopy}>
          <View style={styles.planNameRow}>
            <Text style={styles.planName} numberOfLines={1}>{plan.name}</Text>
            {current ? (
              <View style={styles.currentPill}>
                <Icon name="checkmark-circle" size={12} color={colors.icon} />
                <Text style={styles.currentPillText}>{t('subscription.yourPlan')}</Text>
              </View>
            ) : null}
          </View>
          {plan.tagline ? <Text style={styles.planTagline} numberOfLines={2}>{plan.tagline}</Text> : null}
        </View>
      </View>

      <View style={styles.priceRow}>
        <Text style={styles.price}>{npr(plan.price)}</Text>
        <Text style={styles.priceFor}>/ {t('subscription.days', { count: plan.durationDays })}</Text>
        {perDay ? (
          <View style={styles.perDayPill}>
            <Text style={styles.perDayText}>{t('subscription.perDay', { price: npr(perDay) })}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.statStrip}>
        {tiles.map((tile, index) => (
          <View key={tile.key} style={[styles.stat, index > 0 && styles.statDivider]}>
            <Icon name={tile.icon} size={15} color={colors.icon} />
            <Text style={[styles.statValue, tile.value.length > 4 && styles.statValueSmall]} numberOfLines={1}>
              {tile.value}
            </Text>
            <Text style={styles.statLabel} numberOfLines={1}>{tile.label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.summaryList}>
        {[plan.description || planSummary(plan, t), ...(plan.features || [])].map((line, index) => (
          <View key={`${index}-${line}`} style={styles.summaryRow}>
            <Icon name="checkmark-circle" size={16} color={colors.success} />
            <Text style={[styles.summaryText, index > 0 && styles.featureText]}>{line}</Text>
          </View>
        ))}
      </View>

      <Pressable
        disabled={disabled}
        onPress={() => onChoose(plan)}
        style={({ pressed }) => [styles.chooseWrap, pressed && { opacity: 0.85 }, disabled && { opacity: 0.45 }]}
      >
        <LinearGradient colors={['#60BB46', '#3F8F2F']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.choose}>
          <View style={styles.esewaMark}>
            <Text style={styles.esewaMarkText}>e</Text>
          </View>
          <Text style={styles.chooseText}>
            {t(current ? 'subscription.renewWithEsewa' : 'subscription.payWithEsewa', { price: npr(plan.price) })}
          </Text>
        </LinearGradient>
      </Pressable>
    </View>
  );
}

export default function SubscriptionScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [plans, setPlans] = useState([]);
  const [mine, setMine] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const [gateways, setGateways] = useState({});
  const [serverScreen, setScreen] = useState({});
  const [checkout, setCheckout] = useState(null);
  const intentRef = useRef(null);
  const [confirming, setConfirming] = useState(false);
  const [bill, setBill] = useState(null);
  const fromLimit = route?.params?.reason === 'limit';

  const load = useCallback(async () => {
    const applyPlans = (data) => {
      setPlans(data.plans || []);
      setGateways(data.gateways || {});
      if (data.screen) setScreen(data.screen);
    };
    let plansShown = false;
    const [plansRes, mineRes] = await Promise.all([
      withCached(({ data }) => {
        plansShown = true;
        applyPlans(data);
        setLoading(false);
      }, () => api.getSubscriptionPlans()),
      withCached(({ data }) => setMine(data), () => api.getMySubscription()),
    ]);
    setLoadFailed(!plansRes.data && !plansShown);
    if (plansRes.data) applyPlans(plansRes.data);
    if (mineRes.data) setMine(mineRes.data);
    setLoading(false);
  }, []);
  const { refreshing, onRefresh } = usePullRefresh(load);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const screen = localizeScreen(serverScreen, t);
  const sub = mine?.subscription;
  const pending = mine?.pending;
  const lastRejected = !pending && mine?.history?.[0]?.status === 'rejected' ? mine.history[0] : null;
  const recentBills = (mine?.history || []).slice(0, 3);
  const freeLimit = !sub && !mine?.quota?.individual?.unlimited ? mine?.quota?.individual?.limit : null;
  const meters = useMemo(() => {
    const rows = [{ key: 'individual', icon: 'person', labelKey: 'subscription.meter.yourPosts', quota: mine?.quota?.individual }];
    if (mine?.hasShop) rows.push({ key: 'shop', icon: 'storefront', labelKey: 'subscription.meter.shopPosts', quota: mine?.quota?.shop });
    return rows.filter((row) => row.quota);
  }, [mine]);

  const payWithEsewa = async (plan) => {
    if (!gateways.esewa?.enabled) {
      setAlertConfig({
        type: 'info',
        title: t('subscription.alert.notOpenTitle'),
        message:
          gateways.esewa?.reason === 'testers_only'
            ? t('subscription.alert.notOpenTesters')
            : t('subscription.alert.notOpenOff'),
        primaryButton: { text: t('subscription.contactSupport'), onPress: () => navigation.navigate(ROUTES.CONTACT_US) },
        secondaryButton: { text: t('subscription.ok') },
      });
      return;
    }
    setConfirming(true);
    const { data, error } = await api.startEsewaPayment(plan.id);
    setConfirming(false);
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('subscription.alert.couldNotOpenEsewa'), message: data?.message || error }));
      return;
    }
    if (data.flow === 'intent' && data.deeplink) {
      intentRef.current = { paymentId: data.paymentId, plan, planName: data.planName, deeplink: data.deeplink, away: false };
      openEsewaApp();
      return;
    }
    setCheckout(data);
  };

  /** The deeplink opens the eSewa app, or the Play Store when it is not installed. */
  const openEsewaApp = async () => {
    const pay = intentRef.current;
    if (!pay) return;
    try {
      await Linking.openURL(pay.deeplink);
    } catch (_) {
      intentRef.current = null;
      api.verifyEsewaPayment(pay.paymentId, { outcome: 'failure' });
      setAlertConfig(showErrorAlert({ title: t('subscription.alert.couldNotOpenEsewa'), message: t('subscription.alert.installEsewa') }));
    }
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
      load();
      showPaymentResult(result, pay.planName, 'returned');
      return;
    }
    payWithEsewa(pay.plan);
  };

  /** Back from the eSewa app: the server asks eSewa whether the booking was paid. */
  const settleIntent = async (outcome) => {
    const pay = intentRef.current;
    if (!pay) return;
    setConfirming(true);
    const { data: result, error } = await api.verifyEsewaPayment(pay.paymentId, outcome ? { outcome } : {});
    setConfirming(false);
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('subscription.alert.checkFailedTitle'), message: t('subscription.alert.checkFailedMsg', { reason: result?.message || error }) }));
      return;
    }
    if (result.state === 'unpaid') {
      setAlertConfig({
        type: 'info',
        title: t('subscription.alert.notFinishedTitle'),
        message: t('subscription.alert.notFinishedMsg', { plan: pay.planName }),
        primaryButton: { text: t('subscription.alert.openEsewaAgain'), onPress: payAgain },
        secondaryButton: { text: t('subscription.alert.cancelPayment'), onPress: () => settleIntent('failure') },
      });
      return;
    }
    intentRef.current = null;
    load();
    showPaymentResult(result, pay.planName, outcome || 'returned');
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

  /** eSewa sent the buyer back (or they closed the page): the server confirms with eSewa either way. */
  const finishEsewa = async ({ outcome, data } = {}) => {
    const paymentId = checkout?.paymentId;
    const planName = checkout?.planName;
    setCheckout(null);
    if (!paymentId) return;
    setConfirming(true);
    const { data: result, error } = await api.verifyEsewaPayment(paymentId, { outcome, data });
    setConfirming(false);
    load();
    if (error) {
      setAlertConfig(showErrorAlert({ title: t('subscription.alert.checkFailedTitle'), message: t('subscription.alert.checkFailedMsg', { reason: result?.message || error }) }));
      return;
    }
    showPaymentResult(result, planName, outcome);
  };

  const showPaymentResult = (result, planName, outcome) => {
    if (result.state === 'approved') {
      const endsAt = result.subscription?.endsAt;
      setAlertConfig({
        type: 'success',
        title: t('subscription.alert.activeTitle', { plan: planName }),
        message: endsAt
          ? t('subscription.alert.activeMsgUntil', { date: dateLabel(endsAt) })
          : t('subscription.alert.activeMsg'),
        primaryButton: { text: t('subscription.alert.startPosting'), onPress: () => navigation.goBack() },
        secondaryButton: { text: t('subscription.alert.stayHere') },
      });
      return;
    }
    if (result.state === 'pending') {
      setAlertConfig({ type: 'info', title: t('subscription.alert.checkingTitle'), message: result.message, primaryButton: { text: t('subscription.ok') } });
      return;
    }
    if (outcome) {
      setAlertConfig({
        type: 'warning',
        title: t('subscription.alert.notCompletedTitle'),
        message: t('subscription.alert.notCompletedMsg', { reason: result.message }),
        primaryButton: { text: t('subscription.ok') },
      });
    }
  };

  const cancelPending = () => {
    setAlertConfig({
      type: 'warning',
      title: t('subscription.alert.cancelTitle'),
      message: t('subscription.alert.cancelMsg'),
      primaryButton: {
        text: t('subscription.cancelRequest'),
        onPress: async () => {
          const { error } = await api.cancelSubscriptionRequest(pending.id);
          if (error) {
            setAlertConfig(showErrorAlert({ title: t('subscription.alert.couldNotCancel'), message: error, onConfirm: () => setAlertConfig(null) }));
            return;
          }
          load();
        },
      },
      secondaryButton: { text: t('subscription.alert.keepIt') },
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
          <Text style={styles.headerTitle}>{t('subscription.title')}</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>{screen.headerSubtitle}</Text>
        </View>
        <Pressable onPress={() => navigation.navigate(ROUTES.PAYMENT_HISTORY)} hitSlop={10} style={styles.navBtn}>
          <Icon name="receipt-outline" size={19} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl(colors, refreshing, onRefresh)}
      >
        {fromLimit && !sub ? (
          <View style={styles.limitStrip}>
            <Icon name="hourglass-outline" size={16} color={colors.warning} />
            <Text style={styles.limitStripText}>{t('subscription.limitStrip')}</Text>
          </View>
        ) : null}

        <LinearGradient colors={['#064E3B', colors.gradientStart, colors.gradientEnd]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.heroCircleLg} pointerEvents="none" />
          <View style={styles.heroCircleSm} pointerEvents="none" />
          <View style={styles.heroTop}>
            <View style={styles.heroLabel}>
              <Icon name="ribbon" size={12} color="#FFFFFF" />
              <Text style={styles.heroLabelText}>{t('subscription.currentPlan')}</Text>
            </View>
            <View style={styles.heroStatus}>
              <View style={[styles.heroStatusDot, { backgroundColor: sub ? '#4ADE80' : '#FCD34D' }]} />
              <Text style={styles.heroStatusText}>{sub ? t('subscription.active') : t('subscription.free')}</Text>
            </View>
          </View>

          <View style={styles.heroNameRow}>
            <View style={styles.heroIcon}>
              <Icon name={sub ? 'rocket' : 'leaf'} size={22} color={colors.gradientStart} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroTitle} numberOfLines={1}>{sub ? sub.name : screen.freePlanName}</Text>
              <Text style={styles.heroSub} numberOfLines={1}>
                {sub
                  ? t('subscription.daysLeftEnds', { count: sub.daysLeft, date: dateLabel(sub.endsAt) })
                  : freeLimit
                    ? t('subscription.freePosts', { count: freeLimit })
                    : t('subscription.freePostsFew')}
              </Text>
            </View>
          </View>

          {meters.map(({ key, icon, labelKey, quota }) => {
            const limit = Number(quota.limit) || 0;
            const left = Math.max(0, Number(quota.remaining) || 0);
            const used = Math.max(0, limit - left);
            const full = !quota.unlimited && left <= 0;
            return (
              <View key={key} style={styles.meter}>
                <View style={styles.meterHead}>
                  <View style={styles.meterLabelRow}>
                    <Icon name={icon} size={13} color="rgba(255,255,255,0.85)" />
                    <Text style={styles.meterLabel}>{t(labelKey)}</Text>
                  </View>
                  <Text style={styles.meterValue}>{quota.unlimited ? t('subscription.noLimit') : t('subscription.meter.left', { count: left })}</Text>
                </View>
                {!quota.unlimited ? (
                  <View style={styles.meterTrack}>
                    <View
                      style={[
                        styles.meterFill,
                        { width: `${limit ? Math.min(100, (used / limit) * 100) : 0}%`, backgroundColor: full ? '#FCD34D' : '#FFFFFF' },
                      ]}
                    />
                  </View>
                ) : null}
                <Text style={styles.meterHint}>
                  {quota.unlimited
                    ? t('subscription.meter.unlimitedHint')
                    : full
                      ? t('subscription.meter.limitReached', { time: timeUntil(quota.resetsAt) || t('subscription.hours24') })
                      : t('subscription.meter.used', { used, limit })}
                </Text>
              </View>
            );
          })}
        </LinearGradient>

        {pending ? (
          <View style={[styles.statusCard, { borderColor: `${colors.warning}66`, backgroundColor: `${colors.warning}12` }]}>
            <View style={[styles.statusIcon, { backgroundColor: `${colors.warning}22` }]}>
              <Icon name="time-outline" size={20} color={colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.statusTitle}>{t('subscription.pending.title')}</Text>
              <Text style={styles.statusSub}>
                {pending.planName} · {npr(pending.price)} · {pending.methodLabel} {pending.reference}
              </Text>
              <Text style={styles.statusSub}>{t('subscription.pending.sent', { date: dateLabel(pending.createdAt) })}</Text>
              <Pressable onPress={cancelPending} hitSlop={6}>
                <Text style={styles.statusLink}>{t('subscription.cancelRequest')}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {lastRejected ? (
          <View style={[styles.statusCard, { borderColor: `${colors.error}55`, backgroundColor: `${colors.error}0D` }]}>
            <View style={[styles.statusIcon, { backgroundColor: `${colors.error}1F` }]}>
              <Icon name="alert-circle-outline" size={20} color={colors.error} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.statusTitle}>{t('subscription.rejected.title')}</Text>
              <Text style={styles.statusSub}>{lastRejected.planName}: {lastRejected.rejectReason}</Text>
              <Text style={styles.statusSub}>{t('subscription.rejected.sub')}</Text>
            </View>
          </View>
        ) : null}

        <View>
          <Text style={styles.sectionTitle}>{screen.sectionTitle}</Text>
          <View style={styles.planFor}>
            <Icon name="information-circle-outline" size={14} color={colors.textMuted} />
            <Text style={styles.planForText}>{screen.sectionNote}</Text>
          </View>
        </View>
        {!loading && !plans.length ? (
          <View style={styles.empty}>
            <Icon name={loadFailed ? 'cloud-offline-outline' : 'pricetags-outline'} size={28} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>{t(loadFailed ? 'subscription.loadFailed.title' : 'subscription.empty.title')}</Text>
            <Text style={styles.emptySub}>{t(loadFailed ? 'subscription.loadFailed.sub' : 'subscription.empty.sub')}</Text>
            {loadFailed ? (
              <Pressable style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.7 }]} onPress={load}>
                <Text style={styles.retryText}>{t('subscription.loadFailed.retry')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {plans.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            current={sub?.planId === plan.id}
            disabled={Boolean(pending) || confirming}
            onChoose={payWithEsewa}
            styles={styles}
            colors={colors}
          />
        ))}
        {pending && plans.length ? <Text style={styles.hint}>{t('subscription.pendingHint')}</Text> : null}

        {recentBills.length ? (
          <View style={styles.billsCard}>
            <View style={styles.billsHead}>
              <Text style={styles.howTitle}>{t('subscription.recentBills')}</Text>
              <Pressable onPress={() => navigation.navigate(ROUTES.PAYMENT_HISTORY)} hitSlop={8} style={styles.billsAll}>
                <Text style={styles.billsAllText}>{t('subscription.seeAll')}</Text>
                <Icon name="chevron-forward" size={14} color={colors.icon} />
              </Pressable>
            </View>
            {recentBills.map((item, index) => (
              <BillRow key={item.id} bill={item} onPress={setBill} last={index === recentBills.length - 1} />
            ))}
          </View>
        ) : null}

        <View style={styles.howCard}>
          <Text style={styles.howTitle}>{screen.stepsTitle}</Text>
          {screen.steps.map((step, index) => (
            <View key={index} style={styles.step}>
              <View style={styles.stepNum}>
                <Text style={styles.stepNumText}>{index + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepTitle}>{step.title}</Text>
                <Text style={styles.stepSub}>{step.sub}</Text>
              </View>
              <Icon name={STEP_ICONS[index] || 'checkmark-circle-outline'} size={18} color={colors.icon} />
            </View>
          ))}
          <Pressable onPress={() => navigation.navigate(ROUTES.CONTACT_US)} style={styles.helpRow}>
            <Icon name="chatbubbles-outline" size={16} color={colors.icon} />
            <Text style={styles.helpText}>{screen.helpText}</Text>
          </Pressable>
        </View>
      </ScrollView>

      <ReceiptSheet bill={bill} onClose={() => setBill(null)} />
      <EsewaCheckoutModal checkout={checkout} onReturn={finishEsewa} onClose={() => finishEsewa()} />
      <AlertModal visible={!!alertConfig} onClose={() => setAlertConfig(null)} {...(alertConfig || {})} />
      {loading ? <ScreenSkeleton /> : null}
      {confirming ? <ScreenLoader overlay label={t('subscription.talkingToEsewa')} /> : null}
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
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 14 },
  limitStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: `${colors.warning}14`,
    borderWidth: 1,
    borderColor: `${colors.warning}55`,
  },
  limitStripText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.text },
  hero: { borderRadius: 24, padding: 18, overflow: 'hidden', elevation: 6 },
  heroCircleLg: { position: 'absolute', width: 220, height: 220, borderRadius: 110, top: -90, right: -60, backgroundColor: 'rgba(255,255,255,0.08)' },
  heroCircleSm: { position: 'absolute', width: 120, height: 120, borderRadius: 60, bottom: -50, left: -30, backgroundColor: 'rgba(255,255,255,0.06)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' },
  heroLabelText: { fontSize: 11, fontWeight: '900', color: '#FFFFFF', letterSpacing: 0.8 },
  heroStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.2)' },
  heroStatusDot: { width: 8, height: 8, borderRadius: 4 },
  heroStatusText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  heroNameRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  heroIcon: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  heroTitle: { fontSize: 24, fontWeight: '900', color: '#FFFFFF' },
  heroSub: { marginTop: 1, fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  meter: { marginTop: 14, padding: 12, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.2)', gap: 8 },
  meterHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  meterLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meterLabel: { fontSize: 12.5, fontWeight: '700', color: 'rgba(255,255,255,0.85)' },
  meterValue: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  meterTrack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' },
  meterFill: { height: 8, borderRadius: 4 },
  meterHint: { fontSize: 11.5, fontWeight: '600', color: 'rgba(255,255,255,0.75)' },
  statusCard: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1 },
  statusIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  statusTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  statusSub: { marginTop: 3, fontSize: 12.5, lineHeight: 18, color: colors.textMuted },
  statusLink: { marginTop: 8, fontSize: 13, fontWeight: '800', color: colors.error },
  sectionTitle: { marginTop: 4, fontSize: 17, fontWeight: '800', color: colors.text },
  planFor: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  planForText: { flex: 1, fontSize: 12, color: colors.textMuted },
  planCard: {
    padding: 16,
    gap: 14,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  planCardHighlight: { borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.surface, paddingTop: 24 },
  ribbon: {
    position: 'absolute',
    top: -1,
    right: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  ribbonText: { fontSize: 10.5, fontWeight: '900', color: '#FFFFFF', letterSpacing: 0.4, textTransform: 'uppercase' },
  currentPill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.glow },
  currentPillText: { fontSize: 10.5, fontWeight: '800', color: colors.primary },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  planIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  planHeadCopy: { flex: 1, minWidth: 0, gap: 2 },
  planNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  planName: { flexShrink: 1, fontSize: 18, fontWeight: '900', color: colors.text },
  planTagline: { fontSize: 12.5, fontWeight: '600', color: colors.textMuted },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  price: { fontSize: 32, fontWeight: '900', color: colors.text, letterSpacing: -0.6 },
  priceFor: { fontSize: 15, fontWeight: '700', color: colors.textMuted },
  perDayPill: { marginLeft: 'auto', alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: `${colors.primary}2E`, borderWidth: 1, borderColor: `${colors.primary}66` },
  perDayText: { fontSize: 12, fontWeight: '800', color: colors.text },
  statStrip: { flexDirection: 'row', paddingVertical: 12, borderRadius: 16, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  statDivider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  statValue: { fontSize: 22, fontWeight: '900', color: colors.text },
  statValueSmall: { fontSize: 15, paddingVertical: 3 },
  statLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  summaryList: { gap: 8 },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  summaryText: { flex: 1, fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.textSecondary },
  featureText: { fontWeight: '500', color: colors.textMuted },
  esewaMark: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  esewaMarkText: { fontSize: 16, fontWeight: '900', color: '#60BB46', marginTop: -3 },
  chooseWrap: { borderRadius: 14, overflow: 'hidden' },
  choose: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 15, borderRadius: 14 },
  chooseText: { fontSize: 16, fontWeight: '900', color: '#FFFFFF' },
  hint: { fontSize: 12, color: colors.textMuted, textAlign: 'center' },
  empty: { alignItems: 'center', gap: 6, padding: 24, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  emptySub: { fontSize: 12.5, color: colors.textMuted, textAlign: 'center' },
  retryBtn: { marginTop: 6, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 12, backgroundColor: colors.primary },
  retryText: { fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },
  howCard: { padding: 16, gap: 14, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  howTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  billsCard: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  billsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  billsAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  billsAllText: { fontSize: 13, fontWeight: '800', color: colors.primary },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNum: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.glow },
  stepNumText: { fontSize: 13, fontWeight: '900', color: colors.primary },
  stepTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  stepSub: { marginTop: 1, fontSize: 12, lineHeight: 17, color: colors.textMuted },
  helpRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  helpText: { fontSize: 13, fontWeight: '700', color: colors.primary },
});
