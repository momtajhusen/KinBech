import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import Icon from '../components/Icon';
import EmptyState from '../components/EmptyState';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import { api, ensureFreshToken, getAuthToken } from '../services/api';
import { getApiBaseUrlCandidates } from '../config/apiUrl';
import { formatPrice } from '../utils/listing';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';

function recentMonths(count = 12) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - index, 1));
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    return key;
  });
}

function monthLabel(key, language) {
  const [year, month] = String(key).split('-').map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, 1));
  const locale = language === 'ne' ? 'ne-NP' : language === 'hi' ? 'hi-IN' : 'en-GB';
  return date.toLocaleDateString(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export default function SalesReportScreen({ navigation }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const months = useMemo(() => recentMonths(), []);
  const [month, setMonth] = useState(months[0]);
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  const load = useCallback(async (nextMonth = month) => {
    setLoading(true);
    setError('');
    const { data, error: err } = await api.getMyShopSalesReport(nextMonth);
    setLoading(false);
    if (err || !data) {
      setReport(null);
      setError(err || t('salesReport.loadError'));
      return;
    }
    setReport(data);
  }, [month, t]);

  const { refreshing, onRefresh } = usePullRefresh(() => load(month));

  useFocusEffect(
    useCallback(() => {
      load(month);
    }, [load, month])
  );

  const pickMonth = (next) => {
    if (next === month) return;
    setMonth(next);
  };

  const download = async (kind) => {
    if (exporting || !report) return;
    setExporting(kind);
    try {
      await ensureFreshToken();
      const token = getAuthToken();
      const ext = kind === 'pdf' ? 'pdf' : 'xlsx';
      const filename = `kinbech-sales-${report.month}.${ext}`;
      const fileUri = `${FileSystem.cacheDirectory}${filename}`;
      let lastError = null;
      let saved = '';
      for (const baseUrl of getApiBaseUrlCandidates()) {
        try {
          const result = await FileSystem.downloadAsync(
            `${baseUrl.replace(/\/+$/, '')}/shops/mine/sales-report.${ext}?month=${encodeURIComponent(report.month)}`,
            fileUri,
            { headers: token ? { Authorization: `Bearer ${token}` } : {} }
          );
          if (result.status === 200) {
            saved = result.uri;
            break;
          }
          lastError = new Error(t('salesReport.downloadStatus', { status: result.status }));
        } catch (err) {
          lastError = err;
        }
      }
      if (!saved) throw lastError || new Error(t('salesReport.downloadFailed'));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(saved, {
          mimeType: kind === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: t('salesReport.shareTitle'),
          UTI: kind === 'pdf' ? 'com.adobe.pdf' : 'org.openxmlformats.spreadsheetml.sheet',
        });
      } else {
        Alert.alert(t('salesReport.savedTitle'), t('salesReport.savedBody'));
      }
    } catch (err) {
      Alert.alert(t('salesReport.downloadFailed'), err?.message || t('salesReport.downloadFailed'));
    } finally {
      setExporting('');
    }
  };

  const totals = report?.totals || {};

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient colors={[colors.primaryDark || colors.primary, colors.primary]} style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.backBtn}>
          <Icon name="chevron-back" size={22} color={colors.onPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('salesReport.title')}</Text>
        <View style={styles.backBtn} />
      </LinearGradient>

      {loading && !report ? (
        <ScreenSkeleton />
      ) : error && !report ? (
        <EmptyState icon="document-text-outline" title={t('salesReport.noShop')} body={error} />
      ) : (
        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
          refreshControl={refreshControl(colors, refreshing, onRefresh)}
        >
          <Text style={styles.shopName}>{report?.shop?.name || t('salesReport.yourShop')}</Text>
          <Text style={styles.label}>{t('salesReport.month')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.months}>
            {months.map((key) => {
              const on = key === month;
              return (
                <Pressable key={key} style={[styles.monthChip, on && styles.monthChipOn]} onPress={() => pickMonth(key)}>
                  <Text style={[styles.monthText, on && styles.monthTextOn]}>{monthLabel(key, i18n.language)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.stats}>
            <Stat label={t('salesReport.sold')} value={String(totals.salesCount || 0)} styles={styles} />
            <Stat label={t('salesReport.amount')} value={formatPrice(totals.salesAmount || 0)} styles={styles} />
            <Stat label={t('salesReport.views')} value={String(totals.views || 0)} styles={styles} />
            <Stat label={t('salesReport.calls')} value={String(totals.calls || 0)} styles={styles} />
          </View>

          <View style={styles.exportRow}>
            <Pressable style={styles.exportBtn} onPress={() => download('pdf')} disabled={Boolean(exporting)}>
              {exporting === 'pdf' ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.exportText}>{t('salesReport.pdf')}</Text>}
            </Pressable>
            <Pressable style={[styles.exportBtn, styles.exportAlt]} onPress={() => download('xlsx')} disabled={Boolean(exporting)}>
              {exporting === 'xlsx' ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.exportAltText}>{t('salesReport.excel')}</Text>}
            </Pressable>
          </View>

          <Text style={styles.section}>{t('salesReport.items')}</Text>
          <Text style={styles.hint}>{t('salesReport.viewsHint')}</Text>
          {(report?.items || []).length ? (
            report.items.map((item) => (
              <View key={String(item.id)} style={styles.item}>
                <Text style={styles.itemTitle} numberOfLines={2}>{item.title}</Text>
                <Text style={styles.itemMeta}>
                  {t('salesReport.itemMeta', { views: item.views || 0, calls: item.calls || 0 })}
                  {item.sold ? ` · ${t('salesReport.soldFor', { amount: formatPrice(item.salesAmount || 0) })}` : ''}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.hint}>{t('salesReport.emptyItems')}</Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function Stat({ label, value, styles }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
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
  body: { padding: 16, gap: 10 },
  shopName: { fontSize: 20, fontWeight: '800', color: colors.text },
  label: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  months: { gap: 8, paddingVertical: 2 },
  monthChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  monthChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  monthText: { fontSize: 12, fontWeight: '700', color: colors.text },
  monthTextOn: { color: colors.onPrimary },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { width: '48%', backgroundColor: colors.surface, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: colors.border, gap: 4 },
  statValue: { fontSize: 18, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 12, color: colors.textSecondary },
  exportRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  exportBtn: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  exportText: { color: colors.onPrimary, fontWeight: '800' },
  exportAlt: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primary },
  exportAltText: { color: colors.primary, fontWeight: '800' },
  section: { marginTop: 8, fontSize: 15, fontWeight: '800', color: colors.text },
  hint: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  item: { padding: 12, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 4 },
  itemTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  itemMeta: { fontSize: 12, color: colors.textSecondary },
});
