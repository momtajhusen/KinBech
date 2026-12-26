import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { useTheme } from '../../theme';

export default function AgentTrainingScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quiz, setQuiz] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: fail } = await api.agentTraining();
    setLoading(false);
    if (fail) {
      setError(fail);
      return;
    }
    setQuiz(data);
    setAnswers(Array((data?.questions || []).length).fill(null));
    setResult(data?.passed ? { passed: true, score: data.score, total: data.total } : null);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const submit = async () => {
    if (answers.some((value) => value == null)) {
      Alert.alert(t('agent.trainingTitle'), t('agent.trainingNeedAll'));
      return;
    }
    setSaving(true);
    const { data, error: fail } = await api.submitAgentTraining({ answers });
    setSaving(false);
    if (fail) return Alert.alert(t('agent.trainingTitle'), fail);
    setResult(data);
    if (data?.passed) {
      Alert.alert(t('agent.trainingPassed'), t('agent.trainingPassedHint'));
    }
  };

  const card = { backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}>
      <PressableScale onPress={() => navigation.goBack()}><Text style={{ color: colors.primary, marginBottom: 8 }}>←</Text></PressableScale>
      <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, marginBottom: 8 }}>{t('agent.trainingTitle')}</Text>
      <Text style={{ color: colors.textMuted, marginBottom: 16 }}>{t('agent.trainingHint')}</Text>

      {loading ? <ActivityIndicator color={colors.primary} /> : null}
      {error ? (
        <View style={card}>
          <Text style={{ color: colors.text }}>{error}</Text>
          <PressableScale onPress={load}><Text style={{ color: colors.primary, marginTop: 8 }}>{t('agent.retry')}</Text></PressableScale>
        </View>
      ) : null}

      {!loading && !error && quiz?.passed ? (
        <View style={card}>
          <Text style={{ color: colors.text, fontWeight: '800' }}>{t('agent.trainingPassed')}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 6 }}>{t('agent.trainingScore', { score: quiz.score || result?.score || 0, total: quiz.total || 5 })}</Text>
        </View>
      ) : null}

      {!loading && !error && !quiz?.passed ? (quiz?.questions || []).map((question, index) => (
        <View key={question.id} style={card}>
          <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 10 }}>
            {index + 1}. {t(`agent.trainingQ.${question.id}`, { defaultValue: question.prompt })}
          </Text>
          {(question.options || []).map((option, optionIndex) => {
            const on = answers[index] === optionIndex;
            return (
              <PressableScale
                key={`${question.id}-${optionIndex}`}
                onPress={() => setAnswers((prev) => prev.map((value, i) => (i === index ? optionIndex : value)))}
                style={{ padding: 10, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : colors.background }}
              >
                <Text style={{ color: on ? '#fff' : colors.text }}>{t(`agent.trainingQ.${question.id}${optionIndex}`, { defaultValue: option })}</Text>
              </PressableScale>
            );
          })}
        </View>
      )) : null}

      {!loading && !error && !quiz?.questions?.length ? (
        <View style={card}><Text style={{ color: colors.textMuted }}>{t('agent.trainingEmpty')}</Text></View>
      ) : null}

      {result && !result.passed ? (
        <View style={card}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{t('agent.trainingFailed')}</Text>
          <Text style={{ color: colors.textMuted, marginTop: 6 }}>{t('agent.trainingScore', { score: result.score, total: result.total })}</Text>
        </View>
      ) : null}

      {!loading && !quiz?.passed ? (
        <PressableScale onPress={submit} disabled={saving} style={{ backgroundColor: colors.primary, borderRadius: 14, padding: 14 }}>
          <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '800' }}>{saving ? t('agent.saving') : t('agent.trainingSubmit')}</Text>
        </PressableScale>
      ) : null}
    </ScrollView>
  );
}
