import { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { useTheme } from '../../theme';

export default function AgentTargetsScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [targets, setTargets] = useState([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', category: '', area: '', phone: '' });
  const [categories, setCategories] = useState([]);
  const [trained, setTrained] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [{ data, error: fail }, cats, home] = await Promise.all([api.agentTargets(), api.getCategories('shop'), api.agentHome()]);
    if (fail) setError(fail);
    else setError('');
    setTrained(home.data?.training?.passed !== false);
    setTargets(data?.targets || []);
    const list = cats.data?.categories || cats.data?.shop || [];
    setCategories(Array.isArray(list) ? list.map((item) => item.name || item).filter(Boolean) : []);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const input = { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, color: colors.text, marginBottom: 8 };

  const guardTraining = () => {
    if (trained) return true;
    Alert.alert(t('agent.trainingRequired'), t('agent.trainingRequiredHint'), [
      { text: t('agent.trainingTitle'), onPress: () => navigation.navigate('AgentTraining') },
    ]);
    return false;
  };

  const addWalkIn = async () => {
    if (!guardTraining()) return;
    if (!form.category) return Alert.alert(t('agent.addShop'), t('agent.walkIn'));
    const { error } = await api.createAgentTarget(form);
    if (error) return Alert.alert(t('agent.addShop'), error);
    setAdding(false);
    setForm({ name: '', category: '', area: '', phone: '' });
    load();
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}>
      <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, marginBottom: 12 }}>{t('agent.targets')}</Text>
      {error ? <Text style={{ color: colors.textMuted, marginBottom: 8 }}>{error}</Text> : null}
      {!trained ? (
        <PressableScale onPress={() => navigation.navigate('AgentTraining')} style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.primary }}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>{t('agent.trainingRequired')}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('agent.trainingRequiredHint')}</Text>
        </PressableScale>
      ) : null}
      <PressableScale onPress={() => { if (guardTraining()) setAdding((v) => !v); }} style={{ backgroundColor: colors.primary, borderRadius: 14, padding: 12, marginBottom: 12 }}>
        <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>{t('agent.addShop')}</Text>
      </PressableScale>
      {adding ? (
        <View style={{ marginBottom: 16 }}>
          <TextInput placeholder={t('agent.walkIn')} placeholderTextColor={colors.textMuted} value={form.name} onChangeText={(name) => setForm((p) => ({ ...p, name }))} style={input} />
          <TextInput placeholder="Category" placeholderTextColor={colors.textMuted} value={form.category} onChangeText={(category) => setForm((p) => ({ ...p, category }))} style={input} />
          {categories.slice(0, 8).map((name) => (
            <PressableScale key={name} onPress={() => setForm((p) => ({ ...p, category: name }))}>
              <Text style={{ color: form.category === name ? colors.primary : colors.textMuted, marginBottom: 4 }}>{name}</Text>
            </PressableScale>
          ))}
          <TextInput placeholder={t('adminAgents.area')} placeholderTextColor={colors.textMuted} value={form.area} onChangeText={(area) => setForm((p) => ({ ...p, area }))} style={input} />
          <TextInput placeholder={t('agent.phone')} placeholderTextColor={colors.textMuted} value={form.phone} onChangeText={(phone) => setForm((p) => ({ ...p, phone }))} style={input} />
          <PressableScale onPress={addWalkIn} style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 12 }}>
            <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '700' }}>{t('agent.addShop')}</Text>
          </PressableScale>
        </View>
      ) : null}
      {!targets.length ? <Text style={{ color: colors.textMuted }}>{t('agent.emptyTargets')}</Text> : null}
      {targets.map((target) => (
        <View key={target.id} style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{target.name || t('agent.walkIn')}</Text>
          <Text style={{ color: colors.textMuted }}>{target.category} · {target.area || '—'} · {target.status}</Text>
          {target.phone ? <Text style={{ color: colors.textMuted }}>{target.phone}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            {!target.assignedTo ? (
              <PressableScale onPress={async () => { if (!guardTraining()) return; await api.claimAgentTarget(target.id); load(); }}>
                <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('agent.claim')}</Text>
              </PressableScale>
            ) : null}
            <PressableScale onPress={() => { if (!guardTraining()) return; navigation.navigate('AgentVisit', { targetId: target.id, shopId: target.shop }); }}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('agent.startVisit')}</Text>
            </PressableScale>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}
