import { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import i18n from 'i18next';
import HeroHeader from '../components/HeroHeader';
import { PressableScale, Reanimated, enterUp } from '../components/Motion';
import { AlertModal, showErrorAlert, showWarningAlert } from '../components/AlertModal';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { dateLocale } from '../i18n';

const OPTIONS = [
  {
    key: 'individual',
    icon: 'person',
    tint: '#10B981',
    titleKey: 'sellerType.individual',
    taglineKey: 'sellerType.individualTagline',
    perks: [
      { icon: 'flash-outline', textKey: 'sellerType.individualPerk1' },
      { icon: 'chatbubbles-outline', textKey: 'sellerType.individualPerk2' },
      { icon: 'shield-checkmark-outline', textKey: 'sellerType.individualPerk3' },
    ],
  },
  {
    key: 'shop',
    icon: 'storefront',
    tint: '#3B82F6',
    titleKey: 'sellerType.shop',
    taglineKey: 'sellerType.shopTagline',
    perks: [
      { icon: 'storefront-outline', textKey: 'sellerType.shopPerk1' },
      { icon: 'analytics-outline', textKey: 'sellerType.shopPerk2' },
      { icon: 'ribbon-outline', textKey: 'sellerType.shopPerk3' },
    ],
  },
];

const MODE_TITLE_KEY = { individual: 'sellerType.individual', shop: 'sellerType.shop' };
const kindsFor = (mode) => [mode === 'shop' ? 'store' : 'personal'];
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const formatTime = (value) =>
  value ? new Date(value).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';

/** Mirrors the backend switch rules so the screen can explain a change before it is saved. */
function switchPlan(status, from, to) {
  const leaving = kindsFor(from).filter((kind) => !kindsFor(to).includes(kind));
  const entering = kindsFor(to).filter((kind) => !kindsFor(from).includes(kind));
  const effects = [];
  let blocker = null;
  let needsStore = false;

  for (const kind of leaving) {
    const counts = status.listings?.[kind] || {};
    const label = i18n.t(kind === 'store' ? 'sellerType.kindStore' : 'sellerType.kindPersonal');
    if (!blocker && counts.scheduledDeals) {
      blocker = i18n.t('sellerType.blockerMeetups', { count: counts.scheduledDeals, kind: label });
    } else if (!blocker && counts.pending) {
      blocker = i18n.t('sellerType.blockerPending', { count: counts.pending, kind: label });
    }
    if (kind === 'store') {
      effects.push(
        counts.active
          ? i18n.t('sellerType.effectStoreHiddenPaused', { count: counts.active })
          : i18n.t('sellerType.effectStoreHidden')
      );
    } else if (counts.active) {
      effects.push(i18n.t('sellerType.effectPersonalPaused', { count: counts.active }));
    }
  }

  for (const kind of entering) {
    const counts = status.listings?.[kind] || {};
    if (kind === 'store') {
      if (status.store?.unavailable) {
        blocker = blocker || i18n.t('sellerType.blockerStoreUnavailable');
      } else if (!status.store?.exists) {
        needsStore = true;
      } else if (status.store?.paused) {
        effects.push(
          counts.paused
            ? i18n.t('sellerType.effectStoreBackPaused', { count: counts.paused })
            : i18n.t('sellerType.effectStoreBack')
        );
      }
    } else if (counts.paused) {
      effects.push(i18n.t('sellerType.effectPersonalBack', { count: counts.paused }));
    }
  }

  if (leaving.length) effects.push(i18n.t('sellerType.effectNothingDeleted'));
  return { blocker, needsStore, effects };
}

export default function SellerTypeSelectionScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { user, saveSession } = useAuth();
  const fromSettings = Boolean(route?.params?.fromSettings);
  const current = ['shop', 'both'].includes(user?.sellerTypePreference) ? 'shop' : 'individual';
  const [selected, setSelected] = useState(current);
  const [saving, setSaving] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const [status, setStatus] = useState(null);
  const [statusFailed, setStatusFailed] = useState(false);

  const closeAlert = () => setAlertConfig(null);

  const loadStatus = useCallback(async () => {
    setStatusFailed(false);
    const { data, error } = await api.getSellerMode();
    if (error || !data) {
      setStatusFailed(true);
      return;
    }
    setStatus(data);
  }, []);

  useEffect(() => {
    if (fromSettings) loadStatus();
  }, [fromSettings, loadStatus]);

  const unchanged = fromSettings && selected === current;
  const isUndo = Boolean(status?.undoTarget) && status.undoTarget === selected;
  const cooldownBlocked = fromSettings && !unchanged && Boolean(status) && !status.canChange && !isUndo;
  const plan = fromSettings && status && !unchanged ? switchPlan(status, current, selected) : null;
  const ctaLocked = fromSettings && !unchanged && (!status || cooldownBlocked || Boolean(plan?.blocker));

  const openStoreSetup = () =>
    navigation.navigate(ROUTES.STORE_CATEGORY_SELECTION, { fromSettings, preference: selected });

  const savePreference = async (preference) => {
    const { data, error } = await api.updateMe({ sellerTypePreference: preference });
    if (error) {
      if (data?.code === 'store_required') {
        openStoreSetup();
        return false;
      }
      setAlertConfig(showErrorAlert({ title: t('sellerType.couldNotSwitch'), message: data?.message || error, onConfirm: closeAlert }));
      if (fromSettings) loadStatus();
      return false;
    }
    if (data?.token) await saveSession(data.token, data.user);
    return true;
  };

  const applySwitch = async () => {
    closeAlert();
    setSaving(true);
    try {
      if (await savePreference(selected)) navigation.goBack();
    } finally {
      setSaving(false);
    }
  };

  const confirmSwitch = () => {
    const rule = isUndo
      ? t('sellerType.ruleUndo', { date: formatDate(status.nextChangeAt) })
      : t('sellerType.ruleCooldown', { days: status.cooldownDays, hours: status.undoHours });
    const alert = showWarningAlert({
      title: t('sellerType.switchTo', { mode: t(MODE_TITLE_KEY[selected]) }),
      message: [...plan.effects, rule].join('\n\n'),
      onConfirm: applySwitch,
      onCancel: closeAlert,
    });
    setAlertConfig({ ...alert, primaryButton: { ...alert.primaryButton, text: t('sellerType.switch') } });
  };

  const handleContinue = async () => {
    if (saving) return;
    if (fromSettings && selected === current) {
      navigation.goBack();
      return;
    }
    if (fromSettings) {
      if (ctaLocked) return;
      if (plan.needsStore) openStoreSetup();
      else confirmSwitch();
      return;
    }
    setSaving(true);
    try {
      if (selected === 'individual') {
        if (!(await savePreference('individual'))) return;
        if (fromSettings) navigation.goBack();
        else navigation.replace(ROUTES.PROFILE_SETUP);
        return;
      }
      const { data } = await api.getMyShop();
      if (data?.shop) {
        if (await savePreference(selected)) navigation.goBack();
        return;
      }
      navigation.navigate(ROUTES.STORE_CATEGORY_SELECTION, { fromSettings, preference: selected });
    } finally {
      setSaving(false);
    }
  };

  const selectedMeta = OPTIONS.find((o) => o.key === selected) || OPTIONS[0];
  const selectedTitle = t(selectedMeta.titleKey);
  const ctaLabel = unchanged
    ? t('sellerType.done')
    : cooldownBlocked
      ? t('sellerType.lockedUntil', { date: formatDate(status.nextChangeAt) })
      : fromSettings
        ? isUndo
          ? t('sellerType.switchBackTo', { mode: selectedTitle })
          : t('sellerType.saveAs', { mode: selectedTitle })
        : t('sellerType.continueAs', { mode: selectedTitle });
  const ctaIcon = unchanged ? 'checkmark' : ctaLocked && status ? 'lock-closed' : 'arrow-forward';

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <HeroHeader
        icon="storefront"
        title={fromSettings ? t('sellerType.titleSettings') : t('sellerType.title')}
        subtitle={fromSettings ? t('sellerType.subtitleSettings') : t('sellerType.subtitle')}
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 120 }]} showsVerticalScrollIndicator={false}>
        {OPTIONS.map((option, index) => {
          const active = selected === option.key;
          const isCurrent = fromSettings && current === option.key;
          return (
            <PressableScale
              key={option.key}
              entering={enterUp(index)}
              scaleTo={0.98}
              contentStyle={[styles.option, active && { borderColor: option.tint, backgroundColor: `${option.tint}10` }]}
              onPress={() => setSelected(option.key)}
            >
              <View style={styles.optionTop}>
                <View style={[styles.optionIcon, { backgroundColor: active ? option.tint : `${option.tint}1F` }]}>
                  <Icon name={option.icon} size={24} color={active ? '#FFFFFF' : option.tint} />
                </View>
                <View style={styles.flex1}>
                  <View style={styles.optionTitleRow}>
                    <Text style={styles.optionTitle}>{t(option.titleKey)}</Text>
                    {isCurrent ? (
                      <View style={styles.currentBadge}>
                        <Text style={styles.currentBadgeText}>{t('sellerType.current')}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.optionTagline}>{t(option.taglineKey)}</Text>
                </View>
                <View style={[styles.radio, active && { borderColor: option.tint }]}>
                  {active ? <View style={[styles.radioDot, { backgroundColor: option.tint }]} /> : null}
                </View>
              </View>
              {active ? (
                <View style={styles.perks}>
                  {option.perks.map((perk) => (
                    <View key={perk.textKey} style={styles.perk}>
                      <View style={[styles.perkIcon, { backgroundColor: `${option.tint}1F` }]}>
                        <Icon name={perk.icon} size={14} color={option.tint} />
                      </View>
                      <Text style={styles.perkText}>{t(perk.textKey)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </PressableScale>
          );
        })}

        {fromSettings ? (
          !status ? (
            statusFailed ? (
              <Pressable style={[styles.note, styles.noteWarn]} onPress={loadStatus}>
                <Icon name="refresh" size={16} color={colors.danger} />
                <Text style={styles.noteText}>{t('sellerType.statusFailed')}</Text>
              </Pressable>
            ) : (
              <View style={styles.note}>
                <ActivityIndicator size="small" color={colors.info} />
                <Text style={styles.noteText}>{t('sellerType.checking')}</Text>
              </View>
            )
          ) : (
            <>
              <View style={[styles.note, !status.canChange && styles.noteLock]}>
                <Icon
                  name={status.canChange ? 'time-outline' : 'lock-closed-outline'}
                  size={16}
                  color={status.canChange ? colors.info : colors.warning}
                />
                <Text style={styles.noteText}>
                  {status.canChange
                    ? t('sellerType.canChangeNote', { days: status.cooldownDays, hours: status.undoHours })
                    : `${t('sellerType.changedRecently', { date: formatDate(status.nextChangeAt) })}${
                      status.undoTarget
                        ? ` ${t('sellerType.canStillSwitchBack', {
                          mode: t(MODE_TITLE_KEY[status.undoTarget]),
                          time: formatTime(status.undoUntil),
                        })}`
                        : ''
                    }`}
                </Text>
              </View>
              {plan && !cooldownBlocked ? (
                plan.blocker ? (
                  <View style={[styles.note, styles.noteWarn]}>
                    <Icon name="alert-circle-outline" size={16} color={colors.danger} />
                    <Text style={styles.noteText}>{plan.blocker}</Text>
                  </View>
                ) : plan.needsStore ? (
                  <View style={styles.note}>
                    <Icon name="storefront-outline" size={16} color={colors.info} />
                    <Text style={styles.noteText}>{t('sellerType.noStoreSettings')}</Text>
                  </View>
                ) : plan.effects.length ? (
                  <View style={styles.effects}>
                    <Text style={styles.effectsTitle}>{t('sellerType.whatChanges')}</Text>
                    {plan.effects.map((line) => (
                      <View key={line} style={styles.effectRow}>
                        <View style={styles.effectDot} />
                        <Text style={styles.noteText}>{line}</Text>
                      </View>
                    ))}
                  </View>
                ) : null
              ) : null}
            </>
          )
        ) : selected !== 'individual' ? (
          <View style={styles.note}>
            <Icon name="information-circle-outline" size={16} color={colors.info} />
            <Text style={styles.noteText}>{t('sellerType.noStore')}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 14 }]}>
        <Pressable
          onPress={handleContinue}
          disabled={saving || ctaLocked}
          style={({ pressed }) => [styles.cta, ctaLocked && styles.ctaLocked, pressed && styles.pressed]}
        >
          <LinearGradient
            colors={[selectedMeta.tint, colors.gradientEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.ctaFill}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text style={styles.ctaText}>{ctaLabel}</Text>
                <Icon name={ctaIcon} size={18} color="#FFFFFF" />
              </>
            )}
          </LinearGradient>
        </Pressable>
      </View>

      <AlertModal visible={!!alertConfig} onClose={closeAlert} {...(alertConfig || {})} />
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  flex1: { flex: 1 },
  pressed: { opacity: 0.85 },
  content: { padding: 16, gap: 12 },
  option: {
    padding: 14,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 12,
  },
  optionTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionIcon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  optionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionTitle: { fontSize: 17, fontWeight: '900', color: colors.text },
  optionTagline: { marginTop: 2, fontSize: 12.5, color: colors.textMuted },
  currentBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
    backgroundColor: colors.iconBackground,
  },
  currentBadgeText: { fontSize: 10.5, fontWeight: '800', color: colors.textSecondary },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 12, height: 12, borderRadius: 6 },
  perks: {
    gap: 9,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  perkIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  perkText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.text },
  note: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.pastelBlue,
  },
  noteText: { flex: 1, fontSize: 12.5, lineHeight: 18, color: colors.textSecondary },
  noteLock: { backgroundColor: colors.pastelOrange },
  noteWarn: { backgroundColor: colors.pastelRed },
  effects: {
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  effectsTitle: { fontSize: 13, fontWeight: '800', color: colors.text },
  effectRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  effectDot: { width: 6, height: 6, borderRadius: 3, marginTop: 6, backgroundColor: colors.warning },
  ctaLocked: { opacity: 0.55 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  cta: { borderRadius: 16, overflow: 'hidden' },
  ctaFill: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  ctaText: { fontSize: 16, fontWeight: '900', color: '#FFFFFF' },
});
