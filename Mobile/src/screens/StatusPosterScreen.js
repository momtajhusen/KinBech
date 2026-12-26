import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import EmptyState from '../components/EmptyState';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import { ensureFreshToken, getAuthToken } from '../services/api';
import { getApiBaseUrlCandidates } from '../config/apiUrl';
import { useTheme } from '../theme';

const TEMPLATES = ['market', 'festival', 'clean'];
const LANGS = ['ne', 'hi', 'en'];

export default function StatusPosterScreen({ navigation, route }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const visitId = route.params?.visitId || '';
  const [template, setTemplate] = useState('market');
  const [lang, setLang] = useState(LANGS.includes(i18n.language) ? i18n.language : 'ne');
  const [uri, setUri] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const pathSuffix = visitId
    ? `/agent/visits/${visitId}/status-poster.png`
    : '/shops/mine/status-poster.png';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await ensureFreshToken();
      const token = getAuthToken();
      const filename = `kinbech-status-${template}-${lang}.png`;
      const fileUri = `${FileSystem.cacheDirectory}${filename}`;
      let lastError = null;
      for (const baseUrl of getApiBaseUrlCandidates()) {
        try {
          const result = await FileSystem.downloadAsync(
            `${baseUrl.replace(/\/+$/, '')}${pathSuffix}?template=${template}&lang=${lang}`,
            fileUri,
            { headers: token ? { Authorization: `Bearer ${token}` } : {} }
          );
          if (result.status === 200) {
            setUri(result.uri);
            setLoading(false);
            return;
          }
          lastError = new Error(t('statusPoster.failed'));
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError || new Error(t('statusPoster.failed'));
    } catch (err) {
      setUri('');
      setError(err?.message || t('statusPoster.failed'));
    } finally {
      setLoading(false);
    }
  }, [lang, pathSuffix, t, template]);

  useEffect(() => { load(); }, [load]);

  const share = async () => {
    if (!uri || busy) return;
    setBusy('share');
    try {
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: t('statusPoster.share'), UTI: 'public.png' });
      } else {
        Alert.alert(t('statusPoster.title'), t('statusPoster.shareUnavailable'));
      }
    } catch {
      /* user dismissed */
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    if (!uri || busy) return;
    setBusy('save');
    try {
      const permission = await requestPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert(t('statusPoster.title'), t('statusPoster.galleryPermission'));
        return;
      }
      await Asset.create(uri);
      Alert.alert(t('statusPoster.title'), t('statusPoster.saved'));
    } catch (err) {
      Alert.alert(t('statusPoster.title'), err?.message || t('statusPoster.saveFailed'));
    } finally {
      setBusy('');
    }
  };

  const chip = (on) => ({
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: on ? colors.primary : colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 8,
    marginBottom: 8,
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 8 }}>
      <Pressable onPress={() => navigation.goBack()} style={{ paddingHorizontal: 16, marginBottom: 8 }}>
        <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('statusPoster.back')}</Text>
      </Pressable>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}>
        <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text }}>{t('statusPoster.title')}</Text>
        <Text style={{ color: colors.textMuted, marginTop: 6, marginBottom: 12 }}>{t('statusPoster.hint')}</Text>
        <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 6 }}>{t('statusPoster.template')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {TEMPLATES.map((key) => (
            <Pressable key={key} onPress={() => setTemplate(key)} style={chip(template === key)}>
              <Text style={{ color: template === key ? '#fff' : colors.text, fontWeight: '700' }}>{t(`statusPoster.${key}`)}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 6 }}>{t('statusPoster.language')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
          {LANGS.map((key) => (
            <Pressable key={key} onPress={() => setLang(key)} style={chip(lang === key)}>
              <Text style={{ color: lang === key ? '#fff' : colors.text, fontWeight: '700' }}>{t(`statusPoster.lang_${key}`)}</Text>
            </Pressable>
          ))}
        </View>
        {loading ? <ScreenSkeleton headerHeight={0} /> : null}
        {!loading && error ? (
          <EmptyState compact icon="image-outline" title={t('statusPoster.failed')} body={error} buttonLabel={t('statusPoster.retry')} onButtonPress={load} />
        ) : null}
        {!loading && uri ? (
          <Image source={{ uri }} style={{ width: '100%', aspectRatio: 1080 / 1920, borderRadius: 18, backgroundColor: colors.surface }} resizeMode="contain" />
        ) : null}
        {!loading && uri ? (
          <View style={{ gap: 10, marginTop: 14 }}>
            <Pressable onPress={share} style={{ backgroundColor: colors.primary, borderRadius: 14, padding: 14 }}>
              {busy === 'share' ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', textAlign: 'center', fontWeight: '800' }}>{t('statusPoster.share')}</Text>}
            </Pressable>
            <Pressable onPress={save} style={{ borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.border }}>
              {busy === 'save' ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.text, textAlign: 'center', fontWeight: '800' }}>{t('statusPoster.save')}</Text>}
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
