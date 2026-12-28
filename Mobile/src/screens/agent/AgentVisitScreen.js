import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { ROUTES } from '../../navigation/helpers';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { isOnline } from '../../services/connectivity';
import { useTheme } from '../../theme';
import { uploadMediaUri } from '../../utils/mediaUpload';
import { getAgentVisitDraft, getAgentVisitDrafts, loadAgentVisitDrafts, removeAgentVisitDraft, saveAgentVisitDraft } from '../../utils/agentVisitDrafts';
import { startAgentVisitWorker, syncAgentVisitDraftNow } from '../../services/agentVisitWorker';
import { saveRateListJob, subscribeRateListJobs, updateRateListJob } from '../../utils/rateListQueue';
import { finishRateListJob, startRateListWorker } from '../../services/rateListWorker';

const STEPS = [
  { key: 'consent', n: 2 },
  { key: 'store_profile', n: 3, auto: true },
  { key: 'items_20', n: 4, auto: true },
  { key: 'self_test', n: 5 },
  { key: 'qr_banner', n: 6, photo: true },
  { key: 'qr_checkin', n: 7, photo: true },
  { key: 'parchi', n: 8 },
  { key: 'training', n: 9 },
  { key: 'test_chat', n: 10 },
  { key: 'whatsapp_group', n: 11 },
  { key: 'photo_with_owner', n: 12, photo: true },
  { key: 'interest_form', n: 13 },
  { key: 'next_visit', n: 14 },
];

const OBJECTIONS = [
  ['no_time', 'No time'],
  ['phone_hard', 'Phone is hard'],
  ['whatsapp_facebook', 'Already on WhatsApp / Facebook'],
  ['no_trust', 'Does not trust'],
  ['no_benefit', 'Did not see the benefit'],
  ['other', 'Other'],
];

async function readGps() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return null;
  const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { lat: loc.coords.latitude, lng: loc.coords.longitude, accuracy: loc.coords.accuracy };
}

