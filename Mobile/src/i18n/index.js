import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import en from './locales/en.json';
import ne from './locales/ne.json';
import hi from './locales/hi.json';
import discoveryEn from './locales/discovery/en.json';
import discoveryNe from './locales/discovery/ne.json';
import discoveryHi from './locales/discovery/hi.json';
import sellingEn from './locales/selling/en.json';
import sellingNe from './locales/selling/ne.json';
import sellingHi from './locales/selling/hi.json';
import chatEn from './locales/chat/en.json';
import chatNe from './locales/chat/ne.json';
import chatHi from './locales/chat/hi.json';
import accountEn from './locales/account/en.json';
import accountNe from './locales/account/ne.json';
import accountHi from './locales/account/hi.json';
import shopEn from './locales/shop/en.json';
import shopNe from './locales/shop/ne.json';
import shopHi from './locales/shop/hi.json';
import moneyEn from './locales/money/en.json';
import moneyNe from './locales/money/ne.json';
import moneyHi from './locales/money/hi.json';
import admin1En from './locales/admin1/en.json';
import admin1Ne from './locales/admin1/ne.json';
import admin1Hi from './locales/admin1/hi.json';
import admin2En from './locales/admin2/en.json';
import admin2Ne from './locales/admin2/ne.json';
import admin2Hi from './locales/admin2/hi.json';
import agentEn from './locales/agent/en.json';
import agentNe from './locales/agent/ne.json';
import agentHi from './locales/agent/hi.json';

/**
 * All locales ship inside the bundle, so switching never waits on the network.
 * Core strings live in locales/<lng>.json; each feature area has locales/<area>/<lng>.json.
 * To translate a screen: add keys to the area's en.json (source of truth), add the same keys
 * to ne.json and hi.json, then render with `const { t } = useTranslation()` → `t('screen.key')`.
 * Outside components use `i18n.t()` at call time. Missing ne/hi keys fall back to English.
 */

function mergeDeep(target, source) {
  Object.keys(source || {}).forEach((key) => {
    const value = source[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      target[key] = mergeDeep(
        target[key] && typeof target[key] === 'object' ? target[key] : {},
        value
      );
    } else {
      target[key] = value;
    }
  });
  return target;
}

const bundle = (...parts) => parts.reduce((all, part) => mergeDeep(all, part), {});

/** `name` is what the server stores in user.preferences.language (the daily digest checks 'Nepali'). */
export const LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
];

export const DEFAULT_LANGUAGE = 'en';
const STORAGE_KEY = 'kinbech_language';

export function isSupportedLanguage(code) {
  return LANGUAGES.some((lang) => lang.code === code);
}

export function languageCodeFromName(name) {
  const value = String(name || '').trim().toLowerCase();
  const match = LANGUAGES.find(
    (lang) => lang.code === value || lang.name.toLowerCase() === value
  );
  return match ? match.code : null;
}

export function languageNameFromCode(code) {
  return LANGUAGES.find((lang) => lang.code === code)?.name || 'English';
}

export function nativeLanguageName(code) {
  return LANGUAGES.find((lang) => lang.code === code)?.nativeName || 'English';
}

const DATE_LOCALES = { en: 'en-GB', ne: 'ne-NP', hi: 'hi-IN' };

/** Locale for dates and times in the app language (Nepali gets Devanagari month names and digits). */
export function dateLocale(language = i18n.language) {
  return DATE_LOCALES[String(language || DEFAULT_LANGUAGE).slice(0, 2)] || DATE_LOCALES[DEFAULT_LANGUAGE];
}

function deviceLanguage() {
  try {
    const locales = getLocales();
    const match = locales.map((locale) => locale.languageCode).find(isSupportedLanguage);
    return match || DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

i18n.use(initReactI18next).init({
  resources: {
    en: {
      translation: bundle(en, discoveryEn, sellingEn, chatEn, accountEn, shopEn, moneyEn, admin1En, admin2En, agentEn),
    },
    ne: {
      translation: bundle(ne, discoveryNe, sellingNe, chatNe, accountNe, shopNe, moneyNe, admin1Ne, admin2Ne, agentNe),
    },
    hi: {
      translation: bundle(hi, discoveryHi, sellingHi, chatHi, accountHi, shopHi, moneyHi, admin1Hi, admin2Hi, agentHi),
    },
  },
  lng: deviceLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: LANGUAGES.map((lang) => lang.code),
  initAsync: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
  returnNull: false,
});

/** The language the user picked on this phone, or null if they never picked one. */
export async function readSavedLanguage() {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    return isSupportedLanguage(saved) ? saved : null;
  } catch {
    return null;
  }
}

export async function saveLanguage(code) {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, code);
  } catch {
    // The switch already happened in memory; persisting is best effort.
  }
}

// Background notification and call handlers run without LanguageProvider, so apply the saved choice here too.
readSavedLanguage().then((code) => {
  if (code && code !== i18n.language) i18n.changeLanguage(code);
});

export default i18n;
