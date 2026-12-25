import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GradientButton from '../components/GradientButton';
import { FormScroll } from '../components/FormScroll';
import { EditField, EditSection, FieldRow } from '../components/ProfileEditKit';
import { AlertModal, showErrorAlert, showImageSafetyAlert } from '../components/AlertModal';
import { finishLogin } from '../components/LoginPrompt';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { uploadMediaUri } from '../utils/mediaUpload';
import { resolveMediaUrl } from '../utils/listing';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { useCategories } from '../utils/categories';
import { coordsForPlaceName, formatCityDistrict } from '../utils/locations';

const SELL_TYPES = [
  {
    id: 'individual',
    icon: 'person',
    title: 'profileSetup.types.individual.title',
    desc: 'profileSetup.types.individual.desc',
    perks: ['profileSetup.types.individual.perk1', 'profileSetup.types.individual.perk2', 'profileSetup.types.individual.perk3'],
  },
  {
    id: 'shop',
    icon: 'storefront',
    title: 'profileSetup.types.shop.title',
    desc: 'profileSetup.types.shop.desc',
    perks: ['profileSetup.types.shop.perk1', 'profileSetup.types.shop.perk2', 'profileSetup.types.shop.perk3'],
  },
];

const HOUR_PRESETS = ['9:00 AM - 8:00 PM', '10:00 AM - 7:00 PM', '7:00 AM - 9:00 PM', 'Open 24 hours'];

const createStyles = (colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    marginHorizontal: -16,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 56,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 20,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  headerBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.onGradient,
    letterSpacing: 0.3,
  },
  headerPct: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.onGradient,
  },
  welcome: {
    fontSize: 25,
    fontWeight: '800',
    color: colors.onGradient,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13.5,
    lineHeight: 19,
    color: 'rgba(255,255,255,0.86)',
  },
  progressTrack: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 16,
  },
  progressSeg: {
    flex: 1,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  progressSegDone: {
    backgroundColor: colors.onGradient,
  },
  stepRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 9,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepText: {
    fontSize: 11,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.7)',
  },
  stepTextDone: {
    color: colors.onGradient,
  },
  content: {
    paddingHorizontal: 16,
    gap: 14,
  },
  previewCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarWrap: {
    width: 84,
    height: 84,
  },
  avatarRing: {
    width: 84,
    height: 84,
    borderRadius: 42,
    padding: 3,
  },
  avatarRingStore: {
    borderRadius: 24,
  },
  avatarInner: {
    flex: 1,
    borderRadius: 39,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarInnerStore: {
    borderRadius: 21,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.surface,
  },
  previewCopy: {
    flex: 1,
  },
  previewEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  previewName: {
    marginTop: 3,
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  previewPlaceholder: {
    color: colors.textTertiary,
  },
  previewMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  previewMetaText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.textMuted,
  },
  previewPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  pillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  photoActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  photoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  photoBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.text,
  },
  photoBtnIconOnly: {
    flex: 0,
    width: 38,
  },
  verifiedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: `${colors.success}1F`,
  },
  verifiedTagText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.success,
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 30,
    paddingHorizontal: 9,
    marginRight: -6,
    borderRadius: 9,
    backgroundColor: `${colors.primary}1A`,
  },
  gpsBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.primary,
  },
  typePicker: {
    marginTop: -56,
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    shadowColor: colors.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  typePickerLabel: {
    marginBottom: 8,
    marginLeft: 2,
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
  },
  typeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  typeTile: {
    flex: 1,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  typeTileActive: {
    borderColor: colors.primary,
    backgroundColor: `${colors.primary}14`,
  },
  typeTileTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  typeIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: `${colors.primary}1A`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeIconActive: {
    backgroundColor: colors.primary,
  },
  typeTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
  typeTitleActive: {
    color: colors.primary,
  },
  typeDesc: {
    marginTop: 1,
    fontSize: 11.5,
    color: colors.textMuted,
  },
  perkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 10,
    marginLeft: 2,
  },
  perk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  perkText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  labelError: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.danger,
    marginBottom: 6,
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 5,
    paddingRight: 11,
    paddingVertical: 5,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  catIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  preset: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  presetActive: {
    borderColor: colors.primary,
    backgroundColor: `${colors.primary}14`,
  },
  presetText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  presetTextActive: {
    color: colors.primary,
  },
  taxHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  taxTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  taxHint: {
    marginTop: 1,
    fontSize: 11,
    color: colors.textMuted,
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: `${colors.info}14`,
  },
  noteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  submitWrap: {
    marginTop: 2,
  },
  submitHint: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 11.5,
    color: colors.textMuted,
  },
});

