import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { useTheme } from '../../theme';

export default function AgentShopDetailScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(null);

  useEffect(() => {
    api.agentShop(route.params.shopId).then(({ data: row }) => setData(row));
  }, [route.params.shopId]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}>
      <PressableScale onPress={() => navigation.goBack()}><Text style={{ color: colors.primary }}>←</Text></PressableScale>
      <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, marginVertical: 8 }}>{data?.shop?.name || t('agent.shops')}</Text>
      <Text style={{ color: colors.textMuted, marginBottom: 12 }}>{data?.shop?.onboardingStatus} · {t('agent.items', { count: data?.shop?.itemCount || 0 })}</Text>
      <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>{t('agent.timeline')}</Text>
      {(data?.timeline || []).map((event) => (
        <Text key={event.id} style={{ color: colors.textMuted, marginBottom: 6 }}>
          {event.type} · {event.byName || '—'} · {event.at ? new Date(event.at).toLocaleString() : ''}
        </Text>
      ))}
    </ScrollView>
  );
}
