import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { PressableScale } from '../../components/Motion';
import AppAboutSection from '../../components/AppAboutSection';
import { api } from '../../services/api';
import { useTheme } from '../../theme';
import { retryAgentVisitDraft, startAgentVisitWorker } from '../../services/agentVisitWorker';
import { subscribeAgentVisitDrafts } from '../../utils/agentVisitDrafts';
import { startRateListWorker } from '../../services/rateListWorker';
import { setAgentMode } from '../../utils/agentMode';
import { resetToMain } from '../../navigation/navigationRef';

export default function AgentHomeScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [localDrafts, setLocalDrafts] = useState([]);

  useEffect(() => subscribeAgentVisitDrafts(setLocalDrafts), []);

  const load = useCallback(async () => {
    startAgentVisitWorker();
    startRateListWorker();
    const { data: home, error: fail } = await api.agentHome();
    setLoading(false);
    if (fail) {
      setError(fail);
      return;
    }
    setError('');
    if (home) setData(home);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const card = { backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border };
  const trained = data?.training?.passed !== false;
  const streak = data?.streak || {};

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

      {loading && !data ? <ActivityIndicator color={colors.primary} style={{ marginBottom: 12 }} /> : null}
      {error ? (
        <View style={card}>
          <Text style={{ color: colors.text }}>{error}</Text>
          <PressableScale onPress={load}><Text style={{ color: colors.primary, marginTop: 8 }}>{t('agent.retry')}</Text></PressableScale>
        </View>
      ) : null}

      {!trained ? (
        <PressableScale onPress={() => navigation.navigate('AgentTraining')} style={{ ...card, borderColor: colors.primary }}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>{t('agent.trainingRequired')}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('agent.trainingRequiredHint')}</Text>
        </PressableScale>
      ) : null}

      <View style={card}>
        <Text style={{ fontWeight: '800', color: colors.text, marginBottom: 6 }}>{t('agent.streakTitle')}</Text>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>{t('agent.streakDays', { count: streak.current || 0 })}</Text>
        <Text style={{ color: colors.textMuted, marginTop: 4 }}>
          {streak.incentive ? t('agent.streakIncentive') : t('agent.streakNeed', { count: streak.remaining ?? 5 })}
        </Text>
        {data?.ranking?.rank ? (
          <Text style={{ color: colors.textMuted, marginTop: 6 }}>
            {t('agent.rankLine', { rank: data.ranking.rank, points: data.ranking.points || 0 })}
            {data.ranking.badge === 'top' ? ` · ${t('agent.topBadge')}` : ''}
          </Text>
        ) : null}
      </View>

      {(data?.flaggedPhotos || []).length ? (
        <View style={card}>
          <Text style={{ fontWeight: '800', color: colors.text, marginBottom: 8 }}>{t('agent.flaggedPhotos')}</Text>
          {data.flaggedPhotos.map((photo) => (
            <PressableScale key={photo.id} onPress={() => navigation.navigate('AgentVisit', { visitId: photo.visitId })} style={{ marginBottom: 8 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{photo.shopName || photo.stepKey}</Text>
              <Text style={{ color: colors.textMuted }}>{photo.note || t('agent.flaggedPhotoHint')}</Text>
            </PressableScale>
          ))}
        </View>
      ) : null}

      <PressableScale onPress={() => navigation.navigate('ScanAccountQr')} style={card}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.scanAccountQr')}</Text>
        <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('agent.scanAccountQrHint')}</Text>
      </PressableScale>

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
        {(data?.categoryProgress || []).length ? (data.categoryProgress || []).map((row) => (
          <Text key={row.category} style={{ color: colors.textMuted, marginBottom: 4 }}>
            {row.category}: {row.planned} / {row.onboarded} / {row.complete}
          </Text>
        )) : <Text style={{ color: colors.textMuted }}>{t('agent.emptyProgress')}</Text>}
      </View>

      {localDrafts.map((draft) => (
        <PressableScale
          key={draft.id}
          onPress={() => navigation.navigate('AgentVisit', { localId: draft.id, targetId: draft.targetId, shopId: draft.shopId })}
          style={card}
        >
          <Text style={{ color: colors.text, fontWeight: '700' }}>
            {draft.status === 'failed' ? t('agent.localFailed') : draft.submit ? t('agent.localPending') : t('agent.resume')}
          </Text>
          <Text style={{ color: colors.textMuted }}>{draft.shopkeeperName || t('agent.visit')}</Text>
          {draft.error ? <Text style={{ color: colors.textMuted, marginTop: 4 }}>{draft.error}</Text> : null}
          {draft.status === 'failed' ? (
            <PressableScale onPress={() => retryAgentVisitDraft(draft.id)}>
              <Text style={{ color: colors.primary, marginTop: 6 }}>{t('agent.retry')}</Text>
            </PressableScale>
          ) : null}
        </PressableScale>
      ))}

      {trained ? (data?.drafts || []).filter((visit) => !localDrafts.some((draft) => draft.serverId === visit.id)).map((visit) => (
        <PressableScale key={visit.id} onPress={() => navigation.navigate('AgentVisit', { visitId: visit.id })} style={card}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.resume')}</Text>
          <Text style={{ color: colors.textMuted }}>{visit.shopName || visit.targetName || visit.shopkeeperName}</Text>
        </PressableScale>
      )) : null}

      {trained && !(data?.drafts || []).length && !(data?.dueToday || []).length && data ? (
        <View style={card}><Text style={{ color: colors.textMuted }}>{t('agent.emptyToday')}</Text></View>
      ) : null}

      {trained ? (data?.dueToday || []).map((visit) => (
        <PressableScale key={visit.id} onPress={() => navigation.navigate('AgentVisit', { targetId: visit.target, shopId: visit.shop })} style={card}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.due')}</Text>
          <Text style={{ color: colors.textMuted }}>{visit.shopName || visit.targetName}</Text>
        </PressableScale>
      )) : null}

      <AppAboutSection style={{ marginTop: 6 }} />
    </ScrollView>
  );
}
