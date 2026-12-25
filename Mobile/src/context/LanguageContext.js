import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n, {
  languageCodeFromName,
  languageNameFromCode,
  readSavedLanguage,
  saveLanguage,
} from '../i18n';
import { api } from '../services/api';
import { useAuth } from './AuthContext';

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const { user, isLoggedIn, saveSession } = useAuth();
  const [language, setLanguageState] = useState(i18n.language);
  const [savedChoice, setSavedChoice] = useState(undefined);
  const syncing = useRef(null);

  useEffect(() => {
    const onChange = (code) => setLanguageState(code);
    i18n.on('languageChanged', onChange);
    return () => i18n.off('languageChanged', onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    readSavedLanguage().then((code) => {
      if (cancelled) return;
      if (code && code !== i18n.language) i18n.changeLanguage(code);
      setSavedChoice(code);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const pushToServer = useCallback(
    (code) => {
      const name = languageNameFromCode(code);
      if (syncing.current === name) return;
      syncing.current = name;
      api
        .updatePreferences({ language: name })
        .then(({ data }) => {
          if (data?.token && data?.user) return saveSession(data.token, data.user);
          return undefined;
        })
        .catch(() => {})
        .finally(() => {
          if (syncing.current === name) syncing.current = null;
        });
    },
    [saveSession]
  );

  // A choice made on this phone wins; otherwise adopt the account's saved language.
  const serverCode = languageCodeFromName(user?.preferences?.language);
  useEffect(() => {
    if (savedChoice === undefined || !isLoggedIn || !user) return;
    if (savedChoice) {
      if (serverCode !== savedChoice) pushToServer(savedChoice);
      return;
    }
    if (serverCode && serverCode !== i18n.language) {
      i18n.changeLanguage(serverCode);
      saveLanguage(serverCode);
      setSavedChoice(serverCode);
    }
  }, [savedChoice, isLoggedIn, user, serverCode, pushToServer]);

  const setLanguage = useCallback(
    (code) => {
      if (!code) return;
      if (code !== i18n.language) i18n.changeLanguage(code);
      setSavedChoice(code);
      saveLanguage(code);
      if (isLoggedIn) pushToServer(code);
    },
    [isLoggedIn, pushToServer]
  );

  const needsLanguageSelection = savedChoice === null;
  const value = useMemo(
    () => ({ language, setLanguage, needsLanguageSelection }),
    [language, setLanguage, needsLanguageSelection]
  );

  return (
    <I18nextProvider i18n={i18n}>
      <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
    </I18nextProvider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used inside LanguageProvider');
  }
  return context;
}
