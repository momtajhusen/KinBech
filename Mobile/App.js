import './src/i18n';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import DeveloperOptionsScreen, { useDeveloperOptionsBlocked } from './src/screens/DeveloperOptionsScreen';
import { ImageCropSheetHost } from './src/components/ImageCropSheet';
import { ListingCameraHost } from './src/components/ListingCamera';
import { LoginPromptHost } from './src/components/LoginPrompt';
import FirstLaunchLanguageModal from './src/components/FirstLaunchLanguageModal';
import ReferralLinkHost from './src/components/ReferralLinkHost';
import OfflineBanner from './src/components/OfflineBanner';
import { PhotoSourceSheetHost } from './src/components/PhotoSourceSheet';
import { AuthProvider } from './src/context/AuthContext';
import { LanguageProvider } from './src/context/LanguageContext';
import { WishlistProvider } from './src/context/WishlistContext';
import { ThemeProvider } from './src/theme';
import { getAuthToken, getWorkingApiBaseUrl } from './src/services/api';
import { reportMobileError } from './src/utils/errorReporting';
import { queueAlertOpen } from './src/services/pushAlerts';
import {
  getFCMToken,
  getInitialNotification,
  setupFCMListeners,
  syncDeviceToken,
} from './src/services/notifications';
 
function getErrorUtils() {
  try {
    // RN exposes ErrorUtils on global in release; named import can be undefined.
    // eslint-disable-next-line no-undef
    return global.ErrorUtils || null;
  } catch {
    return null;
  }
}

function GlobalErrorBridge({ children }) {
  useEffect(() => {
    const ErrorUtils = getErrorUtils();
    if (!ErrorUtils?.getGlobalHandler || !ErrorUtils?.setGlobalHandler) {
      return undefined;
    }
    const previous = ErrorUtils.getGlobalHandler();
    ErrorUtils.setGlobalHandler((error, isFatal) => {
      reportMobileError(
        {
          message: error?.message || 'Unhandled JS exception',
          stack: error?.stack || '',
          name: error?.name || 'Error',
          severity: isFatal ? 'fatal' : 'error',
          extra: { isFatal: Boolean(isFatal) },
        },
        { baseUrl: getWorkingApiBaseUrl(), token: getAuthToken() }
      ).catch(() => {});
      if (typeof previous === 'function') previous(error, isFatal);
    });
    return undefined;
  }, []);

  return children;
}

export default function App() {
  const [devOptionsOn, recheckDevOptions] = useDeveloperOptionsBlocked();

  useEffect(() => {
    // Setup FCM
    const setupFCM = async () => {
      // Check if app was opened from notification
      const initialNotification = await getInitialNotification();
      if (initialNotification) queueAlertOpen(initialNotification.data);

      await getFCMToken();
      syncDeviceToken().catch(() => {});

      // Setup notification listeners
      const cleanup = setupFCMListeners((remoteMessage) => queueAlertOpen(remoteMessage?.data));

      return cleanup;
    };

    let cleanup;
    setupFCM()
      .then((result) => {
        cleanup = result;
      })
      .catch((error) => {
        console.warn('Push notifications were not started:', error?.message || error);
      });

    return () => {
      if (cleanup) cleanup();
    };
  }, []);

  if (devOptionsOn) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <DeveloperOptionsScreen onRecheck={recheckDevOptions} />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <LanguageProvider>
              <WishlistProvider>
                <GlobalErrorBridge>
                  <AppNavigator />
                  <PhotoSourceSheetHost />
                  <ListingCameraHost />
                  <ImageCropSheetHost />
                  <LoginPromptHost />
                  <FirstLaunchLanguageModal />
                  <ReferralLinkHost />
                  <OfflineBanner />
                </GlobalErrorBridge>
              </WishlistProvider>
            </LanguageProvider>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
