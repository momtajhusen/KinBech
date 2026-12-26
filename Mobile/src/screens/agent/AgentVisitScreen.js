import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Image, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { isOnline } from '../../services/connectivity';
import { useTheme } from '../../theme';
import { uploadMediaUri } from '../../utils/mediaUpload';
import { saveAgentVisitDraft } from '../../utils/agentVisitDrafts';
import { startAgentVisitWorker } from '../../services/agentVisitWorker';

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

  const applyVisit = (row, shopRow) => {
    setVisit(row);
    if (shopRow) setShop(shopRow);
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
    setDone(nextDone);
    setPhotos((prev) => ({ ...prev, ...nextPhotos }));
  };

  const start = useCallback(async () => {
    if (route.params?.visitId) {
      const { data, error } = await api.getAgentVisit(route.params.visitId);
      if (error) return Alert.alert(t('agent.visit'), error);
      applyVisit(data.visit, data.shop);
      return;
    }
    const geo = await readGps();
    if (!geo) return Alert.alert(t('agent.visit'), t('agent.gpsNeeded'));
    if (!isOnline()) {
      await saveAgentVisitDraft({
        id: localId,
        targetId: route.params?.targetId,
        shopId: route.params?.shopId,
        startGeo: geo,
        startedAt: new Date().toISOString(),
        status: 'draft',
      });
      setVisit({ id: null, itemCount: 0, steps: [] });
      return;
    }
    const { data, error } = await api.startAgentVisit({
      clientId: localId,
      targetId: route.params?.targetId,
      shopId: route.params?.shopId,
      startGeo: geo,
    });
    if (error) return Alert.alert(t('agent.visit'), error);
    applyVisit(data.visit);
  }, [localId, route.params, t]);

  useEffect(() => { start(); }, [start]);

  const progress = useMemo(() => {
    const keys = STEPS.map((step) => step.key);
    const n = keys.filter((key) => done[key]).length;
    return Math.round((n / keys.length) * 100);
  }, [done]);

  const persistLocal = async (patch = {}) => {
    await saveAgentVisitDraft({
      id: localId,
      serverId: visitId,
      targetId: route.params?.targetId,
      shopId: visit?.shop || route.params?.shopId,
      ...form,
      ...patch,
      photos,
      steps: done,
      status: 'draft',
    });
  };

  const mark = async (key, extra = {}) => {
    setDone((prev) => ({ ...prev, [key]: true }));
    if (!visitId || !isOnline()) {
      await persistLocal();
      return;
    }
    await api.patchAgentVisitStep(visitId, key, { done: true, ...extra });
    const { data } = await api.getAgentVisit(visitId);
    if (data?.visit) applyVisit(data.visit, data.shop);
  };

  const takePhoto = async (key) => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (permission.status !== 'granted') return;
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    const uri = result.assets[0].uri;
    setPhotos((prev) => ({ ...prev, [key]: uri }));
    if (!visitId || !isOnline()) {
      setDone((prev) => ({ ...prev, [key]: true }));
      await persistLocal({ photos: { ...photos, [key]: uri } });
      return;
    }
    const uploaded = await uploadMediaUri(uri, 'misc');
    if (uploaded.error) return Alert.alert(t('agent.takePhoto'), uploaded.error);
    await mark(key, { photoUrl: uploaded.url });
  };

  const saveForm = async () => {
    if (!visitId || !isOnline()) return persistLocal();
    const { data } = await api.patchAgentVisit(visitId, {
      ...form,
      nextVisitAt: form.nextVisitAt || undefined,
    });
    if (data?.visit) applyVisit(data.visit);
  };

  const linkShop = async () => {
    const { data } = await api.lookupAgentShop({ q: form.shopQuery, phone: form.shopkeeperPhone });
    const found = data?.shops?.[0];
    if (!found) return Alert.alert(t('agent.linkShop'), t('agent.searchShop'));
    if (visitId && isOnline()) {
      const patched = await api.patchAgentVisit(visitId, { shopId: found.id });
      if (patched.data?.visit) applyVisit(patched.data.visit);
      const fresh = await api.getAgentVisit(visitId);
      if (fresh.data) applyVisit(fresh.data.visit, fresh.data.shop);
    } else {
      setShop(found);
    }
  };

  const submit = async () => {
    await saveForm();
    const geo = await readGps();
    if (!visitId || !isOnline()) {
      await saveAgentVisitDraft({
        id: localId,
        targetId: route.params?.targetId,
        shopId: visit?.shop || shop?.id,
        ...form,
        photos,
        steps: done,
        startGeo: visit?.startGeo,
        endGeo: geo,
        submit: true,
        status: 'queued',
      });
      startAgentVisitWorker();
      Alert.alert(t('agent.visit'), t('agent.offlineSaved'));
      navigation.goBack();
      return;
    }
    const { data, error } = await api.submitAgentVisit(visitId, { ...form, endGeo: geo, nextVisitAt: form.nextVisitAt });
    if (error) return Alert.alert(t('agent.submit'), error);
    Alert.alert(t('agent.submitted'), data?.gpsFar ? t('agent.gpsFar') : t('agent.submitted'));
    navigation.goBack();
  };

  const input = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 };
  const chip = (on) => ({ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: on ? colors.primary : colors.surface, borderWidth: 1, borderColor: colors.border, marginRight: 6, marginBottom: 6 });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}>
      <PressableScale onPress={() => navigation.goBack()}><Text style={{ color: colors.primary, marginBottom: 8 }}>←</Text></PressableScale>
      <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{t('agent.visit')}</Text>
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

      {STEPS.filter((step) => !['consent', 'store_profile', 'items_20', 'interest_form', 'next_visit'].includes(step.key)).map((step) => (
        <View key={step.key} style={{ marginBottom: 12 }}>
          <Text style={{ color: colors.text, fontWeight: '600' }}>{t(`agent.step`, { n: step.n })} · {step.key}</Text>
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
