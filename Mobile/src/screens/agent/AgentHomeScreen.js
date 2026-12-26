import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { useTheme } from '../../theme';
import { startAgentVisitWorker } from '../../services/agentVisitWorker';
import { setAgentMode } from '../../utils/agentMode';
import { resetToMain } from '../../navigation/navigationRef';

export default function AgentHomeScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    startAgentVisitWorker();
    const { data: home } = await api.agentHome();
    if (home) setData(home);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const card = { backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text }}>{t('agent.home')}</Text>
        <PressableScale onPress={async () => { await setAgentMode(false); resetToMain(); }}>
          <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('agent.marketplace')}</Text>
        </PressableScale>
      </View>

      <View style={card}>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 6 }}>{t('agent.duty')}</Text>
        {(data?.duty || []).length ? data.duty.map((row) => (
          <Text key={row.id} style={{ color: colors.textMuted, marginBottom: 4 }}>
            {(row.categories || []).join(', ') || t('agent.anyCategory')}
            {row.areas?.length ? ` · ${row.areas.join(', ')}` : ''}
            {row.targetShops ? ` · ${row.targetShops}` : ''}
          </Text>
        )) : <Text style={{ color: colors.textMuted }}>{t('agent.noDuty')}</Text>}
      </View>

      <View style={card}>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>{t('agent.todayWork')}</Text>
        <Text style={{ color: colors.text }}>{t('agent.due')}: {data?.today?.dueVisits || 0}</Text>
        <Text style={{ color: colors.text }}>{t('agent.drafts')}: {data?.today?.draftVisits || 0}</Text>
        <Text style={{ color: colors.text }}>{t('agent.followUps')}: {data?.today?.followUps || 0}</Text>
      </View>

      <View style={card}>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>{t('agent.progress')}</Text>
        {(data?.categoryProgress || []).map((row) => (
          <Text key={row.category} style={{ color: colors.textMuted, marginBottom: 4 }}>
            {row.category}: {row.planned} / {row.onboarded} / {row.complete}
          </Text>
        ))}
      </View>

      {(data?.drafts || []).map((visit) => (
        <PressableScale key={visit.id} onPress={() => navigation.navigate('AgentVisit', { visitId: visit.id })} style={card}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.resume')}</Text>
          <Text style={{ color: colors.textMuted }}>{visit.shopName || visit.targetName || visit.shopkeeperName}</Text>
        </PressableScale>
      ))}

      {(data?.dueToday || []).map((visit) => (
        <PressableScale key={visit.id} onPress={() => navigation.navigate('AgentVisit', { targetId: visit.target, shopId: visit.shop })} style={card}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.due')}</Text>
          <Text style={{ color: colors.textMuted }}>{visit.shopName || visit.targetName}</Text>
        </PressableScale>
      ))}
    </ScrollView>
  );
}