export default function AgentVisitScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [visit, setVisit] = useState(null);
  const [shop, setShop] = useState(null);
  const [contact, setContact] = useState(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [photoReviews, setPhotoReviews] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [rateListEnabled, setRateListEnabled] = useState(false);
  const [rateJobs, setRateJobs] = useState([]);
  const [rateBusy, setRateBusy] = useState(false);
  const [rateError, setRateError] = useState('');
  const [statusPosterEnabled, setStatusPosterEnabled] = useState(false);
  const [localId] = useState(() => route.params?.localId || `local-${Date.now()}`);
  const [form, setForm] = useState({
    shopkeeperName: '',
    shopkeeperPhone: '',
    consent: false,
    interest: '',
    techComfort: '',
    objections: [],
    firstReaction: '',
    agentNote: '',
    nextVisitAt: '',
    outcome: 'onboarded',
    shopQuery: '',
  });
  const [photos, setPhotos] = useState({});
  const [done, setDone] = useState({});
  const visitId = visit?.id || route.params?.visitId;
  const draftId = useRef(localId);
  const startInfo = useRef({ startGeo: null, startedAt: null });
  const doneRef = useRef({});
  const photosRef = useRef({});
  doneRef.current = done;
  photosRef.current = photos;

  const applyVisit = (row, shopRow, contactRow) => {
    setVisit(row);
    if (row.clientId) draftId.current = row.clientId;
    else if (row.id) draftId.current = `visit-${row.id}`;
    if (row.startGeo?.lat != null) startInfo.current = { startGeo: row.startGeo, startedAt: row.startedAt };
    if (shopRow) setShop(shopRow);
    if (contactRow) setContact(contactRow);
    setForm((prev) => ({
      ...prev,
      shopkeeperName: row.shopkeeperName || prev.shopkeeperName,
      shopkeeperPhone: row.shopkeeperPhone || prev.shopkeeperPhone,
      consent: Boolean(row.consent),
      interest: row.interest || prev.interest,
      techComfort: row.techComfort || prev.techComfort,
      objections: row.objections || prev.objections,
      firstReaction: row.firstReaction || prev.firstReaction,
      agentNote: row.agentNote || prev.agentNote,
      nextVisitAt: row.nextVisitAt ? String(row.nextVisitAt).slice(0, 10) : prev.nextVisitAt,
      outcome: row.outcome || prev.outcome,
    }));
    const nextDone = {};
    const nextPhotos = {};
    (row.steps || []).forEach((step) => {
      nextDone[step.key] = Boolean(step.done);
      if (step.photoUrl) nextPhotos[step.key] = step.photoUrl;
    });
    const pending = getAgentVisitDraft(draftId.current);
    if (pending) {
      // Steps and photos saved on this phone stay until they sync.
      Object.entries(pending.steps || {}).forEach(([key, value]) => { if (value) nextDone[key] = true; });
      setDone(nextDone);
      setPhotos((prev) => ({ ...nextPhotos, ...prev, ...(pending.photos || {}) }));
      return;
    }
    setDone(nextDone);
    setPhotos((prev) => ({ ...prev, ...nextPhotos }));
  };

  const restoreLocal = (draft) => {
    draftId.current = draft.id;
    startInfo.current = { startGeo: draft.startGeo || startInfo.current.startGeo, startedAt: draft.startedAt || startInfo.current.startedAt };
    setVisit((prev) => ({ itemCount: 0, steps: [], ...(prev || {}), id: draft.serverId || prev?.id || null, shop: draft.shopId || prev?.shop || null }));
    setForm((prev) => {
      const next = { ...prev };
      Object.keys(prev).forEach((key) => {
        if (draft[key] !== undefined && draft[key] !== null) next[key] = draft[key];
      });
      return next;
    });
    setDone((prev) => ({ ...prev, ...(draft.steps || {}) }));
    setPhotos((prev) => ({ ...prev, ...(draft.photos || {}) }));
  };

  const start = useCallback(async () => {
    await loadAgentVisitDrafts();
    const local = route.params?.localId ? getAgentVisitDraft(route.params.localId) : null;
    if (local) {
      restoreLocal(local);
      if (local.serverId && isOnline()) {
        const { data } = await api.getAgentVisit(local.serverId);
        if (data?.visit) {
          applyVisit(data.visit, data.shop, data.contact);
          restoreLocal(getAgentVisitDraft(local.id) || local);
          setPhotoReviews(data.photoReviews || []);
          setRateListEnabled(data.rateListEnabled === true);
          setStatusPosterEnabled(data.statusPosterEnabled === true);
        }
      }
      return;
    }
    if (route.params?.visitId) {
      const { data, error } = await api.getAgentVisit(route.params.visitId);
      if (error) {
        const saved = getAgentVisitDrafts().find((draft) => draft.serverId === route.params.visitId);
        if (saved) {
          restoreLocal(saved);
          return;
        }
        setLoadError(error);
        return Alert.alert(t('agent.visit'), error);
      }
      setLoadError('');
      applyVisit(data.visit, data.shop, data.contact);
      const pending = getAgentVisitDraft(draftId.current);
      if (pending) restoreLocal(pending);
      setPhotoReviews(data.photoReviews || []);
      setRateListEnabled(data.rateListEnabled === true);
      setStatusPosterEnabled(data.statusPosterEnabled === true);
      return;
    }
    const geo = await readGps();
    if (!geo) return Alert.alert(t('agent.visit'), t('agent.gpsNeeded'));
    startInfo.current = { startGeo: geo, startedAt: new Date().toISOString() };
    const startOffline = async () => {
      await saveAgentVisitDraft({
        id: draftId.current,
        targetId: route.params?.targetId,
        shopId: route.params?.shopId,
        ...startInfo.current,
        status: 'draft',
      });
      setVisit({ id: null, itemCount: 0, steps: [] });
    };
    if (!isOnline()) {
      await startOffline();
      return;
    }
    const { data, error, networkError } = await api.startAgentVisit({
      clientId: localId,
      targetId: route.params?.targetId,
      shopId: route.params?.shopId,
      startGeo: geo,
    });
    if (networkError) {
      await startOffline();
      return;
    }
    if (error) {
      setLoadError(error);
      if (String(error).toLowerCase().includes('training')) {
        Alert.alert(t('agent.trainingRequired'), error, [{ text: t('agent.trainingTitle'), onPress: () => navigation.navigate('AgentTraining') }]);
        return;
      }
      return Alert.alert(t('agent.visit'), error);
    }
    setLoadError('');
    applyVisit(data.visit, data.shop, data.contact);
    if (data.visit?.id) {
      const fresh = await api.getAgentVisit(data.visit.id);
      if (fresh.data) {
        applyVisit(fresh.data.visit, fresh.data.shop, fresh.data.contact);
        setPhotoReviews(fresh.data.photoReviews || []);
        setRateListEnabled(fresh.data.rateListEnabled === true);
        setStatusPosterEnabled(fresh.data.statusPosterEnabled === true);
      }
    }
  }, [localId, route.params, t]);

  useEffect(() => { start(); }, [start]);

  useEffect(() => subscribeRateListJobs((jobs) => {
    setRateJobs(visitId ? jobs.filter((job) => job.visitId === visitId) : []);
  }), [visitId]);

  useEffect(() => {
    startRateListWorker();
  }, []);

  const progress = useMemo(() => {
    const keys = STEPS.map((step) => step.key);
    const n = keys.filter((key) => done[key]).length;
    return Math.round((n / keys.length) * 100);
  }, [done]);

  const draftBundle = (patch = {}) => ({
    id: draftId.current,
    serverId: visitId,
    targetId: route.params?.targetId || visit?.target,
    shopId: visit?.shop || shop?.id || route.params?.shopId,
    ...startInfo.current,
    ...form,
    photos: photosRef.current,
    steps: doneRef.current,
    status: 'draft',
    submit: false,
    error: '',
    ...patch,
  });

  const persistLocal = (patch = {}) => saveAgentVisitDraft(draftBundle(patch));

  const mark = async (key, extra = {}) => {
    const nextDone = { ...doneRef.current, [key]: true };
    doneRef.current = nextDone;
    setDone(nextDone);
    if (!visitId || !isOnline()) {
      await persistLocal();
      return;
    }
    const result = await api.patchAgentVisitStep(visitId, key, { done: true, ...extra });
    if (result.error) {
      if (result.networkError) await persistLocal();
      else Alert.alert(t('agent.visit'), result.error);
      return;
    }
    if (result.data?.visit) setVisit(result.data.visit);
  };

  const takePhoto = async (key) => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted && permission.status !== 'granted') return;
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    const uri = result.assets[0].uri;
    const nextPhotos = { ...photosRef.current, [key]: uri };
    photosRef.current = nextPhotos;
    setPhotos(nextPhotos);
    const keepOffline = async () => {
      const nextDone = { ...doneRef.current, [key]: true };
      doneRef.current = nextDone;
      setDone(nextDone);
      await persistLocal();
    };
    if (!visitId || !isOnline()) {
      await keepOffline();
      return;
    }
    const uploaded = await uploadMediaUri(uri, 'misc');
    if (uploaded.error) {
      if (!uploaded.isSafetyBlock && !uploaded.errorCode) return keepOffline();
      return Alert.alert(t('agent.takePhoto'), uploaded.error);
    }
    photosRef.current = { ...photosRef.current, [key]: uploaded.url };
    setPhotos(photosRef.current);
    await mark(key, { photoUrl: uploaded.url });
  };

  const saveForm = async () => {
    if (!visitId || !isOnline()) return persistLocal();
    const { data, networkError } = await api.patchAgentVisit(visitId, {
      ...form,
      nextVisitAt: form.nextVisitAt || undefined,
    });
    if (networkError) return persistLocal();
    if (data?.visit) applyVisit(data.visit, null, data.contact);
  };

  const linkShop = async () => {
    const { data } = await api.lookupAgentShop({ q: form.shopQuery, phone: form.shopkeeperPhone });
    const found = data?.shops?.[0];
    if (!found) return Alert.alert(t('agent.linkShop'), t('agent.searchShop'));
    if (visitId && isOnline()) {
      const patched = await api.patchAgentVisit(visitId, { shopId: found.id });
      if (patched.data?.visit) applyVisit(patched.data.visit, null, patched.data.contact);
      const fresh = await api.getAgentVisit(visitId);
      if (fresh.data) {
        applyVisit(fresh.data.visit, fresh.data.shop, fresh.data.contact);
        setRateListEnabled(fresh.data.rateListEnabled === true);
        setStatusPosterEnabled(fresh.data.statusPosterEnabled === true);
      }
    } else {
      setShop(found);
      await persistLocal({ shopId: found.id });
    }
  };

  const submit = async () => {
    const geo = await readGps();
    const queueOffline = async () => {
      await saveAgentVisitDraft(draftBundle({ endGeo: geo, submit: true, status: 'queued' }));
      if (isOnline()) {
        const result = await syncAgentVisitDraftNow(draftId.current);
        if (!result.error) {
          Alert.alert(t('agent.submitted'), t('agent.submitted'));
          navigation.goBack();
          return;
        }
        if (!result.networkError) {
          const saved = getAgentVisitDraft(draftId.current);
          if (saved?.serverId) setVisit((prev) => ({ ...(prev || {}), id: saved.serverId }));
          Alert.alert(t('agent.submit'), result.error);
          return;
        }
      }
      startAgentVisitWorker();
      Alert.alert(t('agent.visit'), t('agent.offlineSaved'));
      navigation.goBack();
    };
    // A visit with unsynced local work goes through the sync worker so nothing is left behind.
    if (!visitId || !isOnline() || getAgentVisitDraft(draftId.current)) {
      await queueOffline();
      return;
    }
    await saveForm();
    if (getAgentVisitDraft(draftId.current)) {
      await queueOffline();
      return;
    }
    const { data, error, networkError } = await api.submitAgentVisit(visitId, { ...form, endGeo: geo, nextVisitAt: form.nextVisitAt });
    if (networkError) {
      await queueOffline();
      return;
    }
    if (error) return Alert.alert(t('agent.submit'), error);
    await removeAgentVisitDraft(draftId.current);
    Alert.alert(t('agent.submitted'), data?.gpsFar ? t('agent.gpsFar') : t('agent.submitted'));
    navigation.goBack();
  };

  const ensureChat = async (failTitle) => {
    if (chatBusy) return null;
    if (!contact?.canChat || !contact.userId) {
      Alert.alert(failTitle, t('agent.noShopkeeperAccount'));
      return null;
    }
    setChatBusy(true);
    const { data, error } = await api.createChat({ userId: contact.userId });
    setChatBusy(false);
    if (error || !data?.chat?.id) {
      Alert.alert(failTitle, error || t('agent.chatFailed'));
      return null;
    }
    return data;
  };

  const openChat = async () => {
    const data = await ensureChat(t('agent.chat'));
    if (!data) return;
    navigation.navigate(ROUTES.CHAT, {
      chatId: data.chat.id,
      name: contact.name || shop?.name || t('agent.shopkeeper'),
      otherUserId: data.chat.otherUser?.id || contact.userId,
      image: contact.image || shop?.logo || '',
    });
  };

  const openCall = async () => {
    const data = await ensureChat(t('agent.call'));
    if (!data) return;
    navigation.navigate(ROUTES.CALL, {
      chatId: data.chat.id,
      name: contact.name || shop?.name || t('agent.shopkeeper'),
      image: contact.image || shop?.logo || '',
    });
  };

  const shopId = shop?.id || visit?.shop || '';
  const latestRateJob = rateJobs[0] || null;

  const updateRetry = async (id) => {
    await updateRateListJob(id, { status: 'queued', error: '' });
    startRateListWorker();
  };

  const addRateListPhotos = async (fromCamera) => {
    if (!rateListEnabled) return;
    if (!shopId || !visitId) {
      Alert.alert(t('agent.rateList'), t('agent.rateListNeedShop'));
      return;
    }
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted && permission.status !== 'granted') return;
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsMultipleSelection: true,
        selectionLimit: 4,
      });
    const uris = (result.assets || []).map((asset) => asset.uri).filter(Boolean).slice(0, 4);
    if (result.canceled || !uris.length) return;
    setRateBusy(true);
    setRateError('');
    try {
      await saveRateListJob({ visitId, shopId, photoUris: uris });
      startRateListWorker();
      if (!isOnline()) Alert.alert(t('agent.rateList'), t('agent.rateListOffline'));
    } catch (error) {
      setRateError(error.message || t('agent.rateListFailed'));
    } finally {
      setRateBusy(false);
    }
  };

  const input = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 };
  const chip = (on) => ({ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: on ? colors.primary : colors.surface, borderWidth: 1, borderColor: colors.border, marginRight: 6, marginBottom: 6 });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}>
      <PressableScale onPress={() => navigation.goBack()}><Text style={{ color: colors.primary, marginBottom: 8 }}>←</Text></PressableScale>
      <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{t('agent.visit')}</Text>
      {loadError ? <Text style={{ color: colors.textMuted, marginTop: 8 }}>{loadError}</Text> : null}
      {(photoReviews || []).filter((row) => row.status === 'flagged').map((row) => (
        <View key={row.id} style={{ backgroundColor: colors.surface, borderRadius: 12, padding: 10, marginTop: 8, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.flaggedPhotos')} · {row.stepKey}</Text>
          <Text style={{ color: colors.textMuted }}>{row.note || t('agent.flaggedPhotoHint')}</Text>
        </View>
      ))}
      <PressableScale onPress={() => navigation.navigate('ScanAccountQr')} style={{ marginTop: 8, marginBottom: 4 }}>
        <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('agent.scanAccountQr')}</Text>
      </PressableScale>
      <View style={{ flexDirection: 'row', gap: 12, marginBottom: 8 }}>
        <PressableScale onPress={openChat}>
          <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('agent.chat')}</Text>
        </PressableScale>
        <PressableScale onPress={openCall}>
          <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('agent.call')}</Text>
        </PressableScale>
      </View>
      {!contact?.canChat ? <Text style={{ color: colors.textMuted, marginBottom: 8 }}>{t('agent.noShopkeeperAccount')}</Text> : null}
      <View style={{ height: 8, backgroundColor: colors.border, borderRadius: 8, marginVertical: 12 }}>
        <View style={{ width: `${progress}%`, height: 8, backgroundColor: colors.primary, borderRadius: 8 }} />
      </View>

      <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 6 }}>{t('agent.consent')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <Switch value={form.consent} onValueChange={(consent) => setForm((p) => ({ ...p, consent }))} />
        <Text style={{ color: colors.text, marginLeft: 8 }}>{t('agent.consent')}</Text>
      </View>
      <TextInput placeholder={t('agent.name')} placeholderTextColor={colors.textMuted} value={form.shopkeeperName} onChangeText={(shopkeeperName) => setForm((p) => ({ ...p, shopkeeperName }))} style={input} />
      <TextInput placeholder={t('agent.phone')} placeholderTextColor={colors.textMuted} value={form.shopkeeperPhone} onChangeText={(shopkeeperPhone) => setForm((p) => ({ ...p, shopkeeperPhone }))} style={input} />
      <PressableScale onPress={() => mark('consent')}><Text style={{ color: colors.primary, marginBottom: 12 }}>{t('agent.consent')}</Text></PressableScale>

      <TextInput placeholder={t('agent.searchShop')} placeholderTextColor={colors.textMuted} value={form.shopQuery} onChangeText={(shopQuery) => setForm((p) => ({ ...p, shopQuery }))} style={input} />
      <PressableScale onPress={linkShop}><Text style={{ color: colors.primary, marginBottom: 8 }}>{t('agent.linkShop')}</Text></PressableScale>
      {shop ? <Text style={{ color: colors.textMuted, marginBottom: 8 }}>{shop.name} · {shop.address} · {shop.openingHours}</Text> : null}
      <Text style={{ color: colors.text, marginBottom: 12 }}>{t('agent.items', { count: visit?.itemCount || shop?.itemCount || 0 })}</Text>
      {rateListEnabled ? (
        <View style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>{t('agent.rateList')}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4, marginBottom: 10 }}>{shopId ? t('agent.rateListHint') : t('agent.rateListNeedShop')}</Text>
          {rateError ? <Text style={{ color: colors.textMuted, marginBottom: 8 }}>{rateError}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <PressableScale onPress={() => addRateListPhotos(true)} style={{ flex: 1, backgroundColor: colors.primary, borderRadius: 12, padding: 10, opacity: shopId && !rateBusy ? 1 : 0.5 }}>
              <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>{t('agent.rateListPhoto')}</Text>
            </PressableScale>
            <PressableScale onPress={() => addRateListPhotos(false)} style={{ flex: 1, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: colors.border, opacity: shopId && !rateBusy ? 1 : 0.5 }}>
              <Text style={{ color: colors.text, textAlign: 'center', fontWeight: '700' }}>{t('agent.rateListPages')}</Text>
            </PressableScale>
          </View>
          {rateBusy || latestRateJob?.status === 'reading' || latestRateJob?.status === 'queued' ? (
            <Text style={{ color: colors.textMuted, marginTop: 8 }}>{latestRateJob?.status === 'queued' && !isOnline() ? t('agent.rateListOffline') : t('agent.rateListReading')}</Text>
          ) : null}
          {latestRateJob?.status === 'failed' ? (
            <View style={{ marginTop: 8 }}>
              <Text style={{ color: colors.textMuted }}>{latestRateJob.error || t('agent.rateListFailed')}</Text>
              <PressableScale onPress={() => { updateRetry(latestRateJob.id); }}>
                <Text style={{ color: colors.primary, fontWeight: '700', marginTop: 4 }}>{t('agent.retry')}</Text>
              </PressableScale>
            </View>
          ) : null}
          {latestRateJob?.status === 'done' ? (
            <View style={{ marginTop: 10 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.rateListDone', { ready: latestRateJob.result?.ready || 0, check: latestRateJob.result?.check || 0 })}</Text>
              <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('agent.rateListSwitch')}</Text>
              {(latestRateJob.result?.lines || []).filter((line) => !line.check).map((line, index) => (
                <Text key={`ready-${index}`} style={{ color: colors.text, marginTop: 4 }}>{line.name} · NPR {line.rate}{line.unit ? ` / ${line.unit}` : ''}</Text>
              ))}
              {(latestRateJob.result?.lines || []).some((line) => line.check) ? (
                <Text style={{ color: colors.text, fontWeight: '700', marginTop: 8 }}>{t('agent.rateListCheck')}</Text>
              ) : null}
              {(latestRateJob.result?.lines || []).filter((line) => line.check).map((line, index) => (
                <Text key={`check-${index}`} style={{ color: colors.textMuted, marginTop: 4 }}>{line.name || line.raw || t('agent.rateListUnread')} · {line.reason || t('agent.rateListCheck')}</Text>
              ))}
              <PressableScale onPress={() => finishRateListJob(latestRateJob.id)} style={{ marginTop: 8 }}>
                <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('agent.rateListClear')}</Text>
              </PressableScale>
            </View>
          ) : null}
        </View>
      ) : null}
      {statusPosterEnabled ? (
        <PressableScale
          onPress={() => {
            if (!shopId || !visitId) return Alert.alert(t('statusPoster.title'), t('statusPoster.needShop'));
            navigation.navigate('StatusPoster', { visitId });
          }}
          style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border }}
        >
          <Text style={{ color: colors.text, fontWeight: '800' }}>{t('statusPoster.open')}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>{shopId ? t('statusPoster.hint') : t('statusPoster.needShop')}</Text>
        </PressableScale>
      ) : null}

      {STEPS.filter((step) => !['consent', 'store_profile', 'items_20', 'interest_form', 'next_visit'].includes(step.key)).map((step) => (
        <View key={step.key} style={{ marginBottom: 12 }}>
          <Text style={{ color: colors.text, fontWeight: '600' }}>{t(`agent.step`, { n: step.n })} · {step.key}</Text>
          {step.key === 'self_test' ? (
            <Text style={{ color: colors.textMuted, marginVertical: 4 }}>{t('agent.selfTestReview')}</Text>
          ) : null}
          {step.photo ? (
            <PressableScale onPress={() => takePhoto(step.key)}>
              <Text style={{ color: colors.primary }}>{done[step.key] ? '✓' : t('agent.takePhoto')}</Text>
            </PressableScale>
          ) : (
            <PressableScale onPress={() => mark(step.key)}>
              <Text style={{ color: colors.primary }}>{done[step.key] ? '✓' : t('agent.step', { n: step.n })}</Text>
            </PressableScale>
          )}
          {photos[step.key] ? <Image source={{ uri: photos[step.key] }} style={{ width: 120, height: 80, borderRadius: 8, marginTop: 6 }} /> : null}
        </View>
      ))}

      <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.interest')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 }}>
        {['hot', 'warm', 'cold'].map((value) => (
          <PressableScale key={value} onPress={() => setForm((p) => ({ ...p, interest: value }))} style={chip(form.interest === value)}>
            <Text style={{ color: form.interest === value ? '#fff' : colors.text }}>{t(`agent.${value}`)}</Text>
          </PressableScale>
        ))}
      </View>
      <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.tech')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 }}>
        {[['easy', 'easy'], ['needs_help', 'needsHelp'], ['cannot', 'cannot']].map(([value, label]) => (
          <PressableScale key={value} onPress={() => setForm((p) => ({ ...p, techComfort: value }))} style={chip(form.techComfort === value)}>
            <Text style={{ color: form.techComfort === value ? '#fff' : colors.text }}>{t(`agent.${label}`)}</Text>
          </PressableScale>
        ))}
      </View>
      <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.objections')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 }}>
        {OBJECTIONS.map(([value, label]) => {
          const on = form.objections.includes(value);
          return (
            <PressableScale
              key={value}
              onPress={() => setForm((p) => ({ ...p, objections: on ? p.objections.filter((item) => item !== value) : [...p.objections, value] }))}
              style={chip(on)}
            >
              <Text style={{ color: on ? '#fff' : colors.text }}>{label}</Text>
            </PressableScale>
          );
        })}
      </View>
      <TextInput placeholder={t('agent.reaction')} placeholderTextColor={colors.textMuted} value={form.firstReaction} onChangeText={(firstReaction) => setForm((p) => ({ ...p, firstReaction }))} style={input} />
      <TextInput placeholder={t('agent.note')} placeholderTextColor={colors.textMuted} value={form.agentNote} onChangeText={(agentNote) => setForm((p) => ({ ...p, agentNote }))} style={input} />
      <TextInput placeholder={t('agent.nextVisit')} placeholderTextColor={colors.textMuted} value={form.nextVisitAt} onChangeText={(nextVisitAt) => setForm((p) => ({ ...p, nextVisitAt }))} style={input} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
        {['onboarded', 'refused', 'not_interested'].map((value) => (
          <PressableScale key={value} onPress={() => setForm((p) => ({ ...p, outcome: value }))} style={chip(form.outcome === value)}>
            <Text style={{ color: form.outcome === value ? '#fff' : colors.text }}>{t(value === 'not_interested' ? 'agent.notInterested' : `agent.${value}`)}</Text>
          </PressableScale>
        ))}
      </View>
      <PressableScale onPress={submit} style={{ backgroundColor: colors.primary, borderRadius: 14, padding: 14 }}>
        <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '800' }}>{t('agent.submit')}</Text>
      </PressableScale>
    </ScrollView>
  );
}
