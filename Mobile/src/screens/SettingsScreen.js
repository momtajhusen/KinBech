import { useState, useEffect } from 'react';
import Icon from '../components/Icon';
import { LinearGradient } from 'expo-linear-gradient';
import Constants from 'expo-constants';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../context/LanguageContext';
import { nativeLanguageName } from '../i18n';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import LogoutConfirmModal from '../components/LogoutConfirmModal';
import { AlertModal, showErrorAlert } from '../components/AlertModal';

const ACCOUNT_ROWS = [
  { key: 'editProfile', icon: 'person-outline', screen: ROUTES.EDIT_PROFILE },
  { key: 'privacy', icon: 'lock-open-outline', screen: ROUTES.PRIVACY },
  { key: 'addresses', icon: 'location-outline', screen: ROUTES.ADDRESSES },
  { key: 'paymentMethods', icon: 'card-outline', screen: ROUTES.PAYMENT_METHODS },
  { key: 'wallet', icon: 'wallet-outline', screen: ROUTES.WALLET },
  { key: 'plans', icon: 'rocket-outline', screen: ROUTES.SUBSCRIPTION },
  { key: 'planBills', icon: 'receipt-outline', screen: ROUTES.PAYMENT_HISTORY },
  { key: 'myListings', icon: 'list-outline', screen: ROUTES.MY_LISTINGS },
  { key: 'sellerPreference', icon: 'storefront-outline', screen: ROUTES.SELLER_TYPE_SELECTION, params: { fromSettings: true } },
  { key: 'inviteFriends', icon: 'gift-outline', screen: ROUTES.INVITE_FRIENDS },
  { key: 'businessVerification', icon: 'shield-checkmark-outline', screen: ROUTES.SHOP_VERIFICATION, shopOnly: true },
];

const SUPPORT_ROWS = [
  { key: 'helpCenter', icon: 'help-circle-outline', screen: ROUTES.HELP },
  { key: 'contactUs', icon: 'chatbubble-ellipses-outline', screen: ROUTES.CONTACT_US },
];

const LEGAL_ROWS = [
  { key: 'legalHub', icon: 'library-outline', screen: ROUTES.LEGAL_HUB },
  { key: 'privacyPolicy', icon: 'document-text-outline', screen: ROUTES.PRIVACY_POLICY },
  { key: 'terms', icon: 'shield-checkmark-outline', screen: ROUTES.TERMS },
  { key: 'permissions', icon: 'phone-portrait-outline', screen: ROUTES.LEGAL_DOCUMENT, params: { doc: 'permissions' } },
  { key: 'accountDeletion', icon: 'trash-outline', screen: ROUTES.LEGAL_DOCUMENT, params: { doc: 'accountDeletion' } },
];

const createStyles = (colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 20,
  },
  back: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.onGradient,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textMuted,
    marginBottom: 10,
    marginTop: 8,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 12,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  rowSubtitle: {
    marginTop: 2,
    fontSize: 12,
    color: colors.textMuted,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  valueText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  logoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 12,
  },
  logoutIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.dangerBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.danger,
  },
  versionText: {
    marginTop: 20,
    textAlign: 'center',
    fontSize: 13,
    color: colors.textMuted,
  },
});

function Row({ icon, label, subtitle, showBorder, right, onPress }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <Pressable style={[styles.row, showBorder && styles.rowBorder]} onPress={onPress}>
      <View style={styles.iconCircle}>
        <Icon name={icon} size={20} color={colors.icon} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowSubtitle}>{subtitle}</Text>
      </View>
      {right ?? <Icon name="chevron-forward" size={20} color={colors.icon} />}
    </Pressable>
  );
}

