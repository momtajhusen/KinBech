import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { api } from '../services/api';
import { useThemedStyles } from '../theme';
import { formatPrice } from '../utils/listing';

/** Seller's group buy results: started, success rate, extra units sold. Hidden until the first one. */
export default function GroupBuyStatsCard({ style }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [stats, setStats] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      api.getGroupBuyStats().then(({ data }) => {
        if (alive && data?.stats) setStats(data.stats);
      });
      return () => {
        alive = false;
      };
    }, [])
  );

  if (!stats || !stats.started) return null;
  const tiles = [
    { key: 'started', icon: 'people-outline', value: String(stats.started), label: t('groupBuy.statsStarted') },
    { key: 'rate', icon: 'trending-up-outline', value: `${stats.successRate}%`, label: t('groupBuy.statsSuccess') },
    { key: 'units', icon: 'cube-outline', value: String(stats.extraUnits), label: t('groupBuy.statsUnits') },
  ];
  return (
    <View style={[styles.card, style]}>
      <View style={styles.head}>
        <Icon name="people" size={16} color="#7C3AED" />
        <Text style={styles.title}>{t('groupBuy.statsTitle')}</Text>
        {stats.forming ? <Text style={styles.live}>{t('groupBuy.statsLive', { count: stats.forming })}</Text> : null}
      </View>
      <View style={styles.row}>
        {tiles.map((tile, index) => (
          <View key={tile.key} style={[styles.tile, index > 0 && styles.divider]}>
            <Icon name={tile.icon} size={14} color="#7C3AED" />
            <Text style={styles.value}>{tile.value}</Text>
            <Text style={styles.label} numberOfLines={1}>{tile.label}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.sub}>
        {t('groupBuy.statsSub', {
          locked: stats.locked,
          expired: stats.expired,
          cancelled: stats.cancelled,
          revenue: formatPrice(stats.groupRevenue),
        })}
      </Text>
    </View>
  );
}

const createStyles = (colors) => ({
  card: { marginHorizontal: 16, marginTop: 10, padding: 14, gap: 10, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flex: 1, fontSize: 14.5, fontWeight: '800', color: colors.text },
  live: { fontSize: 11.5, fontWeight: '800', color: '#7C3AED' },
  row: { flexDirection: 'row' },
  tile: { flex: 1, alignItems: 'center', gap: 2 },
  divider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  value: { fontSize: 18, fontWeight: '900', color: colors.text },
  label: { fontSize: 11, color: colors.textMuted },
  sub: { fontSize: 11.5, color: colors.textSecondary, textAlign: 'center' },
});
