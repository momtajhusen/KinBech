import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { listSavedAccounts, accountIdOf } from '../services/tokenStorage';
import { resolveMediaUrl } from '../utils/listing';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';

export default function AccountsScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { user, switchSavedAccount, removeAccountFromPhone } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [deviceCount, setDeviceCount] = useState(0);
  const [busyId, setBusyId] = useState('');
  const currentId = accountIdOf(user);

  const load = useCallback(async () => {
    const [rows, sessions] = await Promise.all([listSavedAccounts(), api.getSessions()]);
    setAccounts(rows);
    setDeviceCount(Array.isArray(sessions.data?.sessions) ? sessions.data.sessions.length : 0);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const switchTo = async (userId) => {
    if (userId === currentId || busyId) return;
    setBusyId(userId);
    try {
      await switchSavedAccount(userId);
      await load();
    } catch (error) {
      Alert.alert(t('accounts.title'), error.message || t('accounts.switchFailed'));
    } finally {
      setBusyId('');
    }
  };

  const remove = (row) => {
    Alert.alert(t('accounts.removeTitle'), t('accounts.removeBody', { name: row.name || row.email }), [
      { text: t('accounts.cancel'), style: 'cancel' },
      {
        text: t('accounts.remove'),
        style: 'destructive',
        onPress: async () => {
          try {
            await removeAccountFromPhone(row.userId);
            await load();
          } catch (error) {
            Alert.alert(t('accounts.title'), error.message || t('accounts.removeFailed'));
          }
        },
      },
    ]);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <ThemeStatusBar variant="header" />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10}>
          <Icon name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{t('accounts.title')}</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32 }}>
        <Text style={styles.lead}>{t('accounts.lead')}</Text>

        {accounts.map((row) => {
          const current = row.userId === currentId;
          const photo = resolveMediaUrl(row.avatarUrl);
          return (
            <Pressable key={row.userId} style={styles.card} onPress={() => switchTo(row.userId)}>
              {photo ? <Image source={{ uri: photo }} style={styles.avatar} /> : <View style={styles.avatar} />}
              <View style={styles.copy}>
                <Text style={styles.name}>{row.name || t('accounts.unnamed')}</Text>
                <Text style={styles.meta}>{current ? t('accounts.current') : row.email}</Text>
              </View>
              {busyId === row.userId ? <ActivityIndicator color={colors.primary} /> : null}
              {!current ? (
                <Pressable onPress={() => remove(row)} hitSlop={8}>
                  <Text style={styles.remove}>{t('accounts.remove')}</Text>
                </Pressable>
              ) : null}
            </Pressable>
          );
        })}

        <Pressable style={styles.action} onPress={() => navigation.navigate(ROUTES.ACCOUNT_QR)}>
          <Icon name="qr-code-outline" size={18} color={colors.primary} />
          <View style={styles.copy}>
            <Text style={styles.name}>{t('accounts.showQr')}</Text>
            <Text style={styles.meta}>{t('accounts.showQrHint')}</Text>
          </View>
        </Pressable>
        <Pressable style={styles.action} onPress={() => navigation.navigate(ROUTES.SCAN_ACCOUNT_QR)}>
          <Icon name="scan-outline" size={18} color={colors.primary} />
          <View style={styles.copy}>
            <Text style={styles.name}>{t('accounts.scanQr')}</Text>
            <Text style={styles.meta}>{t('accounts.scanQrHint')}</Text>
          </View>
        </Pressable>
        <Pressable style={styles.action} onPress={() => navigation.navigate(ROUTES.PRIVACY)}>
          <Icon name="phone-portrait-outline" size={18} color={colors.primary} />
          <View style={styles.copy}>
            <Text style={styles.name}>{t('accounts.devices', { count: deviceCount })}</Text>
            <Text style={styles.meta}>{t('accounts.devicesHint')}</Text>
          </View>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  lead: { color: colors.textSecondary, marginBottom: 14, lineHeight: 20 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.surface,
    marginBottom: 10,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 8,
  },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.border },
  copy: { flex: 1 },
  name: { color: colors.text, fontWeight: '700' },
  meta: { color: colors.textSecondary, marginTop: 2 },
  remove: { color: colors.danger, fontWeight: '700' },
});
