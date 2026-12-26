import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { PressableScale } from '../../components/Motion';
import { api } from '../../services/api';
import { useTheme } from '../../theme';

export default function AgentShopsScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [shops, setShops] = useState([]);

  useFocusEffect(useCallback(() => {
    api.agentShops().then(({ data }) => setShops(data?.shops || []));
  }, []));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}>
      <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, marginBottom: 12 }}>{t('agent.shops')}</Text>
      {!shops.length ? <Text style={{ color: colors.textMuted }}>{t('agent.emptyShops')}</Text> : null}
      {shops.map((shop) => (
        <PressableScale
          key={shop.id}
          onPress={() => navigation.navigate('AgentShopDetail', { shopId: shop.id })}
          style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: colors.border }}
        >
          <Text style={{ color: colors.text, fontWeight: '700' }}>{shop.name}</Text>
          <Text style={{ color: colors.textMuted }}>{shop.category} · {t(`agent.${shop.onboardingStatus === 'complete' ? 'complete' : 'raw'}`)}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {(shop.tags || []).map((tag) => (
              <Text key={tag} style={{ color: colors.primary, fontSize: 12 }}>{t(`agent.${tag === 'follow_up' ? 'followUp' : tag}`, { defaultValue: tag })}</Text>
            ))}
          </View>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>{t('agent.items', { count: shop.itemCount || 0 })}</Text>
          {shop.nextVisitAt ? <Text style={{ color: colors.textMuted }}>{String(shop.nextVisitAt).slice(0, 10)}</Text> : null}
        </PressableScale>
      ))}
    </ScrollView>
  );
}
