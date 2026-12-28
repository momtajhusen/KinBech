import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Constants from 'expo-constants';
import Icon from './Icon';
import BrandLogo from './BrandLogo';
import { useTheme, useThemedStyles } from '../theme';
import { useAuth } from '../context/AuthContext';
import { normalizeReviewText, openPlayStoreReview, submitAppReview } from '../utils/playStoreReview';
import { REVIEW_LANGUAGES, REVIEW_SUGGESTIONS, copyReviewSuggestion } from '../content/reviewSuggestions';

function ReviewSheet({ visible, onClose }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [lang, setLang] = useState(() => (String(i18n.language || '').startsWith('ne') ? 'ne' : 'en'));
  const { user, isLoggedIn } = useAuth();
  const userId = isLoggedIn ? user?.id || user?._id : null;
  const [copied, setCopied] = useState('');
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const pendingOpen = useRef('');

  const copySuggestion = async (suggestion) => {
    setError('');
    setText(suggestion.text);
    try {
      await copyReviewSuggestion(suggestion);
      setCopied(suggestion.tone);
    } catch {
      setError(t('appAbout.copyFailed'));
    }
  };

  const openStore = async () => {
    if (busy.current) return;
    Keyboard.dismiss();
    const key = normalizeReviewText(text);
    if (!rating) {
      setError(t('appAbout.ratingRequired'));
      return;
    }
    if (!key) {
      setError(t('appAbout.textRequired'));
      return;
    }
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      if (pendingOpen.current !== key) {
        const result = await submitAppReview({ userId, text, rating });
        if (result === 'duplicate') {
          setError(t('appAbout.duplicate'));
          return;
        }
        if (result !== 'saved') {
          setError(t('appAbout.saveFailed'));
          return;
        }
        pendingOpen.current = key;
      }
      try {
        await copyReviewSuggestion({ text: text.trim() });
      } catch {
        // Play Store can still open without the clipboard.
      }
      const opened = await openPlayStoreReview();
      if (!opened) {
        setError(t('appAbout.openFailed'));
        return;
      }
      pendingOpen.current = '';
      onClose();
    } catch {
      setError(t('appAbout.saveFailed'));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('appAbout.close')} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
          <View style={styles.handle} />
          <View style={styles.sheetHead}>
            <View style={styles.flex1}>
              <Text style={styles.sheetTitle}>{t('appAbout.sheetTitle')}</Text>
              <Text style={styles.sheetHint}>{t('appAbout.sheetHint')}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn} accessibilityLabel={t('appAbout.close')}>
              <Icon name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.ratingBox}>
              <Text style={styles.fieldLabel}>{t('appAbout.rating')}</Text>
              <View style={styles.stars} accessibilityRole="radiogroup">
                {[1, 2, 3, 4, 5].map((value) => (
                  <Pressable
                    key={value}
                    onPress={() => {
                      setRating(value);
                      setError('');
                    }}
                    hitSlop={4}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: rating === value }}
                    accessibilityLabel={t('appAbout.starLabel', { stars: value })}
                  >
                    <Icon name={value <= rating ? 'star' : 'star-outline'} size={30} color={value <= rating ? colors.rating : colors.textTertiary} />
                  </Pressable>
                ))}
              </View>
              <TextInput
                value={text}
                onChangeText={(value) => {
                  setText(value);
                  setCopied('');
                  setError('');
                }}
                placeholder={t('appAbout.textPlaceholder')}
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={500}
                style={styles.input}
                accessibilityLabel={t('appAbout.textPlaceholder')}
              />
            </View>

            <View style={styles.langRow}>
              {REVIEW_LANGUAGES.map((item) => {
                const active = item.code === lang;
                return (
                  <Pressable
                    key={item.code}
                    onPress={() => {
                      setLang(item.code);
                      setCopied('');
                    }}
                    style={[styles.langChip, active && styles.langChipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.langText, active && styles.langTextActive]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {REVIEW_SUGGESTIONS[lang].map((item) => {
              const isCopied = copied === item.tone;
              return (
                <View key={item.tone} style={[styles.suggestion, isCopied && styles.suggestionCopied]}>
                  <View style={styles.flex1}>
                    <Text style={styles.tone}>{t(`appAbout.tones.${item.tone}`)}</Text>
                    <Text style={styles.suggestionText}>{item.text}</Text>
                    {isCopied ? <Text style={styles.copiedText}>{t('appAbout.copied')}</Text> : null}
                  </View>
                  <Pressable
                    onPress={() => copySuggestion(item)}
                    hitSlop={8}
                    style={({ pressed }) => [styles.copyBtn, isCopied && styles.copyBtnDone, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${t(isCopied ? 'appAbout.copiedLabel' : 'appAbout.copy')}: ${t(`appAbout.tones.${item.tone}`)}`}
                  >
                    <Icon name={isCopied ? 'checkmark' : 'copy-outline'} size={15} color={isCopied ? '#FFFFFF' : colors.primary} />
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable
            onPress={openStore}
            disabled={saving}
            style={({ pressed }) => [styles.storeBtn, (pressed || saving) && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ busy: saving }}
            accessibilityHint={t('appAbout.openStore')}
          >
            {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Icon name="star" size={16} color="#FFFFFF" />}
            <Text style={styles.storeBtnText}>{t('appAbout.review')}</Text>
            <Icon name="open-outline" size={14} color="#FFFFFF" />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function AppAboutSection({ tint, style }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [reviewOpen, setReviewOpen] = useState(false);
  const version = Constants.expoConfig?.version;

  return (
    <View style={style}>
      <View style={styles.sectionHead}>
        <View style={[styles.sectionBar, { backgroundColor: tint || colors.primary }]} />
        <Text style={styles.sectionHeadText}>{t('appAbout.title')}</Text>
      </View>
      <View style={styles.card}>
        <View style={styles.row}>
          <BrandLogo size={30} />
          <View style={styles.copy}>
            <Text style={styles.label}>KinBech</Text>
            <Text style={styles.hint} numberOfLines={1}>
              {version ? t('profile.footerVersion', { version }) : t('profile.footer')}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => setReviewOpen(true)}
          style={({ pressed }) => [styles.row, styles.rowBorder, pressed && styles.rowPressed]}
          accessibilityRole="button"
        >
          <View style={[styles.icon, { backgroundColor: colors.pastelOrange }]}>
            <Icon name="star" size={15} color={colors.rating} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.label}>{t('appAbout.review')}</Text>
            <Text style={styles.hint} numberOfLines={1}>{t('appAbout.reviewHint')}</Text>
          </View>
          <View style={styles.chevron}>
            <Icon name="chevron-forward" size={13} color={colors.textTertiary} />
          </View>
        </Pressable>
      </View>
      {reviewOpen ? <ReviewSheet visible onClose={() => setReviewOpen(false)} /> : null}
    </View>
  );
}

const createStyles = (colors) => ({
  flex1: { flex: 1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8, marginLeft: 2 },
  sectionBar: { width: 3, height: 13, borderRadius: 2 },
  sectionHeadText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  rowPressed: { backgroundColor: colors.iconBackground },
  icon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 1 },
  label: { fontSize: 13.5, fontWeight: '700', color: colors.text },
  hint: { fontSize: 11.5, color: colors.textMuted },
  chevron: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted || colors.iconBackground,
  },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay },
  sheet: {
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  sheetHint: { marginTop: 4, fontSize: 12.5, lineHeight: 18, color: colors.textMuted },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBackground,
  },
  ratingBox: { gap: 10 },
  fieldLabel: { fontSize: 13, fontWeight: '700', color: colors.text },
  stars: { flexDirection: 'row', gap: 10 },
  input: {
    minHeight: 64,
    maxHeight: 110,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    color: colors.text,
    fontSize: 13.5,
    lineHeight: 19,
    textAlignVertical: 'top',
  },
  langRow: { flexDirection: 'row', gap: 8, marginTop: 6, marginBottom: 4 },
  langChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  langChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  langText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  langTextActive: { color: '#FFFFFF' },
  list: { flexGrow: 0, flexShrink: 1, marginTop: 14 },
  listContent: { gap: 8 },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  suggestionCopied: { borderColor: colors.primary },
  tone: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', color: colors.primary },
  suggestionText: { marginTop: 4, fontSize: 13.5, lineHeight: 19, color: colors.text },
  copiedText: { marginTop: 6, fontSize: 11.5, fontWeight: '600', color: colors.primary },
  copyBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.pastelGreen || colors.iconBackground,
  },
  copyBtnDone: { backgroundColor: colors.primary },
  error: { marginTop: 10, fontSize: 12, fontWeight: '600', color: colors.danger },
  storeBtn: {
    marginTop: 12,
    minHeight: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
  },
  storeBtnText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  pressed: { opacity: 0.85 },
});