export default function SettingsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark, setTheme, THEME_OPTIONS } = useTheme();
  const { logout, user } = useAuth();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [notifications, setNotifications] = useState(true);
  const [dailyDigest, setDailyDigest] = useState(true);
  const [notifyPrefs, setNotifyPrefs] = useState({
    notifyMessages: true,
    notifyOffers: true,
    notifyPriceDrops: true,
    notifyListingStatus: true,
    notifyShopUpdates: true,
    notifyTips: true,
    lockScreenPreview: false,
  });
  const [currency, setCurrency] = useState('NPR (₨)');
  const [loading, setLoading] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const isShopAccount = user?.sellerTypePreference === 'shop';
  const accountRows = ACCOUNT_ROWS.filter((row) => !row.shopOnly || isShopAccount);

  const signOutHere = async () => {
    await logout();
    navigation.reset({ index: 0, routes: [{ name: ROUTES.MAIN_TABS }] });
  };

  const confirmLogoutAll = () => {
    setAlertConfig({
      type: 'warning',
      title: t('settings.logOutAllConfirmTitle'),
      message: t('settings.logOutAllConfirmBody'),
      primaryButton: {
        text: t('settings.logOutAllConfirmButton'),
        onPress: async () => {
          const { error } = await api.logoutAllDevices();
          if (error) {
            setAlertConfig(showErrorAlert({
              title: t('settings.logOutFailed'),
              message: error,
              onConfirm: () => setAlertConfig(null),
            }));
            return;
          }
          await signOutHere();
        },
      },
      secondaryButton: { text: t('settings.cancel'), onPress: () => setAlertConfig(null) },
    });
  };

  useEffect(() => {
    if (user?.preferences) {
      setNotifications(user.preferences.notifications ?? true);
      setDailyDigest(user.preferences.dailyDigest ?? true);
      setNotifyPrefs({
        notifyMessages: user.preferences.notifyMessages !== false,
        notifyOffers: user.preferences.notifyOffers !== false,
        notifyPriceDrops: user.preferences.notifyPriceDrops !== false,
        notifyListingStatus: user.preferences.notifyListingStatus !== false,
        notifyShopUpdates: user.preferences.notifyShopUpdates !== false,
        notifyTips: user.preferences.notifyTips !== false,
        lockScreenPreview: user.preferences.lockScreenPreview === true,
      });
      setCurrency(user.preferences.currency || 'NPR (₨)');
    }
  }, [user]);

  const updatePreferences = async (updates) => {
    setLoading(true);
    try {
      const { error } = await api.updatePreferences(updates);
      if (error) {
        console.error('Failed to update preferences:', error);
      }
    } catch (err) {
      console.error('Error updating preferences:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleNotificationChange = (value) => {
    setNotifications(value);
    updatePreferences({ notifications: value });
  };

  const handleDailyDigestChange = (value) => {
    setDailyDigest(value);
    updatePreferences({ dailyDigest: value });
  };

  const handleCurrencyChange = (newCurrency) => {
    setCurrency(newCurrency);
    updatePreferences({ currency: newCurrency });
  };

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient
        colors={colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.back}>
          <Icon name="chevron-back" size={26} color={colors.onGradient} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('settings.title')}</Text>
        <View style={styles.back} />
      </LinearGradient>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 56 }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.sectionTitle}>{t('settings.sectionAccount')}</Text>
        <View style={styles.card}>
          {accountRows.map((item, index) => (
            <Row
              key={item.key}
              icon={item.icon}
              label={t(`settings.rows.${item.key}.label`)}
              subtitle={t(`settings.rows.${item.key}.subtitle`)}
              showBorder={index < accountRows.length - 1}
              onPress={() => navigation.navigate(item.screen, item.params)}
            />
          ))}
        </View>

        <Text style={styles.sectionTitle}>{t('settings.sectionPreferences')}</Text>
        <View style={styles.card}>
          <Row
            icon="notifications-outline"
            label={t('settings.notifications')}
            subtitle={t('settings.notificationsSubtitle')}
            showBorder
            right={
              <Switch
                value={notifications}
                onValueChange={handleNotificationChange}
                disabled={loading}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
              />
            }
          />
          <Row
            icon="sunny-outline"
            label={t('settings.dailyUpdates')}
            subtitle={t('settings.dailyUpdatesSubtitle')}
            showBorder
            right={
              <Switch
                value={notifications && dailyDigest}
                onValueChange={handleDailyDigestChange}
                disabled={loading || !notifications}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
              />
            }
          />
          {[
            ['notifyMessages', 'settings.notifyMessages'],
            ['notifyOffers', 'settings.notifyOffers'],
            ['notifyPriceDrops', 'settings.notifyPriceDrops'],
            ['notifyListingStatus', 'settings.notifyListingStatus'],
            ['notifyShopUpdates', 'settings.notifyShopUpdates'],
            ['notifyTips', 'settings.notifyTips'],
            ['lockScreenPreview', 'settings.lockScreenPreview'],
          ].map(([key, label]) => (
            <Row
              key={key}
              icon="options-outline"
              label={t(label)}
              showBorder
              right={
                <Switch
                  value={Boolean(notifyPrefs[key])}
                  onValueChange={(value) => {
                    setNotifyPrefs((prev) => ({ ...prev, [key]: value }));
                    updatePreferences({ [key]: value });
                  }}
                  disabled={loading || !notifications}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.surface}
                />
              }
            />
          ))}
          <Row
            icon="globe-outline"
            label={t('settings.language')}
            subtitle={t('settings.languageSubtitle')}
            showBorder
            right={
              <View style={styles.valueRow}>
                <Text style={styles.valueText}>{nativeLanguageName(language)}</Text>
                <Icon name="chevron-forward" size={18} color={colors.icon} />
              </View>
            }
            onPress={() => navigation.navigate(ROUTES.LANGUAGE_SELECT)}
          />
          <Row
            icon="moon-outline"
            label={t('settings.darkMode')}
            subtitle={t('settings.darkModeSubtitle')}
            showBorder
            right={
              <Switch
                value={isDark}
                onValueChange={(value) => setTheme(value ? THEME_OPTIONS.DARK : THEME_OPTIONS.LIGHT)}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
              />
            }
          />
          <Row
            icon="cash-outline"
            label={t('settings.currency')}
            subtitle={t('settings.currencySubtitle')}
            right={
              <View style={styles.valueRow}>
                <Text style={styles.valueText}>{currency}</Text>
                <Icon name="chevron-forward" size={18} color={colors.icon} />
              </View>
            }
            onPress={() => navigation.navigate(ROUTES.CURRENCY_SELECT)}
          />
        </View>

        <Text style={styles.sectionTitle}>{t('settings.sectionSupport')}</Text>
        <View style={styles.card}>
          {(SUPPORT_ROWS || []).map((item, index) => (
            <Row
              key={item.key}
              icon={item.icon}
              label={t(`settings.rows.${item.key}.label`)}
              subtitle={t(`settings.rows.${item.key}.subtitle`)}
              showBorder={index < SUPPORT_ROWS.length - 1}
              onPress={() => navigation.navigate(item.screen, item.params)}
            />
          ))}
        </View>

        <Text style={styles.sectionTitle}>{t('settings.sectionLegal')}</Text>
        <View style={styles.card}>
          {(LEGAL_ROWS || []).map((item, index) => (
            <Row
              key={item.key}
              icon={item.icon}
              label={t(`settings.rows.${item.key}.label`)}
              subtitle={t(`settings.rows.${item.key}.subtitle`)}
              showBorder={index < LEGAL_ROWS.length - 1}
              onPress={() => navigation.navigate(item.screen, item.params)}
            />
          ))}
        </View>

        <Pressable
          style={styles.logoutCard}
          onPress={() => setShowLogoutModal(true)}
        >
          <View style={styles.logoutIconCircle}>
            <Icon name="log-out-outline" size={20} color={colors.danger} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.logoutLabel}>{t('settings.logOut')}</Text>
            <Text style={styles.rowSubtitle}>{t('settings.logOutSubtitle')}</Text>
          </View>
          <Icon name="chevron-forward" size={20} color={colors.danger} />
        </Pressable>

        <Pressable style={[styles.logoutCard, { marginTop: 10 }]} onPress={confirmLogoutAll}>
          <View style={styles.logoutIconCircle}>
            <Icon name="phone-portrait-outline" size={20} color={colors.danger} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.logoutLabel}>{t('settings.logOutAll')}</Text>
            <Text style={styles.rowSubtitle}>{t('settings.logOutAllSubtitle')}</Text>
          </View>
          <Icon name="chevron-forward" size={20} color={colors.danger} />
        </Pressable>

        {Constants.expoConfig?.version ? (
          <Text style={styles.versionText}>{t('settings.version', { version: Constants.expoConfig.version })}</Text>
        ) : null}
      </ScrollView>

      <LogoutConfirmModal
        visible={showLogoutModal}
        userName={user?.name}
        onCancel={() => setShowLogoutModal(false)}
        onConfirm={async () => {
          setShowLogoutModal(false);
          await signOutHere();
        }}
      />
      <AlertModal
        visible={!!alertConfig}
        onClose={() => setAlertConfig(null)}
        {...(alertConfig || {})}
      />
    </View>
  );
}
