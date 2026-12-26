import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { io } from 'socket.io-client';
import { api, getAuthToken } from '../services/api';
import { getApiBaseUrl } from '../config/apiUrl';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { formatPrice } from '../utils/listing';

const COLOR = { green: '#1B8A4A', yellow: '#B8860B', red: '#C0392B' };

function timeLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString();
}

export default function LiveDemandScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [board, setBoard] = useState({ enabled: false, muted: false, cards: [] });
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    const { data, error: err } = await api.getMyDemandBoard();
    if (err) {
      setError(err);
      setLoading(false);
      return;
    }
    setError('');
    setBoard({
      enabled: data?.enabled === true,
      muted: data?.muted === true,
      cards: Array.isArray(data?.cards) ? data.cards : [],
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const token = getAuthToken();
    const base = getApiBaseUrl();
    if (!token || !base) return undefined;
    const socket = io(base, { auth: { token }, path: '/socket.io', transports: ['websocket'] });
    socket.on('demand:new', () => load());
    return () => socket.close();
  }, [load]);

  const toggleMute = async () => {
    const { data, error: err } = await api.setDemandMute(!board.muted);
    if (!err) setBoard((prev) => ({ ...prev, muted: data?.muted === true }));
  };

  const comeOver = async (card) => {
    setBusyId(card.id);
    const { error: err } = await api.replyDemandComeOver(card.id);
    setBusyId('');
    if (!err) load();
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <ThemeStatusBar />
      <Pressable onPress={() => navigation.goBack()} style={styles.back}>
        <Text style={styles.backText}>{t('liveDemand.back')}</Text>
      </Pressable>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}>
        <Text style={styles.title}>{t('liveDemand.title')}</Text>
        <Text style={styles.hint}>{t('liveDemand.hint')}</Text>
        <Pressable onPress={toggleMute} style={styles.muteBtn}>
          <Text style={styles.muteText}>{board.muted ? t('liveDemand.unmute') : t('liveDemand.mute')}</Text>
        </Pressable>
        {loading ? <ActivityIndicator color={colors.primary} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!loading && !board.enabled ? <Text style={styles.hint}>{t('liveDemand.off')}</Text> : null}
        {!loading && board.enabled && !board.cards.length ? <Text style={styles.hint}>{t('liveDemand.empty')}</Text> : null}
        {board.cards.map((card) => (
          <View key={card.id} style={[styles.card, { borderLeftColor: COLOR[card.color] || colors.border }]}>
            <Text style={styles.query}>{card.query}</Text>
            <Text style={styles.meta}>{card.category || t('liveDemand.noCategory')}</Text>
            <Text style={styles.meta}>{card.distanceLabel} · {timeLabel(card.createdAt)}</Text>
            <Text style={[styles.label, { color: COLOR[card.color] || colors.text }]}>
              {card.label}{card.past ? ` · ${t('liveDemand.past')}` : ''}
            </Text>
            {card.color === 'red' ? (
              <>
                <Text style={styles.meta}>{t('liveDemand.weekCount', { count: card.weeklyCount || 0 })}</Text>
                <Pressable
                  style={styles.action}
                  onPress={() => navigation.navigate(ROUTES.SHOP_POST_LISTING, {
                    prefillTitle: card.query,
                    prefillCategory: card.category,
                  })}
                >
                  <Text style={styles.actionText}>{t('liveDemand.addItem')}</Text>
                </Pressable>
              </>
            ) : (
              <>
                {card.itemTitle ? (
                  <Text style={styles.meta}>
                    {card.itemTitle}{card.itemPrice != null ? ` · ${formatPrice(card.itemPrice)}` : ''}
                  </Text>
                ) : null}
                <Pressable
                  style={styles.action}
                  disabled={card.replied || busyId === card.id}
                  onPress={() => comeOver(card)}
                >
                  <Text style={styles.actionText}>
                    {card.replied ? t('liveDemand.replied') : t('liveDemand.comeOver')}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  back: { paddingHorizontal: 16, marginBottom: 4 },
  backText: { color: colors.primary, fontWeight: '700' },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  hint: { color: colors.textMuted, marginTop: 6, marginBottom: 12 },
  error: { color: colors.danger || '#C0392B', marginBottom: 8 },
  muteBtn: { alignSelf: 'flex-start', marginBottom: 12, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.card },
  muteText: { color: colors.text, fontWeight: '700' },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 12, borderLeftWidth: 5 },
  query: { color: colors.text, fontWeight: '800', fontSize: 17 },
  meta: { color: colors.textMuted, marginTop: 4 },
  label: { marginTop: 6, fontWeight: '800' },
  action: { marginTop: 10, alignSelf: 'flex-start', backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 },
  actionText: { color: '#fff', fontWeight: '800' },
});
