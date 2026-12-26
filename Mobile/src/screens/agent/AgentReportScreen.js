import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';
import { useTheme } from '../../theme';

export default function AgentReportScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(null);

  useFocusEffect(useCallback(() => {
    api.agentReport().then(({ data: row }) => setData(row));
  }, []));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12 }}>
      <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, marginBottom: 12 }}>{t('agent.report')}</Text>
      <View style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.border }}>
        <Text style={{ color: colors.text }}>{t('agent.todayVisits')}: {data?.today?.visits || 0}</Text>
        <Text style={{ color: colors.text }}>{t('agent.weekVisits')}: {data?.week?.visits || 0}</Text>
        <Text style={{ color: colors.text, marginTop: 8 }}>{t('agent.drafts')}: {data?.today?.draftVisits || 0}</Text>
      </View>
    </ScrollView>
  );
}
