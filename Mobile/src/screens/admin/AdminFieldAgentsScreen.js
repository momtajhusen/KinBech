import { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AdminHeader } from '../../components/admin/AdminKit';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useAdminStyles as useThemedStyles, useAdminTheme as useTheme } from '../../components/admin/adminTheme';

export default function AdminFieldAgentsScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(() => ({ flex: { flex: 1 } }));
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const canManage = user?.role === 'super_admin';
  const [agents, setAgents] = useState([]);
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [tab, setTab] = useState('agents');
  const [targets, setTargets] = useState([]);
  const [shops, setShops] = useState([]);
  const [follow, setFollow] = useState([]);
  const [plan, setPlan] = useState({ name: '', category: '', area: '', phone: '' });

  const load = useCallback(async () => {
    const [a, m, s, f] = await Promise.all([
      api.adminAgents(),
      api.adminMarketTargets(),
      api.adminOnboardedShops(),
      api.adminFollowUps(),
    ]);
    setAgents(a.data?.agents || []);
    setTargets(m.data?.targets || []);
    setShops(s.data?.shops || []);
    setFollow(f.data?.items || []);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const addAgent = async () => {
    const payload = phone.includes('@') ? { email: phone, area } : { phone, area };
    const { error } = await api.adminCreateAgent(payload);
    if (error) return Alert.alert(t('adminAgents.add'), error);
    setPhone('');
    load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AdminHeader icon="people" title={t('adminAgents.title')} subtitle={t('adminAgents.subtitle')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {['agents', 'plan', 'onboarded', 'follow'].map((key) => (
            <PressableScale key={key} onPress={() => setTab(key)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: tab === key ? colors.primary : colors.surface }}>
              <Text style={{ color: tab === key ? '#fff' : colors.text }}>{t(`adminAgents.${key === 'agents' ? 'title' : key === 'plan' ? 'plan' : key === 'onboarded' ? 'onboarded' : 'follow'}`)}</Text>
            </PressableScale>
          ))}
        </View>

        {tab === 'agents' ? (
          <>
            {canManage ? (
              <View style={{ marginBottom: 16 }}>
                <TextInput placeholder={t('adminAgents.phone')} placeholderTextColor={colors.textMuted} value={phone} onChangeText={setPhone} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 }} />
                <TextInput placeholder={t('adminAgents.area')} placeholderTextColor={colors.textMuted} value={area} onChangeText={setArea} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 }} />
                <PressableScale onPress={addAgent} style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 12 }}>
                  <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>{t('adminAgents.add')}</Text>
                </PressableScale>
              </View>
            ) : null}
            {agents.map((agent) => (
              <PressableScale
                key={agent.id}
                onPress={() => navigation.navigate('AdminFieldAgentDetail', { agentId: agent.id })}
                style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}
              >
                <Text style={{ color: colors.text, fontWeight: '700' }}>{agent.name}</Text>
                <Text style={{ color: colors.textMuted }}>{agent.phone} · {agent.active ? t('adminAgents.on') : t('adminAgents.off')}</Text>
                <Text style={{ color: colors.textMuted }}>{t('adminAgents.today')}: {agent.stats?.todayVisits || 0} · {t('adminAgents.week')}: {agent.stats?.weekVisits || 0}</Text>
                {canManage ? (
                  <PressableScale onPress={async () => { await api.adminPatchAgent(agent.id, { active: !agent.active }); load(); }}>
                    <Text style={{ color: colors.primary, marginTop: 6 }}>{agent.active ? t('adminAgents.off') : t('adminAgents.on')}</Text>
                  </PressableScale>
                ) : null}
              </PressableScale>
            ))}
          </>
        ) : null}

        {tab === 'plan' ? (
          <>
            {canManage ? (
              <View style={{ marginBottom: 12 }}>
                <TextInput placeholder="Name" placeholderTextColor={colors.textMuted} value={plan.name} onChangeText={(name) => setPlan((p) => ({ ...p, name }))} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 }} />
                <TextInput placeholder="Category" placeholderTextColor={colors.textMuted} value={plan.category} onChangeText={(category) => setPlan((p) => ({ ...p, category }))} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 }} />
                <TextInput placeholder="Area" placeholderTextColor={colors.textMuted} value={plan.area} onChangeText={(areaValue) => setPlan((p) => ({ ...p, area: areaValue }))} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 }} />
                <PressableScale onPress={async () => { await api.adminCreateMarketTarget(plan); setPlan({ name: '', category: '', area: '', phone: '' }); load(); }} style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 12 }}>
                  <Text style={{ color: '#fff', textAlign: 'center' }}>{t('adminAgents.plan')}</Text>
                </PressableScale>
              </View>
            ) : null}
            {targets.map((target) => (
              <View key={target.id} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{target.name || target.category}</Text>
                <Text style={{ color: colors.textMuted }}>{target.category} · {target.area} · {target.status} · {target.assignedName || '—'}</Text>
                {canManage && agents[0] ? (
                  <PressableScale onPress={async () => { await api.adminPatchMarketTarget(target.id, { assignedTo: target.assignedTo ? '' : agents[0].userId }); load(); }}>
                    <Text style={{ color: colors.primary, marginTop: 6 }}>{target.assignedTo ? 'Unassign' : `Assign ${agents[0].name}`}</Text>
                  </PressableScale>
                ) : null}
              </View>
            ))}
          </>
        ) : null}

        {tab === 'onboarded' ? shops.map((shop) => (
          <View key={shop.id} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{shop.name}</Text>
            <Text style={{ color: colors.textMuted }}>{shop.agentName} · {shop.onboardingStatus} · {shop.interest || '—'}</Text>
          </View>
        )) : null}

        {tab === 'follow' ? follow.map((item) => (
          <View key={item.visitId} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{item.shopName}</Text>
            <Text style={{ color: colors.textMuted }}>{item.agentName} · {item.nextVisitAt ? String(item.nextVisitAt).slice(0, 10) : ''}</Text>
          </View>
        )) : null}
      </ScrollView>
    </View>
  );
}
