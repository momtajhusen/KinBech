import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { api } from '../services/api';
import { useThemedStyles } from '../theme';
import { formatPrice } from '../utils/listing';
import { FLASH_ACCENT } from '../utils/flashDeal';

/** Seller's flash deal results: deals run, units sold and revenue during deals. Hidden until the first one. */
export default function FlashDealStatsCard({ style }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [stats, setStats] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      api.getFlashDealStats().then(({ data }) => {
        if (alive && data?.stats) setStats(data.stats);
      });
      return () => {
        alive = false;
      };
    }, [])
  );

  if (!stats || !(stats.run || stats.active || stats.scheduled)) return null;
  const tiles = [
    { key: 'run', icon: 'flash-outline', value: String(stats.run), label: t('flashDeal.statsRun') },
    { key: 'units', icon: 'cube-outline', value: String(stats.unitsSold), label: t('flashDeal.statsUnits') },
    { key: 'revenue', icon: 'cash-outline', value: formatPrice(stats.revenue), label: t('flashDeal.statsRevenue') },
  ];
  return (
    <View style={[styles.card, style]}>
      <View style={styles.head}>
        <Icon name="flash" size={16} color={FLASH_ACCENT} />
        <Text style={styles.title}>{t('flashDeal.statsTitle')}</Text>
        {stats.active ? <Text style={styles.live}>{t('flashDeal.statsLive')}</Text> : null}
      </View>
      <View style={styles.row}>
        {tiles.map((tile, index) => (
          <View key={tile.key} style={[styles.tile, index > 0 && styles.divider]}>
            <Icon name={tile.icon} size={14} color={FLASH_ACCENT} />
            <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{tile.value}</Text>
            <Text style={styles.label} numberOfLines={1}>{tile.label}</Text>
          </View>
        ))}
      </View>
      {stats.scheduled || stats.cancelled ? (
        <Text style={styles.sub}>{t('flashDeal.statsSub', { scheduled: stats.scheduled, cancelled: stats.cancelled })}</Text>
      ) : null}
    </View>
  );
}

const createStyles = (colors) => ({
  card: { marginHorizontal: 16, marginTop: 10, padding: 14, gap: 10, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flex: 1, fontSize: 14.5, fontWeight: '800', color: colors.text },
  live: { fontSize: 11.5, fontWeight: '800', color: FLASH_ACCENT },
  row: { flexDirection: 'row' },
  tile: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  divider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  value: { fontSize: 18, fontWeight: '900', color: colors.text },
  label: { fontSize: 11, color: colors.textMuted },
  sub: { fontSize: 11.5, color: colors.textSecondary, textAlign: 'center' },
});
