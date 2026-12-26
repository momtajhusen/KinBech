import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '../navigation/helpers';
import { useTheme, ThemeStatusBar } from '../theme';
import { formatPrice } from '../utils/listing';

export default function DemandReplyScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = route?.params || {};
  const price = params.price == null || params.price === '' ? '' : formatPrice(params.price);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 8, paddingHorizontal: 16 }}>
      <ThemeStatusBar />
      <Pressable onPress={() => navigation.goBack()}>
        <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('liveDemand.back')}</Text>
      </Pressable>
      <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, marginTop: 12 }}>{t('liveDemand.replyTitle')}</Text>
      <Text style={{ color: colors.text, marginTop: 12, fontWeight: '700' }}>{params.shopName || t('liveDemand.store')}</Text>
      <Text style={{ color: colors.text, marginTop: 6 }}>{params.itemTitle || ''}</Text>
      {price ? <Text style={{ color: colors.text, marginTop: 6 }}>{price}</Text> : null}
      {params.distanceLabel ? <Text style={{ color: colors.textMuted, marginTop: 6 }}>{params.distanceLabel}</Text> : null}
      {params.shopId ? (
        <Pressable
          onPress={() => navigation.navigate(ROUTES.SHOP_PROFILE, { shopId: params.shopId })}
          style={{ marginTop: 16 }}
        >
          <Text style={{ color: colors.primary, fontWeight: '800' }}>{t('liveDemand.openStore')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
