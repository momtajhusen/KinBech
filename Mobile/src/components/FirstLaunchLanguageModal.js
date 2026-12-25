import { LinearGradient } from 'expo-linear-gradient';
import { Modal, Pressable, Text, View } from 'react-native';
import Icon from './Icon';
import { useLanguage } from '../context/LanguageContext';
import { useTheme, useThemedStyles } from '../theme';

const DEFAULT_SELECTED = 'en';

const OPTIONS = [
  { key: 'en', title: 'English', flag: '🇬🇧' },
  { key: 'ne', title: 'नेपाली (Nepali)', flag: '🇳🇵' },
  { key: 'hi', title: 'हिंदी (Hindi)', flag: '🇮🇳' },
];

const createStyles = (colors) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  header: {
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 20,
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.white,
    textAlign: 'center',
  },
  list: {
    padding: 16,
    gap: 10,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 14,
  },
  optionRowSelected: {
    borderColor: colors.gradientStart,
    backgroundColor: colors.iconBackground,
  },
  optionRowPressed: {
    opacity: 0.85,
  },
  flagCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flag: {
    fontSize: 19,
  },
  optionTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: colors.gradientStart,
  },
  radioInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.gradientStart,
  },
});

export default function FirstLaunchLanguageModal() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { needsLanguageSelection, setLanguage } = useLanguage();

  if (!needsLanguageSelection) return null;

  return (
    <Modal
      visible={needsLanguageSelection}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <LinearGradient
            colors={[colors.gradientStart, colors.gradientEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.header}
          >
            <View style={styles.iconBadge}>
              <Icon name="language-outline" size={26} color={colors.white} />
            </View>
            <Text style={styles.title}>Language / भाषा / भाषा</Text>
          </LinearGradient>

          <View style={styles.list}>
            {OPTIONS.map((opt) => {
              const isSelected = opt.key === DEFAULT_SELECTED;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setLanguage(opt.key)}
                  style={({ pressed }) => [
                    styles.optionRow,
                    isSelected && styles.optionRowSelected,
                    pressed && styles.optionRowPressed,
                  ]}
                >
                  <View style={styles.flagCircle}>
                    <Text style={styles.flag}>{opt.flag}</Text>
                  </View>
                  <Text style={styles.optionTitle}>{opt.title}</Text>
                  <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
                    {isSelected ? <View style={styles.radioInner} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}
