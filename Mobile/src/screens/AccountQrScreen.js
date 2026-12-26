import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-native-qrcode-svg';
import Icon from '../components/Icon';
import { api } from '../services/api';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';

export default function AccountQrScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [qr, setQr] = useState('');
  const [expiresAt, setExpiresAt] = useState(null);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: fail } = await api.createAccountLinkQr();
    setLoading(false);
    if (fail || !data?.qr) {
      setQr('');
      setError(fail || t('accounts.qrFailed'));
      return;
    }
    setQr(data.qr);
    setExpiresAt(data.expiresAt);
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!expiresAt) return undefined;
    const tick = () => {
      const seconds = Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000));
      setLeft(seconds);
      if (seconds === 0) setQr('');
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 20 }]}>
      <ThemeStatusBar variant="header" />
      <Pressable onPress={() => navigation.goBack()} style={styles.back} hitSlop={10}>
        <Icon name="chevron-back" size={22} color={colors.text} />
      </Pressable>
      <Text style={styles.title}>{t('accounts.showQr')}</Text>
      <Text style={styles.lead}>{t('accounts.qrLead')}</Text>
      <View style={styles.qrBox}>
        {loading ? <ActivityIndicator color={colors.primary} /> : null}
        {!loading && qr ? <QRCode value={qr} size={220} color="#0B1F17" backgroundColor="#FFFFFF" ecl="H" /> : null}
        {!loading && !qr ? <Text style={styles.error}>{error || t('accounts.qrExpired')}</Text> : null}
      </View>
      {qr ? <Text style={styles.timer}>{t('accounts.expiresIn', { seconds: left })}</Text> : null}
      <Pressable onPress={load} style={styles.btn}>
        <Text style={styles.btnText}>{t('accounts.newQr')}</Text>
      </Pressable>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 20 },
  back: { marginBottom: 8 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  lead: { color: colors.textSecondary, marginTop: 8, lineHeight: 20 },
  qrBox: {
    marginTop: 24,
    alignSelf: 'center',
    minHeight: 240,
    minWidth: 240,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 12,
  },
  timer: { textAlign: 'center', marginTop: 14, color: colors.textSecondary },
  error: { color: colors.danger, textAlign: 'center', paddingHorizontal: 16 },
  btn: { marginTop: 18, backgroundColor: colors.primary, borderRadius: 14, padding: 14 },
  btnText: { color: '#FFFFFF', textAlign: 'center', fontWeight: '800' },
});
