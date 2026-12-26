import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, ScrollView, Text, TextInput, View } from 'react-native';
import { resolveMediaUrl } from '../../utils/listing';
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
  const [performance, setPerformance] = useState([]);
  const [routeAgentId, setRouteAgentId] = useState('');
  const [routePlan, setRoutePlan] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [randomReview, setRandomReview] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [reviewNote, setReviewNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [a, m, s, f, p, board, photos, fence] = await Promise.all([
      api.adminAgents(),
      api.adminMarketTargets(),
      api.adminOnboardedShops(),
      api.adminFollowUps(),
      api.adminAgentPerformance(),
      api.adminAgentLeaderboard(),
      api.adminAgentPhotoReviews({ status: 'pending' }),
      api.adminAgentAlerts(),
    ]);
    setLoading(false);
    const fail = a.error || m.error || board.error;
    if (fail) setError(fail);
    else setError('');
    setAgents(a.data?.agents || []);
    setTargets(m.data?.targets || []);
    setShops(s.data?.shops || []);
    setFollow(f.data?.items || []);
    setPerformance(p.data?.agents || []);
    setLeaderboard(board.data?.agents || []);
    setReviews(photos.data?.reviews || []);
    setAlerts(fence.data?.alerts || []);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const loadRoute = async (agentId) => {
    setRouteAgentId(agentId);
    if (!agentId) {
      setRoutePlan(null);
      return;
    }
    const { data } = await api.adminAgentRoutes(agentId);
    setRoutePlan(data || null);
  };

  const openRouteMaps = () => {
    const stops = routePlan?.route || [];
    if (!stops.length) return;
    const destination = `${stops[stops.length - 1].lat},${stops[stops.length - 1].lng}`;
    const waypoints = stops.slice(0, -1).map((stop) => `${stop.lat},${stop.lng}`).join('|');
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}${waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : ''}`;
    Linking.openURL(url).catch(() => Alert.alert(t('adminAgents.route'), t('adminAgents.mapFailed')));
  };

  const tabLabel = (key) => {
    if (key === 'agents') return t('adminAgents.title');
    if (key === 'plan') return t('adminAgents.plan');
    if (key === 'route') return t('adminAgents.route');
    if (key === 'performance') return t('adminAgents.performance');
    if (key === 'ranking') return t('adminAgents.ranking');
    if (key === 'photos') return t('adminAgents.photos');
    if (key === 'alerts') return t('adminAgents.alerts');
    if (key === 'onboarded') return t('adminAgents.onboarded');
    return t('adminAgents.follow');
  };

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
          {['agents', 'ranking', 'photos', 'alerts', 'plan', 'route', 'performance', 'onboarded', 'follow'].map((key) => (
            <PressableScale key={key} onPress={() => setTab(key)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: tab === key ? colors.primary : colors.surface }}>
              <Text style={{ color: tab === key ? '#fff' : colors.text }}>{tabLabel(key)}</Text>
            </PressableScale>
          ))}
        </View>

        {loading ? <ActivityIndicator color={colors.primary} style={{ marginBottom: 12 }} /> : null}
        {error ? (
          <View style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 12 }}>
            <Text style={{ color: colors.text }}>{error}</Text>
            <PressableScale onPress={load}><Text style={{ color: colors.primary, marginTop: 8 }}>{t('adminAgents.retry')}</Text></PressableScale>
          </View>
        ) : null}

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
            {!loading && !agents.length ? <Text style={{ color: colors.textMuted }}>{t('adminAgents.emptyAgents')}</Text> : null}
            {agents.map((agent) => (
              <PressableScale
                key={agent.id}
                onPress={() => navigation.navigate('AdminFieldAgentDetail', { agentId: agent.id })}
                style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}
              >
                <Text style={{ color: colors.text, fontWeight: '700' }}>{agent.name}</Text>
                <Text style={{ color: colors.textMuted }}>{agent.phone} · {agent.active ? t('adminAgents.on') : t('adminAgents.off')}</Text>
                <Text style={{ color: colors.textMuted }}>{t('adminAgents.today')}: {agent.stats?.todayVisits || 0} · {t('adminAgents.week')}: {agent.stats?.weekVisits || 0}</Text>
                <Text style={{ color: colors.textMuted }}>{t('adminAgents.streak')}: {agent.streak?.current || 0} · {agent.trainingPassed ? t('adminAgents.trained') : t('adminAgents.needsTraining')}</Text>
                <PressableScale onPress={() => { setTab('route'); loadRoute(agent.userId); }}>
                  <Text style={{ color: colors.primary, marginTop: 6 }}>{t('adminAgents.route')}</Text>
                </PressableScale>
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

        {tab === 'route' ? (
          <>
            <Text style={{ color: colors.textMuted, marginBottom: 8 }}>{t('adminAgents.routeHint')}</Text>
            {agents.map((agent) => (
              <PressableScale key={agent.id} onPress={() => loadRoute(agent.userId)} style={{ backgroundColor: routeAgentId === agent.userId ? colors.primary : colors.surface, borderRadius: 12, padding: 10, marginBottom: 8 }}>
                <Text style={{ color: routeAgentId === agent.userId ? '#fff' : colors.text }}>{agent.name}</Text>
              </PressableScale>
            ))}
            {routePlan ? (
              <>
                <Text style={{ color: colors.text, marginVertical: 8 }}>{routePlan.stopCount || 0} · {routePlan.totalKm || 0} km</Text>
                {(routePlan.route || []).map((stop) => (
                  <View key={stop.id} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{stop.order}. {stop.name}</Text>
                    <Text style={{ color: colors.textMuted }}>{stop.area || stop.category} · {stop.lat}, {stop.lng}</Text>
                  </View>
                ))}
                {(routePlan.unmapped || []).map((stop) => (
                  <Text key={stop.id} style={{ color: colors.textMuted, marginBottom: 4 }}>{stop.name} · {t('adminAgents.noPin')}</Text>
                ))}
                {(routePlan.route || []).length ? (
                  <PressableScale onPress={openRouteMaps} style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 12, marginTop: 8 }}>
                    <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>{t('adminAgents.openMaps')}</Text>
                  </PressableScale>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}

        {tab === 'ranking' ? (
          <>
            {!leaderboard.length ? <Text style={{ color: colors.textMuted }}>{t('adminAgents.emptyRanking')}</Text> : null}
            {leaderboard.map((agent) => (
              <View key={agent.id} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
                <Text style={{ color: colors.text, fontWeight: '800' }}>#{agent.rank} {agent.name} {agent.badge === 'top' ? `· ${t('adminAgents.topBadge')}` : ''}</Text>
                <Text style={{ color: colors.textMuted }}>{t('adminAgents.points')}: {agent.points || 0} · {t('adminAgents.streak')}: {agent.currentStreak || 0}</Text>
              </View>
            ))}
          </>
        ) : null}

        {tab === 'photos' ? (
          <>
            <PressableScale
              onPress={async () => {
                const { data, error: fail } = await api.adminRandomAgentPhoto();
                if (fail) return Alert.alert(t('adminAgents.photos'), fail);
                setRandomReview(data?.review || null);
                setReviewNote('');
              }}
              style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 12, marginBottom: 12 }}
            >
              <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>{t('adminAgents.randomPhoto')}</Text>
            </PressableScale>
            {randomReview ? (
              <View style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 12 }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{randomReview.agentName} · {randomReview.stepKey}</Text>
                <Image source={{ uri: resolveMediaUrl(randomReview.photoUrl) }} style={{ width: '100%', height: 180, borderRadius: 10, marginVertical: 8 }} />
                <TextInput placeholder={t('adminAgents.reviewNote')} placeholderTextColor={colors.textMuted} value={reviewNote} onChangeText={setReviewNote} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 }} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <PressableScale onPress={async () => { await api.adminReviewAgentPhoto(randomReview.id, { status: 'approved', note: reviewNote }); setRandomReview(null); load(); }} style={{ flex: 1, backgroundColor: colors.primary, borderRadius: 12, padding: 10 }}>
                    <Text style={{ color: '#fff', textAlign: 'center' }}>{t('adminAgents.approve')}</Text>
                  </PressableScale>
                  <PressableScale onPress={async () => { await api.adminReviewAgentPhoto(randomReview.id, { status: 'flagged', note: reviewNote }); setRandomReview(null); load(); }} style={{ flex: 1, backgroundColor: colors.surface, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ color: colors.text, textAlign: 'center' }}>{t('adminAgents.flag')}</Text>
                  </PressableScale>
                </View>
              </View>
            ) : null}
            {!reviews.length && !randomReview ? <Text style={{ color: colors.textMuted }}>{t('adminAgents.emptyPhotos')}</Text> : null}
            {reviews.map((row) => (
              <PressableScale key={row.id} onPress={() => setRandomReview(row)} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{row.agentName} · {row.stepKey}</Text>
                <Text style={{ color: colors.textMuted }}>{row.shopName || row.status}</Text>
              </PressableScale>
            ))}
          </>
        ) : null}

        {tab === 'alerts' ? (
          <>
            {!alerts.length ? <Text style={{ color: colors.textMuted }}>{t('adminAgents.emptyAlerts')}</Text> : null}
            {alerts.map((alert) => (
              <View key={alert.id} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{alert.title}</Text>
                <Text style={{ color: colors.textMuted }}>{alert.agentName} · {alert.body}</Text>
                {alert.status === 'open' ? (
                  <PressableScale onPress={async () => { await api.adminAckAgentAlert(alert.id); load(); }}>
                    <Text style={{ color: colors.primary, marginTop: 6 }}>{t('adminAgents.ack')}</Text>
                  </PressableScale>
                ) : <Text style={{ color: colors.textMuted, marginTop: 6 }}>{t('adminAgents.acked')}</Text>}
              </View>
            ))}
          </>
        ) : null}

        {tab === 'performance' ? performance.map((agent) => (
          <View key={agent.id} style={{ backgroundColor: colors.surface, borderRadius: 14, padding: 12, marginBottom: 8 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{agent.name}</Text>
            <Text style={{ color: colors.textMuted }}>{t('adminAgents.visits')}: {agent.visits || 0} · {t('adminAgents.completion')}: {agent.completionRate || 0}%</Text>
            <Text style={{ color: colors.textMuted }}>{t('adminAgents.avgTime')}: {agent.avgMinutes || 0} min</Text>
          </View>
        )) : null}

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
