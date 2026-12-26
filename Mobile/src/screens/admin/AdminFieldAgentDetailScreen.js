import { useEffect, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AdminHeader } from '../../components/admin/AdminKit';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { useAdminTheme as useTheme } from '../../components/admin/adminTheme';
import { resolveMediaUrl } from '../../utils/listing';

export default function AdminFieldAgentDetailScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [detail, setDetail] = useState(null);
  const [visit, setVisit] = useState(null);

  useEffect(() => {
    api.adminAgentDetail(route.params.agentId).then(({ data }) => setDetail(data));
  }, [route.params.agentId]);

  const openVisit = async (id) => {
    const { data } = await api.adminVisit(id);
    setVisit(data);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AdminHeader icon="person" title={detail?.agent?.name || t('adminAgents.detail')} subtitle={detail?.agent?.phone} onBack={() => (visit ? setVisit(null) : navigation.goBack())} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        {visit ? (
          <>
            <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 8 }}>{visit.visit?.shopName || visit.visit?.targetName}</Text>
            <Text style={{ color: colors.textMuted }}>GPS start: {visit.visit?.startGeo?.lat}, {visit.visit?.startGeo?.lng}</Text>
            <Text style={{ color: colors.textMuted, marginBottom: 8 }}>GPS end: {visit.visit?.endGeo?.lat}, {visit.visit?.endGeo?.lng} {visit.visit?.gpsFar ? '· FAR' : ''}</Text>
            {(visit.visit?.steps || []).map((step) => (
              <View key={step.key} style={{ marginBottom: 8 }}>
                <Text style={{ color: colors.text }}>{step.done ? '✓' : '○'} {step.key} · {step.doneAt ? new Date(step.doneAt).toLocaleString() : ''}</Text>
                {step.photoUrl ? <Image source={{ uri: resolveMediaUrl(step.photoUrl) }} style={{ width: 160, height: 100, borderRadius: 8, marginTop: 4 }} /> : null}
              </View>
            ))}
            {(visit.timeline || []).map((event) => (
              <Text key={event.id} style={{ color: colors.textMuted }}>{event.type} · {event.byName} · {event.at ? new Date(event.at).toLocaleString() : ''}</Text>
            ))}
          </>
        ) : (
          <>
            <Text style={{ color: colors.text, marginBottom: 8 }}>
              {t('adminAgents.visits')}: {detail?.agent?.performance?.visits || 0}
              {' · '}{t('adminAgents.completion')}: {detail?.agent?.performance?.completionRate || 0}%
              {' · '}{t('adminAgents.avgTime')}: {detail?.agent?.performance?.avgMinutes || 0} min
            </Text>
            <Text style={{ color: colors.textMuted, marginBottom: 8 }}>
              {t('adminAgents.streak')}: {detail?.agent?.streak?.current || 0}
              {' · '}{detail?.agent?.trainingPassed ? t('adminAgents.trained') : t('adminAgents.needsTraining')}
              {' · '}{t('adminAgents.points')}: {detail?.agent?.monthPoints || 0}
              {detail?.agent?.monthBadge === 'top' ? ` · ${t('adminAgents.topBadge')}` : ''}
            </Text>
            <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 8 }}>{t('agent.duty')}</Text>
            {(detail?.route?.route || []).map((stop) => (
              <Text key={stop.id} style={{ color: colors.textMuted }}>{stop.order}. {stop.name} · {stop.area || stop.category}</Text>
            ))}
            {(detail?.duty || []).map((row) => (
              <Text key={row.id} style={{ color: colors.textMuted }}>{(row.categories || []).join(', ')} · {(row.areas || []).join(', ')}</Text>
            ))}
            {(detail?.categoryProgress || []).map((row) => (
              <Text key={row.category} style={{ color: colors.textMuted }}>{row.category}: {row.planned}/{row.onboarded}/{row.complete}</Text>
            ))}
            <Text style={{ color: colors.text, fontWeight: '700', marginVertical: 8 }}>{t('adminAgents.visits')}</Text>
            {(detail?.visits || []).map((row) => (
              <PressableScale key={row.id} onPress={() => openVisit(row.id)} style={{ backgroundColor: colors.surface, borderRadius: 12, padding: 12, marginBottom: 8 }}>
                <Text style={{ color: colors.text }}>{row.shopName || row.targetName || row.shopkeeperName}</Text>
                <Text style={{ color: colors.textMuted }}>{row.status} · {row.startedAt ? new Date(row.startedAt).toLocaleString() : ''}</Text>
              </PressableScale>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}
