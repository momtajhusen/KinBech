import { Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles } from '../theme';

/** Scan a shop wall QR and open that store. Sits next to photo search. */
export function QrScanButton({ size = 30 }) {
  const navigation = useNavigation();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable
      onPress={() => navigation.navigate(ROUTES.SCAN_STORE_QR)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={t('qrScan.button')}
      style={[styles.button, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <Icon name="qr-code-outline" size={Math.round(size * 0.55)} color={colors.primary} />
    </Pressable>
  );
}

const createStyles = (colors) => ({
  button: { alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.primary}14` },
});
