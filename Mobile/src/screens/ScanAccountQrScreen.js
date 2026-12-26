import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { useTheme, ThemeStatusBar } from '../theme';

const CODE_RE = /(?:kinbech:\/\/account-link\/)?([A-Za-z0-9_-]{20,64})/i;

export default function ScanAccountQrScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { addClaimedAccount } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef(false);

  const onScanned = useCallback(
    async ({ data }) => {
      if (lock.current || busy) return;
      const match = String(data || '').trim().match(CODE_RE);
      const code = match && String(data).includes('account-link') ? match[1] : '';
      if (!code) {
        lock.current = true;
        setMessage(t('accounts.notAccountQr'));
        setTimeout(() => {
          lock.current = false;
          setMessage('');
        }, 1600);
        return;
      }
      lock.current = true;
      setBusy(true);
      const { data: claimed, error } = await api.claimAccountLink(code);
      if (error || !claimed?.token || !claimed?.user) {
        setBusy(false);
        setMessage(error || t('accounts.claimFailed'));
        setTimeout(() => {
          lock.current = false;
          setMessage('');
        }, 1800);
        return;
      }
      try {
        await addClaimedAccount(claimed);
        navigation.navigate('Accounts');
      } catch (claimError) {
        setMessage(claimError.message || t('accounts.claimFailed'));
        setTimeout(() => {
          lock.current = false;
          setMessage('');
        }, 1800);
      } finally {
        setBusy(false);
      }
    },
    [addClaimedAccount, busy, navigation, t]
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <ThemeStatusBar variant="header" />
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 14, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10}>
          <Icon name="chevron-back" size={22} color="#FFFFFF" />
        </Pressable>
        <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '800' }}>{t('accounts.scanQr')}</Text>
      </View>
      {!permission?.granted ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: '#FFFFFF', textAlign: 'center', marginBottom: 12 }}>{t('accounts.cameraBody')}</Text>
          <Pressable onPress={requestPermission} style={{ backgroundColor: colors.primary, borderRadius: 12, padding: 12 }}>
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>{t('accounts.allowCamera')}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {focused ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={busy ? undefined : onScanned}
            />
          ) : null}
          <View style={{ position: 'absolute', left: 20, right: 20, bottom: insets.bottom + 24 }}>
            <Text style={{ color: '#FFFFFF', textAlign: 'center' }}>{message || t('accounts.scanHint')}</Text>
            {busy ? <ActivityIndicator color="#FFFFFF" style={{ marginTop: 10 }} /> : null}
          </View>
        </View>
      )}
    </View>
  );
}
