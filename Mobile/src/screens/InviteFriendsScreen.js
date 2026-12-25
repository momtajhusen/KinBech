import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { Linking, Pressable, Share, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import { FormScroll } from '../components/FormScroll';
import { AlertModal, showErrorAlert, showSuccessAlert } from '../components/AlertModal';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { withCached } from '../services/swrCache';
import { getPendingReferral, referralLinkFor } from '../services/referralLink';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';

const STEPS = [
  { key: 'share', icon: 'share-social' },
  { key: 'enter', icon: 'person-add' },
  { key: 'reward', icon: 'flash' },
];

const FAQ = ['boost', 'useCredit', 'oneCode', 'limit', 'expire'];

function formatDate(value, locale) {
  if (!value) return '';
  try {
    return new Date(value).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

export default function InviteFriendsScreen({ navigation }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { user, refreshUser } = useAuth();

  const [loading, setLoading] = useState(true);
  const [referralCode, setReferralCode] = useState(user?.referralCode || '');
  const [featuredCredits, setFeaturedCredits] = useState(user?.featuredCredits || 0);
  const [invitedCount, setInvitedCount] = useState(0);
  const [shareMessage, setShareMessage] = useState('');
  const [referralLink, setReferralLink] = useState('');
  const [history, setHistory] = useState([]);
  const [totals, setTotals] = useState({ completedCount: 0, creditsEarned: 0 });
  const [rules, setRules] = useState({ milestone: 'listing', referrerCredits: 1, inviteeCredits: 1, monthlyCap: 10 });
  const [applyCode, setApplyCode] = useState('');
  const [applying, setApplying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [openFaq, setOpenFaq] = useState(null);
  const [alertConfig, setAlertConfig] = useState(null);
  const copiedTimer = useRef(null);

  const apply = useCallback((data) => {
    setReferralCode(data.referralCode || '');
    setFeaturedCredits(data.featuredCredits || 0);
    setInvitedCount(data.invitedCount || 0);
    setShareMessage(data.shareMessage || '');
    setReferralLink(data.referralLink || referralLinkFor(data.referralCode));
    setHistory(Array.isArray(data.history) ? data.history : []);
    setTotals({ completedCount: data.completedCount || 0, creditsEarned: data.creditsEarned || 0 });
    if (data.rules) setRules((prev) => ({ ...prev, ...data.rules }));
  }, []);

  const load = useCallback(async () => {
    let shown = false;
    setLoading(true);
    const { data, error } = await withCached(({ data: cached }) => {
      shown = true;
      apply(cached);
      setLoading(false);
    }, () => api.getReferral());
    setLoading(false);
    if (error && shown) return;
    if (error) {
      setAlertConfig(
        showErrorAlert({
          title: t('invite.alert.loadError'),
          message: error,
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    apply(data);
  }, [apply]);

  useEffect(() => {
    load();
    getPendingReferral().then((code) => code && setApplyCode((prev) => prev || code));
    return () => clearTimeout(copiedTimer.current);
  }, [load]);

  const link = referralLink || referralLinkFor(referralCode);
  const message = referralCode ? t('invite.shareMessage', { code: referralCode, link }) : shareMessage;
  const goal = t(`invite.goal.${rules.milestone}`, { defaultValue: t('invite.goal.listing') });

  const copyCode = async () => {
    if (!referralCode) return;
    await Clipboard.setStringAsync(referralCode);
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2000);
  };

  const copyLink = async () => {
    if (!link) return;
    await Clipboard.setStringAsync(link);
    setLinkCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setLinkCopied(false), 2000);
  };

  const shareInvite = async () => {
    try {
      await Share.share({ message, url: link || undefined });
    } catch {
      /* ignore cancel */
    }
  };

  const shareWhatsApp = async () => {
    try {
      await Linking.openURL(`whatsapp://send?text=${encodeURIComponent(message)}`);
    } catch {
      shareInvite();
    }
  };

  const shareSms = async () => {
    try {
      await Linking.openURL(`sms:?body=${encodeURIComponent(message)}`);
    } catch {
      shareInvite();
    }
  };

  const handleApply = async () => {
    const code = applyCode.trim();
    if (!code) {
      setAlertConfig(
        showErrorAlert({
          title: t('invite.alert.enterCodeTitle'),
          message: t('invite.alert.enterCodeMsg'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    setApplying(true);
    const { data, error } = await api.applyReferral(code);
    setApplying(false);
    if (error) {
      setAlertConfig(
        showErrorAlert({
          title: t('invite.alert.applyError'),
          message: error,
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    if (data?.user) await refreshUser();
    setApplyCode('');
    setAlertConfig(
      showSuccessAlert({
        title: t('invite.alert.appliedTitle'),
        message: t('invite.alert.appliedMsg'),
        onConfirm: () => setAlertConfig(null),
      })
    );
    load();
  };

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} style={styles.navBtn}>
          <Icon name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{t('invite.title')}</Text>
          <Text style={styles.headerSubtitle}>{t('invite.subtitle')}</Text>
        </View>
      </View>

      <FormScroll contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
        <LinearGradient
          colors={['#064E3B', colors.gradientStart, colors.gradientEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroCircleLg} pointerEvents="none" />
          <View style={styles.heroCircleSm} pointerEvents="none" />
          <View style={styles.heroTop}>
            <View style={styles.heroCopy}>
              <Text style={styles.heroTitle}>{t('invite.heroTitle')}</Text>
              <Text style={styles.heroText}>{t('invite.heroText', { goal })}</Text>
            </View>
            <View style={styles.giftWrap}>
              <Icon name="gift" size={34} color="#F59E0B" />
            </View>
          </View>
          <View style={styles.heroStats}>
            <View style={styles.heroStat}>
              <Text style={styles.heroStatValue}>{invitedCount}</Text>
              <Text style={styles.heroStatLabel}>{t('invite.stat.friends')}</Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatValue}>{featuredCredits}</Text>
              <Text style={styles.heroStatLabel}>{t('invite.stat.credits')}</Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatValue}>{t('invite.hoursShort', { count: featuredCredits * 24 })}</Text>
              <Text style={styles.heroStatLabel}>{t('invite.stat.featuredTime')}</Text>
            </View>
          </View>
        </LinearGradient>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>{t('invite.yourCode')}</Text>
          <View style={styles.ticket}>
            <View style={[styles.ticketNotch, styles.ticketNotchLeft]} />
            <View style={[styles.ticketNotch, styles.ticketNotchRight]} />
            <Text style={styles.codeText} selectable>
              {referralCode || '——'}
            </Text>
            <Pressable
              onPress={copyCode}
              style={({ pressed }) => [styles.copyBtn, copied && styles.copyBtnDone, pressed && styles.pressed]}
            >
              <Icon name={copied ? 'checkmark' : 'copy-outline'} size={15} color={copied ? colors.white : colors.gradientStart} />
              <Text style={[styles.copyText, copied && styles.copyTextDone]}>{copied ? t('invite.copied') : t('invite.copy')}</Text>
            </Pressable>
          </View>

          {link ? (
            <Pressable onPress={copyLink} style={({ pressed }) => [styles.linkRow, pressed && styles.pressed]}>
              <Icon name="link" size={14} color={colors.textMuted} />
              <Text style={styles.linkText} numberOfLines={1}>{link}</Text>
              <Text style={styles.linkCopy}>{linkCopied ? t('invite.copied') : t('invite.copyLink')}</Text>
            </Pressable>
          ) : null}

          <Pressable style={({ pressed }) => [styles.shareMain, pressed && styles.pressed]} onPress={shareInvite}>
            <Icon name="share-social" size={18} color={colors.white} />
            <Text style={styles.shareMainText}>{t('invite.shareInvite')}</Text>
          </Pressable>

          <View style={styles.shareRow}>
            <Pressable style={({ pressed }) => [styles.shareOption, pressed && styles.pressed]} onPress={shareWhatsApp}>
              <View style={[styles.shareIcon, { backgroundColor: '#25D36622' }]}>
                <Icon name="logo-whatsapp" size={18} color="#25D366" />
              </View>
              <Text style={styles.shareOptionText}>WhatsApp</Text>
            </Pressable>
            <Pressable style={({ pressed }) => [styles.shareOption, pressed && styles.pressed]} onPress={shareSms}>
              <View style={[styles.shareIcon, { backgroundColor: `${colors.info}22` }]}>
                <Icon name="chatbubble-ellipses" size={17} color={colors.info} />
              </View>
              <Text style={styles.shareOptionText}>SMS</Text>
            </Pressable>
            <Pressable style={({ pressed }) => [styles.shareOption, pressed && styles.pressed]} onPress={copyLink}>
              <View style={[styles.shareIcon, { backgroundColor: `${colors.warning}22` }]}>
                <Icon name="link" size={18} color={colors.warning} />
              </View>
              <Text style={styles.shareOptionText}>{t('invite.copyLink')}</Text>
            </Pressable>
            <Pressable style={({ pressed }) => [styles.shareOption, pressed && styles.pressed]} onPress={shareInvite}>
              <View style={[styles.shareIcon, { backgroundColor: colors.iconBackground }]}>
                <Icon name="ellipsis-horizontal" size={18} color={colors.textSecondary} />
              </View>
              <Text style={styles.shareOptionText}>{t('invite.more')}</Text>
            </Pressable>
          </View>
        </View>

        <View>
          <View style={styles.sectionHead}>
            <Text style={[styles.sectionTitle, styles.sectionTitleFlat]}>{t('invite.history.title')}</Text>
            {history.length ? (
              <Text style={styles.sectionMeta}>
                {t('invite.history.summary', { done: totals.completedCount, credits: totals.creditsEarned })}
              </Text>
            ) : null}
          </View>
          <View style={styles.card}>
            {history.length ? (
              history.map((row, index) => {
                const done = row.status === 'completed';
                return (
                  <View key={row.id} style={[styles.historyRow, index < history.length - 1 && styles.faqRowBorder]}>
                    <View style={[styles.historyAvatar, done && styles.historyAvatarDone]}>
                      <Icon name={done ? 'checkmark' : 'time-outline'} size={16} color={done ? colors.white : colors.textMuted} />
                    </View>
                    <View style={styles.historyCopy}>
                      <Text style={styles.historyName} numberOfLines={1}>{row.name}</Text>
                      <Text style={styles.historyMeta}>
                        {done
                          ? t('invite.history.completedOn', { date: formatDate(row.completedAt, i18n.language) })
                          : t('invite.history.joinedOn', { date: formatDate(row.joinedAt, i18n.language) })}
                      </Text>
                    </View>
                    <View style={styles.historyRight}>
                      <View style={[styles.historyChip, done ? styles.historyChipDone : styles.historyChipPending]}>
                        <Text style={[styles.historyChipText, done ? styles.historyChipTextDone : styles.historyChipTextPending]}>
                          {done ? t('invite.history.completed') : t('invite.history.pending')}
                        </Text>
                      </View>
                      <Text style={styles.historyCredits}>
                        {done
                          ? row.capped
                            ? t('invite.history.capped')
                            : t('invite.history.credits', { count: row.creditsEarned })
                          : t('invite.history.waiting', { goal })}
                      </Text>
                    </View>
                  </View>
                );
              })
            ) : (
              <Text style={styles.applyHint}>{t('invite.history.empty', { goal })}</Text>
            )}
          </View>
        </View>

        <View>
          <Text style={styles.sectionTitle}>{t('invite.howItWorks')}</Text>
          <View style={styles.card}>
            {STEPS.map((step, index) => (
              <View key={step.key} style={styles.step}>
                <View style={styles.stepRail}>
                  <View style={styles.stepIcon}>
                    <Icon name={step.icon} size={16} color={colors.white} />
                  </View>
                  {index < STEPS.length - 1 ? <View style={styles.stepLine} /> : null}
                </View>
                <View style={styles.stepCopy}>
                  <Text style={styles.stepNumber}>{t('invite.stepNumber', { n: index + 1 })}</Text>
                  <Text style={styles.stepTitle}>
                    {t(`invite.steps.${step.key}.title`, { count: rules.referrerCredits })}
                  </Text>
                  <Text style={styles.stepBody}>
                    {t(`invite.steps.${step.key}.body`, { goal, cap: rules.monthlyCap })}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.boostCard}>
          <View style={styles.boostIcon}>
            <Icon name="flash" size={18} color="#F59E0B" />
          </View>
          <View style={styles.boostCopy}>
            <Text style={styles.boostTitle}>
              {featuredCredits > 0
                ? t('invite.boost.ready', { count: featuredCredits })
                : t('invite.boost.none')}
            </Text>
            <Text style={styles.boostText}>
              {featuredCredits > 0
                ? t('invite.boost.readyHint')
                : t('invite.boost.noneHint', { goal })}
            </Text>
          </View>
          {featuredCredits > 0 ? (
            <Pressable
              style={styles.boostBtn}
              onPress={() => navigation.navigate(ROUTES.MY_LISTINGS, { initialTab: 'active' })}
            >
              <Text style={styles.boostBtnText}>{t('invite.use')}</Text>
            </Pressable>
          ) : null}
        </View>

        {!user?.referredBy ? (
          <View>
            <Text style={styles.sectionTitle}>{t('invite.apply.title')}</Text>
            <View style={styles.card}>
              <Text style={styles.applyHint}>{t('invite.apply.hint', { goal })}</Text>
              <View style={styles.applyRow}>
                <View style={styles.applyInputWrap}>
                  <Icon name="ticket-outline" size={17} color={colors.textMuted} />
                  <TextInput
                    value={applyCode}
                    onChangeText={(text) => setApplyCode(text.toUpperCase())}
                    placeholder={t('invite.apply.placeholder', { example: 'KB12AB34' })}
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    style={styles.applyInput}
                    returnKeyType="done"
                    onSubmitEditing={handleApply}
                  />
                </View>
                <Pressable
                  style={[styles.applyBtn, (!applyCode.trim() || applying) && styles.applyBtnDisabled]}
                  onPress={handleApply}
                  disabled={!applyCode.trim() || applying}
                >
                  <Text style={styles.applyBtnText}>{applying ? t('invite.apply.applying') : t('invite.apply.apply')}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.joinedCard}>
            <Icon name="checkmark-circle" size={18} color={colors.statusActive} />
            <Text style={styles.joinedText}>{t('invite.joined')}</Text>
          </View>
        )}

        <View>
          <Text style={styles.sectionTitle}>{t('invite.questions')}</Text>
          <View style={styles.card}>
            {FAQ.map((faqKey, index) => {
              const open = openFaq === index;
              return (
                <Pressable
                  key={faqKey}
                  onPress={() => setOpenFaq(open ? null : index)}
                  style={[styles.faqRow, index < FAQ.length - 1 && styles.faqRowBorder]}
                >
                  <View style={styles.faqHead}>
                    <Text style={styles.faqQ}>{t(`invite.faq.${faqKey}.q`)}</Text>
                    <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
                  </View>
                  {open ? (
                    <Text style={styles.faqA}>{t(`invite.faq.${faqKey}.a`, { goal, cap: rules.monthlyCap })}</Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </FormScroll>

      <AlertModal visible={!!alertConfig} onClose={() => setAlertConfig(null)} {...(alertConfig || {})} />
      {loading && !shareMessage ? <ScreenSkeleton /> : null}
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  pressed: { opacity: 0.7 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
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
  headerTitleWrap: { flex: 1 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  headerSubtitle: { fontSize: 11.5, color: colors.textMuted },
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 18 },
  hero: {
    borderRadius: 24,
    padding: 18,
    overflow: 'hidden',
  },
  heroCircleLg: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    top: -90,
    right: -60,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  heroCircleSm: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    bottom: -50,
    left: -30,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroCopy: { flex: 1 },
  heroTitle: { fontSize: 22, lineHeight: 28, fontWeight: '900', color: colors.white },
  heroText: { marginTop: 6, fontSize: 12.5, lineHeight: 18, color: 'rgba(255,255,255,0.88)' },
  giftWrap: {
    width: 68,
    height: 68,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    transform: [{ rotate: '-8deg' }],
  },
  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  heroStat: { flex: 1, alignItems: 'center', gap: 2 },
  heroStatValue: { fontSize: 18, fontWeight: '900', color: colors.white },
  heroStatLabel: { fontSize: 10.5, fontWeight: '600', color: 'rgba(255,255,255,0.75)' },
  heroStatDivider: { width: 1, height: 28, backgroundColor: 'rgba(255,255,255,0.18)' },
  card: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  ticket: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: `${colors.gradientStart}88`,
    backgroundColor: `${colors.gradientStart}12`,
    overflow: 'hidden',
  },
  ticketNotch: {
    position: 'absolute',
    top: '50%',
    width: 16,
    height: 16,
    marginTop: -8,
    borderRadius: 8,
    backgroundColor: colors.surface,
  },
  ticketNotchLeft: { left: -9 },
  ticketNotchRight: { right: -9 },
  codeText: { fontSize: 24, fontWeight: '900', letterSpacing: 3, color: colors.price },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  copyBtnDone: { backgroundColor: colors.statusActive, borderColor: colors.statusActive },
  copyText: { fontSize: 12.5, fontWeight: '800', color: colors.gradientStart },
  copyTextDone: { color: colors.white },
  shareMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    marginTop: 14,
    borderRadius: 14,
    backgroundColor: colors.gradientStart,
  },
  shareMainText: { fontSize: 15, fontWeight: '800', color: colors.white },
  shareRow: { flexDirection: 'row', marginTop: 14 },
  shareOption: { flex: 1, alignItems: 'center', gap: 6 },
  shareIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  shareOptionText: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 10 },
  sectionTitleFlat: { marginBottom: 0 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 },
  sectionMeta: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  linkText: { flex: 1, fontSize: 12.5, color: colors.textSecondary },
  linkCopy: { fontSize: 12, fontWeight: '800', color: colors.gradientStart },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  historyAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBackground,
  },
  historyAvatarDone: { backgroundColor: colors.statusActive },
  historyCopy: { flex: 1, gap: 2 },
  historyName: { fontSize: 13.5, fontWeight: '700', color: colors.text },
  historyMeta: { fontSize: 11.5, color: colors.textMuted },
  historyRight: { alignItems: 'flex-end', gap: 4, maxWidth: '45%' },
  historyChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  historyChipDone: { backgroundColor: colors.statusSuccessBg },
  historyChipPending: { backgroundColor: `${colors.warning}22` },
  historyChipText: { fontSize: 11, fontWeight: '800' },
  historyChipTextDone: { color: colors.statusActive },
  historyChipTextPending: { color: colors.warning },
  historyCredits: { fontSize: 11, color: colors.textSecondary, textAlign: 'right' },
  step: { flexDirection: 'row', gap: 12 },
  stepRail: { alignItems: 'center', width: 34 },
  stepIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gradientStart,
  },
  stepLine: { flex: 1, width: 2, marginVertical: 4, borderRadius: 1, backgroundColor: `${colors.gradientStart}55` },
  stepCopy: { flex: 1, paddingBottom: 16 },
  stepNumber: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', color: colors.price },
  stepTitle: { marginTop: 1, fontSize: 14.5, fontWeight: '800', color: colors.text },
  stepBody: { marginTop: 2, fontSize: 12.5, lineHeight: 18, color: colors.textSecondary },
  boostCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: `${colors.warning}55`,
    backgroundColor: `${colors.warning}14`,
  },
  boostIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: `${colors.warning}26`,
  },
  boostCopy: { flex: 1, gap: 2 },
  boostTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  boostText: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  boostBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.warning,
  },
  boostBtnText: { fontSize: 12.5, fontWeight: '800', color: colors.white },
  applyHint: { fontSize: 12.5, lineHeight: 18, color: colors.textSecondary },
  applyRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  applyInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  applyInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: colors.text,
    paddingVertical: 0,
  },
  applyBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gradientStart,
  },
  applyBtnDisabled: { opacity: 0.45 },
  applyBtnText: { fontSize: 14, fontWeight: '800', color: colors.white },
  joinedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.statusSuccessBg,
  },
  joinedText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.text },
  faqRow: { paddingVertical: 12 },
  faqRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  faqHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  faqQ: { flex: 1, fontSize: 13.5, fontWeight: '700', color: colors.text },
  faqA: { marginTop: 6, fontSize: 12.5, lineHeight: 18, color: colors.textSecondary },
});
