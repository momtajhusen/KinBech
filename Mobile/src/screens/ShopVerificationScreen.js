import { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import {
  Image,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import i18n from 'i18next';
import { FormScroll } from '../components/FormScroll';
import GradientButton from '../components/GradientButton';
import { AlertModal, showErrorAlert, showSuccessAlert, showImageSafetyAlert } from '../components/AlertModal';
import { ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { uploadMediaUri } from '../utils/mediaUpload';
import { resolveMediaUrl } from '../utils/listing';
import { useTheme, useThemedStyles, ThemeStatusBar, formInputStyle, formLabelStyle } from '../theme';
import { dateLocale } from '../i18n';

const DOC_LABELS = [
  { key: 'PAN certificate', icon: 'card-outline' },
  { key: 'VAT certificate', icon: 'receipt-outline' },
  { key: 'Business registration', icon: 'document-text-outline' },
  { key: 'Other', icon: 'attach-outline' },
];

const DOC_LABEL_KEYS = {
  'PAN certificate': 'shopVerification.docPan',
  'VAT certificate': 'shopVerification.docVat',
  'Business registration': 'shopVerification.docRegistration',
  Other: 'shopVerification.docOther',
  'Business document': 'shopVerification.docBusiness',
};

function statusCopy(shop) {
  if (shop?.isVerified || shop?.verificationStatus === 'approved') {
    return {
      label: 'shopVerification.statusVerified',
      detailKey: 'shopVerification.statusVerifiedDetail',
      colorKey: 'success',
      icon: 'shield-checkmark',
    };
  }
  if (shop?.verificationStatus === 'pending') {
    return {
      label: 'shopVerification.statusPending',
      detailKey: 'shopVerification.statusPendingDetail',
      colorKey: 'warning',
      icon: 'time-outline',
    };
  }
  if (shop?.verificationStatus === 'rejected') {
    return {
      label: 'shopVerification.statusRejected',
      detail: shop?.verificationNotes || '',
      detailKey: 'shopVerification.statusRejectedDetail',
      colorKey: 'danger',
      icon: 'alert-circle-outline',
    };
  }
  return {
    label: 'shopVerification.statusNone',
    detailKey: 'shopVerification.statusNoneDetail',
    colorKey: 'textSecondary',
    icon: 'shield-outline',
  };
}

export default function ShopVerificationScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [shop, setShop] = useState(null);
  const [panNumber, setPanNumber] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [documents, setDocuments] = useState([]);
  const [docLabel, setDocLabel] = useState(DOC_LABELS[0].key);
  const [alertConfig, setAlertConfig] = useState(null);

  const loadShop = useCallback(async () => {
    setLoading(true);
    const { data, error } = await api.getMyShop();
    setLoading(false);
    if (error || !data?.shop) {
      setAlertConfig(
        showErrorAlert({
          title: i18n.t('shopVerification.noShopTitle'),
          message: error || i18n.t('shopVerification.noShopMsg'),
          onConfirm: () => {
            setAlertConfig(null);
            navigation.replace(ROUTES.CREATE_SHOP);
          },
        })
      );
      return;
    }
    const s = data.shop;
    setShop(s);
    setPanNumber(s.panNumber || '');
    setVatNumber(s.vatNumber || '');
    setDocuments(Array.isArray(s.businessDocuments) ? s.businessDocuments : []);
  }, [navigation]);

  useEffect(() => {
    loadShop();
  }, [loadShop]);

  const pickDocument = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setAlertConfig(
        showErrorAlert({
          title: t('shopVerification.permissionTitle'),
          message: t('shopVerification.permissionMsg'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;

    setSaving(true);
    const uploaded = await uploadMediaUri(result.assets[0].uri, 'documents');
    setSaving(false);
    if (uploaded.error) {
      setAlertConfig(
        uploaded.isSafetyBlock || uploaded.errorCode
          ? showImageSafetyAlert({
              code: uploaded.errorCode,
              message: uploaded.error,
              issues: uploaded.issues,
              onConfirm: () => setAlertConfig(null),
            })
          : showErrorAlert({
              title: t('shopVerification.uploadFailed'),
              message: uploaded.error,
              onConfirm: () => setAlertConfig(null),
            })
      );
      return;
    }
    setDocuments((prev) => [
      ...prev,
      {
        url: uploaded.url,
        viewUrl: uploaded.viewUrl,
        label: docLabel,
        uploadedAt: new Date().toISOString(),
      },
    ]);
  };

  const removeDoc = (index) => {
    setDocuments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    const shopId = shop?._id || shop?.id;
    if (!shopId) return;

    setSaving(true);
    const { data, error } = await api.updateShop(shopId, {
      panNumber: panNumber.trim(),
      vatNumber: vatNumber.trim(),
      businessDocuments: documents.map((d) => ({
        url: d.url,
        label: d.label || 'Business document',
      })),
    });
    setSaving(false);

    if (error) {
      setAlertConfig(
        showErrorAlert({
          title: t('shopVerification.saveFailed'),
          message: error,
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }

    if (data?.shop) {
      setShop(data.shop);
      setPanNumber(data.shop.panNumber || '');
      setVatNumber(data.shop.vatNumber || '');
      setDocuments(Array.isArray(data.shop.businessDocuments) ? data.shop.businessDocuments : []);
    }

    setAlertConfig(
      showSuccessAlert({
        title: t('shopVerification.savedTitle'),
        message:
          data?.shop?.isVerified
            ? t('shopVerification.savedVerifiedMsg')
            : t('shopVerification.savedPendingMsg'),
        onConfirm: () => setAlertConfig(null),
      })
    );
  };

  const status = statusCopy(shop);
  const statusColor =
    status.colorKey === 'success'
      ? colors.success || colors.primary
      : status.colorKey === 'warning'
        ? colors.warning || '#D97706'
        : status.colorKey === 'danger'
          ? colors.danger
          : colors.textSecondary;

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient
        colors={colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <View style={styles.headerTop}>
          <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.backBtn} accessibilityLabel={t('shopVerification.back')}>
            <Icon name="chevron-back" size={24} color={colors.onGradient} />
          </Pressable>
          <Text style={styles.headerTitle}>{t('shopVerification.title')}</Text>
          <View style={{ width: 40 }} />
        </View>
        <Text style={styles.headerSubtitle}>
          {t('shopVerification.subtitle')}
        </Text>
      </LinearGradient>

      {!shop && loading ? null : (
        <FormScroll
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        >
            <View style={[styles.statusCard, { borderColor: statusColor }]}>
              <View style={[styles.statusIcon, { backgroundColor: `${statusColor}18` }]}>
                <Icon name={status.icon} size={22} color={statusColor} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.statusLabel, { color: statusColor }]}>{t(status.label)}</Text>
                <Text style={styles.statusDetail}>{status.detail || t(status.detailKey)}</Text>
              </View>
            </View>

            <Text style={styles.sectionTitle}>{t('shopVerification.taxIds')}</Text>
            <Text style={styles.sectionHint}>
              {t('shopVerification.taxIdsHint')}
            </Text>

            <View style={styles.fieldCard}>
              <Text style={styles.fieldLabel}>{t('shopVerification.panNumber')}</Text>
              <TextInput
                value={panNumber}
                onChangeText={setPanNumber}
                placeholder={t('shopVerification.panPlaceholder')}
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="characters"
                style={styles.input}
              />
            </View>

            <View style={styles.fieldCard}>
              <Text style={styles.fieldLabel}>{t('shopVerification.vatNumber')}</Text>
              <TextInput
                value={vatNumber}
                onChangeText={setVatNumber}
                placeholder={t('shopVerification.vatPlaceholder')}
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="characters"
                style={styles.input}
              />
            </View>

            <Text style={styles.sectionTitle}>{t('shopVerification.documents')}</Text>
            <Text style={styles.sectionHint}>
              {t('shopVerification.documentsHint')}
            </Text>

            <View style={styles.chipRow}>
              {DOC_LABELS.map((item) => {
                const active = docLabel === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setDocLabel(item.key)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Icon
                      name={item.icon}
                      size={14}
                      color={active ? colors.onPrimary : colors.textSecondary}
                    />
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{t(DOC_LABEL_KEYS[item.key])}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable style={styles.uploadBtn} onPress={pickDocument} disabled={saving}>
              <Icon name="cloud-upload-outline" size={20} color={colors.icon} />
              <Text style={styles.uploadBtnText}>{t('shopVerification.uploadDoc', { label: t(DOC_LABEL_KEYS[docLabel]) })}</Text>
            </Pressable>

            {documents.length ? (
              <View style={styles.docList}>
                {documents.map((doc, index) => (
                  <View key={`${doc.url}-${index}`} style={styles.docRow}>
                    <Image
                      source={{ uri: resolveMediaUrl(doc.viewUrl || doc.url) }}
                      style={styles.docThumb}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.docLabel}>{doc.label ? (DOC_LABEL_KEYS[doc.label] ? t(DOC_LABEL_KEYS[doc.label]) : doc.label) : t('shopVerification.document')}</Text>
                      <Text style={styles.docMeta} numberOfLines={1}>
                        {doc.uploadedAt
                          ? t('shopVerification.uploadedOn', { date: new Date(doc.uploadedAt).toLocaleDateString(dateLocale()) })
                          : t('shopVerification.privateNote')}
                      </Text>
                    </View>
                    <Pressable onPress={() => removeDoc(index)} hitSlop={10} accessibilityLabel={t('shopVerification.removeDoc')}>
                      <Icon name="trash-outline" size={18} color={colors.danger} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.emptyDocs}>{t('shopVerification.noDocs')}</Text>
            )}

            <GradientButton
              title={saving ? t('shopVerification.saving') : t('shopVerification.submit')}
              icon="shield-checkmark-outline"
              disabled={saving}
              onPress={handleSave}
              style={styles.submit}
            />
        </FormScroll>
      )}

      <AlertModal
        visible={!!alertConfig}
        onClose={() => setAlertConfig(null)}
        {...(alertConfig || {})}
      />
      {loading && !shop ? <ScreenSkeleton /> : null}
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 18,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.onGradient,
  },
  headerSubtitle: {
    fontSize: 13,
    color: colors.onGradient,
    opacity: 0.9,
    lineHeight: 18,
    paddingHorizontal: 4,
  },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 12 },
  statusCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: colors.surface,
    marginBottom: 8,
  },
  statusIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusLabel: { fontSize: 15, fontWeight: '800', marginBottom: 4 },
  statusDetail: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginTop: 8,
  },
  sectionHint: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: 4,
  },
  fieldCard: {},
  fieldLabel: formLabelStyle(colors),
  input: { ...formInputStyle(colors), height: 40, paddingVertical: 0 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  chipTextActive: { color: colors.onPrimary },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  uploadBtnText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  docList: { gap: 10 },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  docThumb: { width: 48, height: 48, borderRadius: 8, backgroundColor: colors.iconBackground },
  docLabel: { fontSize: 14, fontWeight: '700', color: colors.text },
  docMeta: { fontSize: 11, color: colors.textTertiary, marginTop: 2 },
  emptyDocs: { fontSize: 13, color: colors.textTertiary, textAlign: 'center', paddingVertical: 8 },
  submit: { marginTop: 12 },
});
