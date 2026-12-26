import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import Icon from '../components/Icon';
import ScheduleListingPicker, { formatScheduleTime, isFutureSchedule } from '../components/ScheduleListingPicker';
import { api } from '../services/api';
import { applyScheduleToDrafts, enqueueImportedDrafts } from '../utils/listingDrafts';
import { startListingDraftWorker } from '../services/listingDraftWorker';
import { ROUTES } from '../navigation/helpers';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';

const SHEET_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

function isExcel(name, mime) {
  const file = String(name || '').toLowerCase();
  const type = String(mime || '').toLowerCase();
  return file.endsWith('.xlsx') || file.endsWith('.xls') || type.includes('spreadsheet') || type.includes('excel');
}

export default function ShopBulkImportScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [scheduleAt, setScheduleAt] = useState(null);
  const [applying, setApplying] = useState(false);

  const pickFile = async () => {
    if (busy) return;
    const picked = await DocumentPicker.getDocumentAsync({
      type: SHEET_TYPES,
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    setBusy(true);
    setResult(null);
    setScheduleAt(null);
    try {
      const shopRes = await api.getMyShop();
      const shopId = shopRes.data?.shop?._id;
      if (!shopId) {
        Alert.alert(t('shopBulk.needShop'));
        return;
      }
      const excel = isExcel(asset.name, asset.mimeType);
      const payload = { filename: asset.name || (excel ? 'items.xlsx' : 'items.csv') };
      if (excel) {
        payload.fileBase64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      } else {
        payload.csv = await new File(asset.uri).text();
      }
      const { data, error } = await api.bulkImportListings(payload);
      if (error || !data?.items?.length) {
        Alert.alert(t('shopBulk.failedTitle'), error || t('shopBulk.empty'));
        return;
      }
      const created = await enqueueImportedDrafts({ items: data.items, shopId });
      startListingDraftWorker();
      setResult({
        count: created.length,
        ids: created.map((draft) => draft.id),
        skipped: data.skipped || 0,
        truncated: data.truncated,
      });
    } catch (err) {
      Alert.alert(t('shopBulk.failedTitle'), err?.message || t('shopBulk.failedBody'));
    } finally {
      setBusy(false);
    }
  };

  const applyImportedSchedule = async () => {
    if (applying || !result?.ids?.length) return;
    if (!scheduleAt || !isFutureSchedule(scheduleAt)) {
      Alert.alert(t('scheduleListing.pastTitle'), t('scheduleListing.pastBody'));
      return;
    }
    setApplying(true);
    await applyScheduleToDrafts(result.ids, scheduleAt.toISOString());
    setApplying(false);
    Alert.alert(t('shopBulk.scheduleAppliedTitle'), t('shopBulk.scheduleAppliedBody', { when: formatScheduleTime(scheduleAt) }));
  };

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient colors={[colors.primaryDark || colors.primary, colors.primary]} style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.backBtn}>
          <Icon name="chevron-back" size={22} color={colors.onPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('shopBulk.title')}</Text>
        <View style={styles.backBtn} />
      </LinearGradient>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.lead}>{t('shopBulk.lead')}</Text>
        <Text style={styles.hint}>{t('shopBulk.columns')}</Text>
        <Pressable style={[styles.pickBtn, busy && styles.btnOff]} onPress={pickFile} disabled={busy}>
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Icon name="document-outline" size={18} color={colors.onPrimary} />}
          <Text style={styles.pickText}>{busy ? t('shopBulk.reading') : t('shopBulk.pick')}</Text>
        </Pressable>
        {result ? (
          <View style={styles.result}>
            <Text style={styles.resultTitle}>{t('shopBulk.doneTitle', { count: result.count })}</Text>
            <Text style={styles.hint}>{t('shopBulk.doneBody')}</Text>
            {result.skipped ? <Text style={styles.hint}>{t('shopBulk.skipped', { count: result.skipped })}</Text> : null}
            {result.truncated ? <Text style={styles.hint}>{t('shopBulk.truncated')}</Text> : null}
            <Text style={styles.resultTitle}>{t('shopBulk.scheduleTitle')}</Text>
            <Text style={styles.hint}>{t('shopBulk.scheduleHint')}</Text>
            <ScheduleListingPicker value={scheduleAt} onChange={setScheduleAt} />
            <Pressable style={[styles.pickBtn, applying && styles.btnOff]} onPress={applyImportedSchedule} disabled={applying}>
              {applying ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.pickText}>{t('shopBulk.scheduleApply')}</Text>}
            </Pressable>
            <Pressable style={styles.secondaryBtn} onPress={() => navigation.navigate(ROUTES.SHOP_DRAFTS)}>
              <Text style={styles.secondaryText}>{t('shopBulk.openDrafts')}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: colors.onGradient || colors.onPrimary },
  body: { padding: 16, gap: 12 },
  lead: { fontSize: 16, fontWeight: '700', color: colors.text },
  hint: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  pickBtn: {
    marginTop: 8,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnOff: { opacity: 0.6 },
  pickText: { color: colors.onPrimary, fontWeight: '800', fontSize: 15 },
  result: { marginTop: 8, padding: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 6 },
  resultTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  secondaryBtn: { marginTop: 8, alignSelf: 'flex-start', paddingVertical: 8 },
  secondaryText: { color: colors.primary, fontWeight: '800' },
});
