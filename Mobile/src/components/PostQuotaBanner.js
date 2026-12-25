import { Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { useTheme, useThemedStyles } from '../theme';
import { timeUntil } from '../hooks/usePostQuota';

const MAX_DOTS = 10;

/** "3 of 5 posts left today" strip at the top of the Sell screens. Hidden when there is no limit. */
export default function PostQuotaBanner({ quota, onUpgrade }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  if (!quota) return null;

  if (quota.unlimited) {
    if (!quota.plan) return null;
    return (
      <View style={[styles.card, styles.planCard]}>
        <View style={[styles.icon, { backgroundColor: colors.glow }]}>
          <Icon name="rocket" size={14} color={colors.icon} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title}>{t('postQuota.planName', { name: quota.plan.name })}</Text>
          <Text style={styles.sub}>{t('postQuota.unlimitedUntil', { date: new Date(quota.plan.endsAt).toDateString() })}</Text>
        </View>
      </View>
    );
  }

  const { limit, used, remaining } = quota;
  const out = remaining <= 0;
  const low = !out && remaining <= Math.max(1, Math.floor(limit * 0.2));
  const tone = out ? colors.error : low ? colors.warning : colors.primary;
  const wait = timeUntil(quota.resetsAt);
  const canUpgrade = quota.source !== 'custom';
  const showDots = limit <= MAX_DOTS;

  return (
    <View style={[styles.card, styles.cardMeter, { borderColor: `${tone}40` }, out && styles.cardOut]}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: `${tone}1F` }]}>
          <Icon name={out ? 'lock-closed' : 'flash'} size={14} color={tone} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {out ? t('postQuota.limitReached') : (
              <>
                <Text style={{ color: tone }}>{remaining}</Text>
                {t('postQuota.ofLeftToday', { count: limit })}
              </>
            )}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {out
              ? t('postQuota.nextFreeIn', { time: wait || t('postQuota.hours24') })
              : quota.source === 'plan' && quota.plan
                ? t('postQuota.planResets', { name: quota.plan.name })
                : t('postQuota.freesUp')}
          </Text>
        </View>
        {canUpgrade ? (
          <Pressable onPress={onUpgrade} hitSlop={6} style={({ pressed }) => [pressed && { opacity: 0.8 }]}>
            <LinearGradient colors={out ? ['#F59E0B', '#EA580C'] : colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
              <Icon name="rocket-outline" size={12} color="#FFFFFF" />
              <Text style={styles.ctaText}>{out ? t('postQuota.upgrade') : t('postQuota.getMore')}</Text>
            </LinearGradient>
          </Pressable>
        ) : null}
      </View>

      {showDots ? (
        <View style={styles.dots}>
          {Array.from({ length: limit }).map((_, index) => (
            <View key={index} style={[styles.dot, { backgroundColor: index < used ? tone : colors.border }]} />
          ))}
        </View>
      ) : (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.min(100, (used / limit) * 100)}%`, backgroundColor: tone }]} />
        </View>
      )}
    </View>
  );
}

const createStyles = (colors) => ({
  // The screen already pads the top; the card sits a little into that padding.
  card: {
    marginHorizontal: 2,
    marginTop: -4,
    marginBottom: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  // Room under the text for the usage meter along the bottom edge.
  cardMeter: { paddingBottom: 13 },
  cardOut: {
    borderColor: `${colors.error}55`,
    backgroundColor: `${colors.error}0D`,
  },
  planCard: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  icon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 13, fontWeight: '800', color: colors.text },
  sub: { marginTop: 1, fontSize: 11, color: colors.textMuted },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  ctaText: { fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' },
  dots: { position: 'absolute', left: 10, right: 10, bottom: 5, flexDirection: 'row', gap: 3 },
  dot: { flex: 1, height: 3, borderRadius: 2 },
  track: { position: 'absolute', left: 10, right: 10, bottom: 5, height: 3, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2 },
});
