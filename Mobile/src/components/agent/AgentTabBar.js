import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../Icon';
import { useTheme } from '../../theme';

const ICONS = {
  AgentHome: 'today-outline',
  AgentTargets: 'flag-outline',
  AgentShops: 'storefront-outline',
  AgentReport: 'stats-chart-outline',
};

export default function AgentTabBar({ state, descriptors, navigation }) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const labels = {
    AgentHome: t('agent.home'),
    AgentTargets: t('agent.targets'),
    AgentShops: t('agent.shops'),
    AgentReport: t('agent.report'),
  };
  return (
    <View style={{ flexDirection: 'row', paddingBottom: insets.bottom + 6, paddingTop: 8, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        return (
          <Pressable
            key={route.key}
            onPress={() => navigation.navigate(route.name)}
            style={{ flex: 1, alignItems: 'center', gap: 2 }}
          >
            <Icon name={ICONS[route.name] || 'ellipse'} size={20} color={focused ? colors.primary : colors.textMuted} />
            <Text style={{ fontSize: 11, color: focused ? colors.primary : colors.textMuted }}>{labels[route.name]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
