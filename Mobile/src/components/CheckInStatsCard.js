import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { api } from '../services/api';
import { ROUTES } from '../navigation/helpers';
import { useThemedStyles } from '../theme';
import { CHECKIN_ACCENT } from '../utils/checkIn';

/** Today / this week / this month / unique visitors (this month), plus a 14-day bar strip. */
export function CheckInStatTiles({ stats }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  if (!stats) return null;
  const tiles = [
    ['today', stats.today, t('checkInStats.today')],
    ['week', stats.week, t('checkInStats.week')],
    ['month', stats.month, t('checkInStats.month')],
    ['unique', stats.uniqueVisitors, t('checkInStats.unique')],
  ];
  const max = Math.max(1, ...(stats.daily || []).map((d) => d.count));
  return (
    <>
      <View style={styles.row}>
        {tiles.map(([key, value, label], index) => (
          <View key={key} style={[styles.tile, index > 0 && styles.divider]}>
            <Text style={styles.value}>{value || 0}</Text>
            <Text style={styles.label} numberOfLines={1}>{label}</Text>
          </View>
        ))}
      </View>
      {stats.daily?.length ? (
        <View style={styles.bars} accessibilityLabel={t('checkInStats.last14')}>
          {stats.daily.map((d) => (
            <View key={d.date} style={styles.barSlot}>
              <View style={[styles.bar, { height: 4 + Math.round((d.count / max) * 30) }, d.count === 0 && styles.barEmpty]} />
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

/** Seller dashboard card; tapping opens the check-in QR screen. Shown for shop owners only. */
export default function CheckInStatsCard({ navigation, style }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [stats, setStats] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      api.getMyShopCheckInStats().then(({ data }) => {
        if (alive && data?.stats) setStats(data.stats);
      });
      return () => {
        alive = false;
      };
    }, [])
  );

  if (!stats) return null;
  return (
    <Pressable onPress={() => navigation.navigate(ROUTES.SHOP_CHECKIN_QR)} style={({ pressed }) => [styles.card, style, pressed && { opacity: 0.9 }]}>
      <View style={styles.head}>
        <Icon name="footsteps" size={16} color={CHECKIN_ACCENT} />
        <Text style={styles.title}>{t('checkInStats.title')}</Text>
        <View style={styles.cta}>
          <Icon name="qr-code-outline" size={13} color={CHECKIN_ACCENT} />
          <Text style={styles.ctaText}>{t('checkInStats.showQr')}</Text>
        </View>
      </View>
      <CheckInStatTiles stats={stats} />
      {!stats.total ? <Text style={styles.sub}>{t('checkInStats.emptyHint')}</Text> : null}
    </Pressable>
  );
}

const createStyles = (colors) => ({
  card: { marginHorizontal: 16, marginTop: 10, padding: 14, gap: 10, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flex: 1, fontSize: 14.5, fontWeight: '800', color: colors.text },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: `${CHECKIN_ACCENT}14` },
  ctaText: { fontSize: 11.5, fontWeight: '800', color: CHECKIN_ACCENT },
  row: { flexDirection: 'row' },
  tile: { flex: 1, alignItems: 'center', gap: 2 },
  divider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  value: { fontSize: 20, fontWeight: '900', color: colors.text },
  label: { fontSize: 11, color: colors.textMuted },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 36, gap: 3 },
  barSlot: { flex: 1, justifyContent: 'flex-end' },
  bar: { borderRadius: 3, backgroundColor: CHECKIN_ACCENT },
  barEmpty: { backgroundColor: colors.border },
  sub: { fontSize: 11.5, color: colors.textSecondary, textAlign: 'center' },
});