export default function ProfileSetupScreen({ navigation }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { user, saveSession, logout, isLoggedIn } = useAuth();
  const shopCategories = useCategories('shop');
  const leavingRef = useRef(false);
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const accountEmail = user?.email || '';
  const [location, setLocation] = useState('');
  const [coordinates, setCoordinates] = useState(null);
  const [avatarUri, setAvatarUri] = useState(user?.avatarUrl || '');
  const [sellerTypePreference, setSellerTypePreference] = useState('individual');
  const [shopName, setShopName] = useState('');
  const [shopCategory, setShopCategory] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [openingHours, setOpeningHours] = useState('9:00 AM - 8:00 PM');
  const [panNumber, setPanNumber] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const isShop = sellerTypePreference === 'shop';

  const steps = [
    { label: t('profileSetup.steps.photo'), done: Boolean(avatarUri) },
    { label: t('profileSetup.steps.name'), done: Boolean(name.trim()) },
    { label: t('profileSetup.steps.location'), done: Boolean(location.trim()) },
    ...(isShop
      ? [
          { label: t('profileSetup.steps.storeName'), done: Boolean(shopName.trim()) },
          { label: t('profileSetup.steps.category'), done: Boolean(shopCategory) },
        ]
      : []),
  ];
  const doneCount = steps.filter((step) => step.done).length;
  const pct = Math.round((doneCount / steps.length) * 100);

  const nameError = submitted && !name.trim() ? t('profileSetup.nameError') : '';
  const locationError = submitted && !location.trim() ? t('profileSetup.locationError') : '';
  const shopNameError = submitted && isShop && !shopName.trim() ? t('profileSetup.shopNameError') : '';
  const categoryError = submitted && isShop && !shopCategory;

  const showError = (title, message) =>
    setAlertConfig(showErrorAlert({ title, message, onConfirm: () => setAlertConfig(null) }));

  const pickImage = async (source = 'library') => {
    try {
      const fromCamera = source === 'camera';
      const { status } = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        showError(
          t('profileSetup.permissionTitle'),
          fromCamera
            ? t('profileSetup.cameraPermission')
            : t('profileSetup.libraryPermission')
        );
        return;
      }

      const options = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 };
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

      if (!result.canceled && result.assets[0]) {
        setAvatarUri(result.assets[0].uri);
      }
    } catch {
      showError(t('profileSetup.errorTitle'), t('profileSetup.pickFailed'));
    }
  };

  const getCurrentLocation = async ({ silent = false } = {}) => {
    try {
      setLocationLoading(true);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationLoading(false);
        if (!silent) {
          showError(t('profileSetup.permissionTitle'), t('profileSetup.locationPermission'));
        }
        return;
      }

      const currentLocation = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = currentLocation.coords;
      const reverseGeocode = await Location.reverseGeocodeAsync({ latitude, longitude });
      const locationName = formatCityDistrict(reverseGeocode[0]) || 'Unknown Location';

      setLocation(locationName);
      setCoordinates({ latitude, longitude });
      setLocationLoading(false);
    } catch {
      setLocationLoading(false);
      if (!silent) {
        showError(t('profileSetup.locationErrorTitle'), t('profileSetup.locationFailed'));
      }
    }
  };

  useEffect(() => {
    getCurrentLocation({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The account stays incomplete until "Complete Profile" succeeds, so back/gesture can't skip this screen.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: false });
    return navigation.addListener('beforeRemove', (event) => {
      // Resets come from session expiry or logout; only block back / pop.
      if (leavingRef.current || !isLoggedIn || event.data.action.type === 'RESET') return;
      event.preventDefault();
      setAlertConfig({
        type: 'warning',
        title: t('profileSetup.finishTitle'),
        message: t('profileSetup.finishMessage'),
        primaryButton: { text: t('profileSetup.continueSetup'), onPress: () => setAlertConfig(null) },
        secondaryButton: {
          text: t('profileSetup.logout'),
          onPress: async () => {
            leavingRef.current = true;
            setAlertConfig(null);
            await logout();
            navigation.reset({ index: 0, routes: [{ name: ROUTES.MAIN_TABS }] });
          },
        },
      });
    });
  }, [navigation, isLoggedIn, logout, t]);

  const completeProfile = async () => {
    setSubmitted(true);
    if (!name.trim()) {
      showError(t('profileSetup.nameRequiredTitle'), t('profileSetup.nameRequired'));
      return;
    }
    if (!location.trim()) {
      showError(t('profileSetup.locationRequiredTitle'), t('profileSetup.locationRequired'));
      return;
    }

    if (isShop) {
      if (!shopName.trim()) {
        showError(t('profileSetup.storeNameRequiredTitle'), t('profileSetup.storeNameRequired'));
        return;
      }
      if (!shopCategory) {
        showError(t('profileSetup.categoryRequiredTitle'), t('profileSetup.categoryRequired'));
        return;
      }
    }

    setLoading(true);
    try {
      let nextAvatarUrl = avatarUri || '';
      // Remote URLs (the Google profile photo) are stored as-is; only local picks are uploaded.
      if (nextAvatarUrl && !/^https?:\/\//i.test(nextAvatarUrl)) {
        const uploaded = await uploadMediaUri(nextAvatarUrl, isShop ? 'shops' : 'avatars');
        if (uploaded.error) {
          setLoading(false);
          setAlertConfig(
            uploaded.isSafetyBlock || uploaded.errorCode
              ? showImageSafetyAlert({
                  code: uploaded.errorCode,
                  message: uploaded.error,
                  issues: uploaded.issues,
                  onConfirm: () => setAlertConfig(null),
                })
              : showErrorAlert({
                  title: t('profileSetup.photoUploadFailed'),
                  message: uploaded.error,
                  onConfirm: () => setAlertConfig(null),
                })
          );
          return;
        }
        nextAvatarUrl = uploaded.url;
      }

      const namedPlace = coordinates?.latitude != null ? null : coordsForPlaceName(location);
      const profileCoordinates = coordinates?.latitude != null
        ? coordinates
        : namedPlace
          ? { latitude: namedPlace.lat, longitude: namedPlace.lng }
          : undefined;

      const profileFields = {
        name: name.trim(),
        location: location.trim(),
        avatarUrl: nextAvatarUrl,
        coordinates: profileCoordinates,
      };
      // A store account is marked complete (and switched to Store) only after the store exists;
      // otherwise a failed or interrupted store step would leave a finished individual account behind.
      let { data, error } = isShop
        ? await api.updateMe(profileFields)
        : await api.updateProfile({ ...profileFields, sellerTypePreference });

      if (error) {
        setLoading(false);
        showError('Update Failed', error);
        return;
      }

      if (isShop) {
        const shopRes = await api.createShop({
          name: shopName.trim(),
          category: shopCategory,
          logo: nextAvatarUrl || undefined,
          phone,
          address: (shopAddress || location).trim(),
          location: location.trim(),
          openingHours: openingHours.trim() || '9:00 AM - 8:00 PM',
          panNumber: panNumber.trim() || undefined,
          vatNumber: vatNumber.trim() || undefined,
          coordinates: coordinates?.latitude != null
            ? { lat: coordinates.latitude, lng: coordinates.longitude }
            : profileCoordinates
              ? { lat: profileCoordinates.latitude, lng: profileCoordinates.longitude }
              : undefined,
        });
        if (shopRes.error && !String(shopRes.error).toLowerCase().includes('already')) {
          setLoading(false);
          showError(t('profileSetup.storeDetails'), shopRes.error);
          return;
        }
        ({ data, error } = await api.updateProfile({ sellerTypePreference }));
        if (error) {
          setLoading(false);
          showError('Update Failed', error);
          return;
        }
      }

      await saveSession(data.token, data.user);
      setLoading(false);
      leavingRef.current = true;
      finishLogin(navigation);
    } catch {
      setLoading(false);
      showError(t('profileSetup.errorTitle'), t('profileSetup.completeFailed'));
    }
  };

  const previewName = isShop ? shopName.trim() : name.trim();
  const avatarSrc = avatarUri ? resolveMediaUrl(avatarUri) || avatarUri : '';

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient
        colors={colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ height: insets.top }}
      />
      <FormScroll contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}>
        <LinearGradient
          colors={colors.gradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.header}
        >
          <View style={styles.headerTop}>
            <View style={styles.headerBadge}>
              <Icon name="sparkles" size={12} color={colors.onGradient} />
              <Text style={styles.headerBadgeText}>{t('profileSetup.badge')}</Text>
            </View>
            <Text style={styles.headerPct}>{t('profileSetup.pctDone', { pct })}</Text>
          </View>
          <Text style={styles.welcome}>{t('profileSetup.title')}</Text>
          <Text style={styles.subtitle}>{t('profileSetup.subtitle')}</Text>
          <View style={styles.progressTrack}>
            {steps.map((step) => (
              <View key={step.label} style={[styles.progressSeg, step.done && styles.progressSegDone]} />
            ))}
          </View>
          <View style={styles.stepRow}>
            {steps.map((step) => (
              <View key={step.label} style={styles.step}>
                <Icon
                  name={step.done ? 'checkmark-circle' : 'ellipse-outline'}
                  size={12}
                  color={step.done ? colors.onGradient : 'rgba(255,255,255,0.7)'}
                />
                <Text style={[styles.stepText, step.done && styles.stepTextDone]}>{step.label}</Text>
              </View>
            ))}
          </View>
        </LinearGradient>

        <View style={styles.typePicker}>
          <Text style={styles.typePickerLabel}>{t('profileSetup.sellAs')}</Text>
          <View style={styles.typeRow}>
            {SELL_TYPES.map((type) => {
              const active = sellerTypePreference === type.id;
              return (
                <Pressable
                  key={type.id}
                  style={[styles.typeTile, active && styles.typeTileActive]}
                  onPress={() => setSellerTypePreference(type.id)}
                >
                  <View style={styles.typeTileTop}>
                    <View style={[styles.typeIcon, active && styles.typeIconActive]}>
                      <Icon name={type.icon} size={18} color={active ? colors.onPrimary : colors.primary} />
                    </View>
                    <View style={[styles.radio, active && styles.radioActive]}>
                      {active ? <Icon name="checkmark" size={11} color={colors.onPrimary} /> : null}
                    </View>
                  </View>
                  <Text style={[styles.typeTitle, active && styles.typeTitleActive]}>{t(type.title)}</Text>
                  <Text style={styles.typeDesc} numberOfLines={1}>{t(type.desc)}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.perkRow}>
            {(SELL_TYPES.find((type) => type.id === sellerTypePreference) || SELL_TYPES[0]).perks.map((perk) => (
              <View key={perk} style={styles.perk}>
                <Icon name="checkmark-circle" size={12} color={colors.icon} />
                <Text style={styles.perkText}>{t(perk)}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.previewCard}>
          <View style={styles.previewRow}>
            <Pressable onPress={() => pickImage('library')} style={styles.avatarWrap}>
              <LinearGradient
                colors={colors.gradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.avatarRing, isShop && styles.avatarRingStore]}
              >
                <View style={[styles.avatarInner, isShop && styles.avatarInnerStore]}>
                  {avatarSrc ? (
                    <Image source={{ uri: avatarSrc }} style={styles.avatarImage} />
                  ) : (
                    <Icon name={isShop ? 'storefront' : 'person'} size={34} color={colors.textMuted} />
                  )}
                </View>
              </LinearGradient>
              <View style={styles.cameraBadge}>
                <Icon name={avatarSrc ? 'pencil' : 'camera'} size={13} color={colors.onGradient} />
              </View>
            </Pressable>
            <View style={styles.previewCopy}>
              <Text style={styles.previewEyebrow}>
                {isShop ? t('profileSetup.storePreview') : t('profileSetup.howOthersSee')}
              </Text>
              <Text style={[styles.previewName, !previewName && styles.previewPlaceholder]} numberOfLines={1}>
                {previewName || (isShop ? t('profileSetup.yourStoreName') : t('profileSetup.yourName'))}
              </Text>
              <View style={styles.previewMeta}>
                <Icon
                  name={isShop && shopCategory ? 'pricetag-outline' : 'location-outline'}
                  size={12}
                  color={colors.textMuted}
                />
                <Text style={styles.previewMetaText} numberOfLines={1}>
                  {isShop && shopCategory
                    ? `${shopCategory}${location ? ` · ${location}` : ''}`
                    : location || t('profileSetup.addLocation')}
                </Text>
              </View>
              <View style={styles.previewPills}>
                <View style={[styles.pill, { backgroundColor: `${colors.success}1F` }]}>
                  <Icon name="shield-checkmark" size={10} color={colors.success} />
                  <Text style={[styles.pillText, { color: colors.success }]}>{t('profileSetup.phoneVerified')}</Text>
                </View>
                <View style={[styles.pill, { backgroundColor: `${colors.primary}1A` }]}>
                  <Icon name={isShop ? 'storefront' : 'person'} size={10} color={colors.icon} />
                  <Text style={[styles.pillText, { color: colors.primary }]}>{isShop ? t('profileSetup.types.shop.title') : t('profileSetup.types.individual.title')}</Text>
                </View>
              </View>
            </View>
          </View>
          <View style={styles.photoActions}>
            <Pressable style={styles.photoBtn} onPress={() => pickImage('library')}>
              <Icon name="images-outline" size={16} color={colors.icon} />
              <Text style={styles.photoBtnText}>{avatarSrc ? t('profileSetup.change') : isShop ? t('profileSetup.uploadLogo') : t('profileSetup.uploadPhoto')}</Text>
            </Pressable>
            <Pressable style={styles.photoBtn} onPress={() => pickImage('camera')}>
              <Icon name="camera-outline" size={16} color={colors.icon} />
              <Text style={styles.photoBtnText}>{t('profileSetup.camera')}</Text>
            </Pressable>
            {avatarSrc ? (
              <Pressable style={[styles.photoBtn, styles.photoBtnIconOnly]} onPress={() => setAvatarUri('')} hitSlop={4}>
                <Icon name="trash-outline" size={16} color={colors.danger} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <EditSection
          icon="person-circle-outline"
          title={t('profileSetup.personalDetails')}
          subtitle={isShop ? t('profileSetup.ownerSub') : t('profileSetup.personalSub')}
        >
          <EditField
            label={isShop ? t('profileSetup.ownerName') : t('profileSetup.fullName')}
            icon="person-outline"
            value={name}
            onChangeText={setName}
            placeholder={t('profileSetup.namePlaceholder')}
            autoCapitalize="words"
            maxLength={60}
            error={nameError}
            right={name.trim().length > 1 ? <Icon name="checkmark-circle" size={18} color={colors.success} /> : null}
          />
          {accountEmail || user?.phone ? (
            <EditField
              label={accountEmail ? t('profileSetup.email') : t('profileSetup.phone')}
              icon={accountEmail ? 'mail-outline' : 'call-outline'}
              value={accountEmail || user.phone}
              editable={false}
              hint={accountEmail ? t('profileSetup.emailHint') : t('profileSetup.phoneHint')}
              right={
                <View style={styles.verifiedTag}>
                  <Icon name="shield-checkmark" size={11} color={colors.success} />
                  <Text style={styles.verifiedTagText}>{t('profileSetup.verified')}</Text>
                </View>
              }
            />
          ) : null}
          <EditField
            label={t('profileSetup.location')}
            icon="location-outline"
            value={location}
            onChangeText={(text) => {
              setLocation(text);
              setCoordinates(null);
            }}
            placeholder={t('profileSetup.locationPlaceholder')}
            autoCapitalize="words"
            error={locationError}
            hint={coordinates ? t('profileSetup.gpsHint') : t('profileSetup.detectHint')}
            right={
              <Pressable onPress={() => getCurrentLocation()} style={styles.gpsBtn} disabled={locationLoading}>
                {locationLoading ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Icon name={coordinates ? 'locate' : 'navigate'} size={13} color={colors.icon} />
                )}
                <Text style={styles.gpsBtnText}>{coordinates ? t('profileSetup.gps') : t('profileSetup.detect')}</Text>
              </Pressable>
            }
          />
        </EditSection>

        {isShop ? (
          <EditSection
            icon="storefront-outline"
            title={t('profileSetup.storeDetails')}
            subtitle={t('profileSetup.storeDetailsSub')}
          >
            <EditField
              label={t('profileSetup.storeName')}
              icon="storefront-outline"
              value={shopName}
              onChangeText={setShopName}
              placeholder={t('profileSetup.storeNamePlaceholder')}
              autoCapitalize="words"
              maxLength={60}
              error={shopNameError}
            />

            <View>
              <View style={styles.labelRow}>
                <Text style={styles.label}>{t('profileSetup.whatSell')}</Text>
                {categoryError ? <Text style={styles.labelError}>{t('profileSetup.pickCategory')}</Text> : null}
              </View>
              <View style={styles.catGrid}>
                {shopCategories.map((cat) => {
                  const active = shopCategory === cat.label;
                  const tint = cat.tint || colors.primary;
                  return (
                    <Pressable
                      key={cat.label}
                      onPress={() => setShopCategory(cat.label)}
                      style={[
                        styles.catChip,
                        active && { borderColor: tint, backgroundColor: `${tint}1A` },
                        categoryError && { borderColor: colors.danger },
                      ]}
                    >
                      <View style={[styles.catIcon, { backgroundColor: active ? tint : `${tint}1F` }]}>
                        <Icon
                          name={active ? 'checkmark' : cat.icon || 'pricetag-outline'}
                          size={13}
                          color={active ? '#fff' : tint}
                        />
                      </View>
                      <Text style={[styles.catText, active && { color: tint }]}>{cat.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <EditField
              label={t('profileSetup.storeAddress')}
              icon="map-outline"
              value={shopAddress}
              onChangeText={setShopAddress}
              placeholder={location ? t('profileSetup.streetIn', { location }) : t('profileSetup.streetCity')}
              hint={t('profileSetup.storeAddressHint')}
            />

            {!user?.phone ? (
              <EditField
                label={t('profileSetup.storePhone')}
                icon="call-outline"
                value={phone}
                onChangeText={(value) => setPhone(value.replace(/[^\d+]/g, '').slice(0, 14))}
                placeholder="98XXXXXXXX"
                keyboardType="phone-pad"
                hint={t('profileSetup.storePhoneHint')}
              />
            ) : null}

            <View>
              <EditField
                label={t('profileSetup.openingHours')}
                icon="time-outline"
                value={openingHours}
                onChangeText={setOpeningHours}
                placeholder="9:00 AM - 8:00 PM"
              />
              <View style={styles.presetRow}>
                {HOUR_PRESETS.map((preset) => {
                  const active = openingHours === preset;
                  return (
                    <Pressable
                      key={preset}
                      onPress={() => setOpeningHours(preset)}
                      style={[styles.preset, active && styles.presetActive]}
                    >
                      <Text style={[styles.presetText, active && styles.presetTextActive]}>{preset === 'Open 24 hours' ? t('profileSetup.open24') : preset}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.taxHead}>
              <Icon name="ribbon-outline" size={18} color={colors.warning} />
              <View style={styles.previewCopy}>
                <Text style={styles.taxTitle}>{t('profileSetup.taxTitle')}</Text>
                <Text style={styles.taxHint}>{t('profileSetup.taxHint')}</Text>
              </View>
            </View>
            <FieldRow>
              <EditField
                label={t('profileSetup.pan')}
                icon="card-outline"
                value={panNumber}
                onChangeText={setPanNumber}
                placeholder="123456789"
                keyboardType="number-pad"
                autoCapitalize="characters"
              />
              <EditField
                label={t('profileSetup.vat')}
                icon="receipt-outline"
                value={vatNumber}
                onChangeText={setVatNumber}
                placeholder={t('profileSetup.optional')}
                autoCapitalize="characters"
              />
            </FieldRow>
          </EditSection>
        ) : null}

        <View style={styles.noteCard}>
          <Icon name="information-circle" size={20} color={colors.info} />
          <Text style={styles.noteText}>
            {isShop ? t('profileSetup.editLaterShop') : t('profileSetup.editLater')}
          </Text>
        </View>

        <View style={styles.submitWrap}>
          <GradientButton
            title={loading ? t('profileSetup.settingUp') : isShop ? t('profileSetup.createStore') : t('profileSetup.complete')}
            icon={loading ? undefined : 'arrow-forward'}
            disabled={loading}
            onPress={completeProfile}
          />
          <Text style={styles.submitHint}>
            {doneCount === steps.length
              ? t('profileSetup.allSet')
              : `${t('profileSetup.stepsLeft', { count: steps.length - doneCount })}${avatarUri ? '' : ` · ${t('profileSetup.photoOptional')}`}`}
          </Text>
        </View>
      </FormScroll>

      <AlertModal
        visible={!!alertConfig}
        onClose={() => setAlertConfig(null)}
        {...(alertConfig || {})}
      />
    </View>
  );
}
