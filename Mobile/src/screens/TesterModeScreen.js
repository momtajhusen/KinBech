import { useCallback, useRef } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { dateLocale } from '../i18n';

const TINT = '#7C3AED';

const CHANGES = [
  { key: 'hidden', icon: 'eye-off-outline' },
  { key: 'market', icon: 'storefront-outline' },
  { key: 'chats', icon: 'chatbubbles-outline' },
  { key: 'payments', icon: 'card-outline' },
  { key: 'reviews', icon: 'star-outline' },
];

const FLOW = ['turnedOn', 'quiet', 'testFreely', 'ends'];

const sinceLabel = (value) => {
  if (!value) return '';
  try {
    return new Date(value).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (_) {
    return '';
  }
};

export default function TesterModeScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { user, refreshUser } = useAuth();
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;
  const on = Boolean(user?.isTester);

  useFocusEffect(
    useCallback(() => {
      Promise.resolve(refreshUserRef.current?.()).catch(() => {});
    }, [])
  );

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} style={styles.navBtn}>
          <Icon name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('testerMode.title')}</Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient
          colors={on ? ['#4C1D95', TINT, '#A855F7'] : [colors.gradientStart, colors.gradientEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroCircle} pointerEvents="none" />
          <View style={styles.heroIcon}>
            <Icon name={on ? 'flask' : 'globe-outline'} size={26} color={on ? TINT : colors.gradientStart} />
          </View>
          <Text style={styles.heroTitle}>{on ? t('testerMode.heroOn') : t('testerMode.heroOff')}</Text>
          <Text style={styles.heroSub}>
            {on
              ? user?.testerSince
                ? t('testerMode.heroSubSince', { date: sinceLabel(user.testerSince) })
                : t('testerMode.heroSub')
              : t('testerMode.heroSubOff')}
          </Text>
          {on ? (
            <View style={styles.heroPill}>
              <View style={styles.heroDot} />
              <Text style={styles.heroPillText}>{t('testerMode.sandboxActive')}</Text>
            </View>
          ) : null}
        </LinearGradient>

        {on ? (
          <>
            <Text style={styles.sectionTitle}>{t('testerMode.whatChanges')}</Text>
            <View style={styles.card}>
              {CHANGES.map((item, index) => (
                <View key={item.key} style={[styles.change, index > 0 && styles.changeLine]}>
                  <View style={styles.changeIcon}>
                    <Icon name={item.icon} size={18} color={TINT} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.changeTitle}>{t(`testerMode.changes.${item.key}.title`)}</Text>
                    <Text style={styles.changeSub}>{t(`testerMode.changes.${item.key}.sub`)}</Text>
                  </View>
                </View>
              ))}
            </View>

            <Text style={styles.sectionTitle}>{t('testerMode.howItWorks')}</Text>
            <View style={styles.card}>
              {FLOW.map((step, index) => (
                <View key={step} style={styles.step}>
                  <View style={styles.stepRail}>
                    <View style={[styles.stepNum, index === FLOW.length - 1 && styles.stepNumLast]}>
                      <Text style={styles.stepNumText}>{index + 1}</Text>
                    </View>
                    {index < FLOW.length - 1 ? <View style={styles.stepLine} /> : null}
                  </View>
                  <View style={styles.stepBody}>
                    <Text style={styles.changeTitle}>{t(`testerMode.flow.${step}.title`)}</Text>
                    <Text style={styles.changeSub}>{t(`testerMode.flow.${step}.sub`)}</Text>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.warn}>
              <Icon name="warning-outline" size={18} color={colors.warning} />
              <Text style={styles.warnText}>{t('testerMode.warn')}</Text>
            </View>
          </>
        ) : (
          <View style={styles.card}>
            <View style={styles.change}>
              <View style={[styles.changeIcon, { backgroundColor: colors.glow }]}>
                <Icon name="checkmark-circle-outline" size={18} color={colors.icon} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.changeTitle}>{t('testerMode.nothingToDo')}</Text>
                <Text style={styles.changeSub}>{t('testerMode.nothingToDoSub')}</Text>
              </View>
            </View>
          </View>
        )}

        <Pressable onPress={() => navigation.navigate(ROUTES.CONTACT_US)} style={({ pressed }) => [styles.help, pressed && { opacity: 0.8 }]}>
          <Icon name="chatbubbles-outline" size={17} color={colors.icon} />
          <View style={{ flex: 1 }}>
            <Text style={styles.helpTitle}>{on ? t('testerMode.leaveTitle') : t('testerMode.questions')}</Text>
            <Text style={styles.changeSub}>{t('testerMode.helpSub')}</Text>
          </View>
          <Icon name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>
      </ScrollView>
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
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 14 },
  hero: { borderRadius: 24, padding: 20, overflow: 'hidden', alignItems: 'flex-start' },
  heroCircle: { position: 'absolute', width: 220, height: 220, borderRadius: 110, top: -90, right: -70, backgroundColor: 'rgba(255,255,255,0.09)' },
  heroIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  heroTitle: { marginTop: 14, fontSize: 22, fontWeight: '900', color: '#FFFFFF' },
  heroSub: { marginTop: 4, fontSize: 13, lineHeight: 19, color: 'rgba(255,255,255,0.88)' },
  heroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  heroDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#4ADE80' },
  heroPillText: { fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' },
  sectionTitle: { marginTop: 4, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', color: colors.textMuted },
  card: { paddingHorizontal: 14, paddingVertical: 4, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  change: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  changeLine: { borderTopWidth: 1, borderTopColor: colors.border },
  changeIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${TINT}17` },
  changeTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  changeSub: { marginTop: 2, fontSize: 12.5, lineHeight: 18, color: colors.textMuted },
  step: { flexDirection: 'row', gap: 12 },
  stepRail: { alignItems: 'center', paddingTop: 12 },
  stepNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: TINT },
  stepNumLast: { backgroundColor: colors.warning },
  stepNumText: { fontSize: 12, fontWeight: '900', color: '#FFFFFF' },
  stepLine: { flex: 1, width: 2, marginTop: 4, backgroundColor: `${TINT}33` },
  stepBody: { flex: 1, paddingVertical: 12 },
  warn: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: `${colors.warning}55`,
    backgroundColor: `${colors.warning}12`,
  },
  warnText: { flex: 1, fontSize: 12.5, lineHeight: 18, color: colors.text },
  help: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  helpTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
});
