import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';
import { useTheme, useThemedStyles } from '../theme';
import { getPlacesNow, loadPlaces, searchPlaces } from '../services/places';
import { formatDistanceKm } from '../utils/locations';

/**
 * Manual area choice for Home. `onUseLocation` resolves to null on success or an error key
 * ('denied' | 'off' | 'unavailable'); the sheet then stays open so the user can pick by hand.
 */
export default function AreaPickerSheet({ visible, current, coords, reason, onPick, onUseLocation, onClose }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [places, setPlaces] = useState(getPlacesNow);
  const [query, setQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState(null);

  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    setQuery('');
    setGpsError(reason || null);
    loadPlaces()
      .then((list) => alive && setPlaces(list))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [visible, reason]);

  const results = useMemo(() => searchPlaces(places, query, coords).slice(0, 60), [places, query, coords]);

  const locateMe = async () => {
    setLocating(true);
    setGpsError(null);
    const error = await onUseLocation().catch(() => 'unavailable');
    setLocating(false);
    if (error) setGpsError(error);
  };

  const renderPlace = ({ item }) => {
    const selected = current && item.name === current;
    const distance = formatDistanceKm(item.distanceKm);
    return (
      <Pressable style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => onPick(item)}>
        <Icon name={item.kind === 'area' ? 'navigate-outline' : 'business-outline'} size={16} color={colors.icon} />
        <View style={styles.rowText}>
          <Text style={[styles.rowName, selected && styles.rowNameSelected]} numberOfLines={1}>{item.name}</Text>
          {distance ? <Text style={styles.rowMeta}>{distance}</Text> : null}
        </View>
        {selected ? <Icon name="checkmark-circle" size={18} color={colors.primary} /> : null}
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>{t('areaPicker.title')}</Text>
            <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={12}>
              <Icon name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
          <Text style={styles.subtitle}>{t('areaPicker.subtitle')}</Text>

          <Pressable
            style={({ pressed }) => [styles.gpsBtn, pressed && styles.pressed]}
            onPress={locateMe}
            disabled={locating}
          >
            {locating ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Icon name="locate" size={18} color={colors.primary} />
            )}
            <Text style={styles.gpsText}>{locating ? t('areaPicker.locating') : t('areaPicker.useLocation')}</Text>
          </Pressable>

          {gpsError ? (
            <View style={styles.errorBox}>
              <Icon name="alert-circle-outline" size={16} color={colors.warning || '#D97706'} />
              <Text style={styles.errorText}>{t(`areaPicker.error.${gpsError}`, { defaultValue: t('areaPicker.error.unavailable') })}</Text>
            </View>
          ) : null}

          <View style={styles.searchBox}>
            <Icon name="search" size={16} color={colors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder={t('areaPicker.searchPlaceholder')}
              placeholderTextColor={colors.textSecondary}
              autoCorrect={false}
              returnKeyType="search"
            />
          </View>

          <FlatList
            data={results}
            keyExtractor={(item) => `${item.kind}:${item.name}`}
            renderItem={renderPlace}
            keyboardShouldPersistTaps="handled"
            style={styles.list}
            ListEmptyComponent={<Text style={styles.empty}>{t('areaPicker.noMatch')}</Text>}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(colors) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(2, 6, 23, 0.6)',
    },
    sheet: {
      maxHeight: '82%',
      backgroundColor: colors.surface,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 16,
      paddingTop: 8,
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: 10,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    title: {
      fontSize: 18,
      fontWeight: '900',
      color: colors.text,
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
    },
    subtitle: {
      marginTop: 2,
      marginBottom: 12,
      fontSize: 12.5,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    gpsBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      height: 46,
      paddingHorizontal: 14,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: `${colors.primary}55`,
      backgroundColor: `${colors.primary}12`,
    },
    gpsText: {
      fontSize: 14.5,
      fontWeight: '800',
      color: colors.primary,
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      marginTop: 10,
      padding: 10,
      borderRadius: 12,
      backgroundColor: '#F59E0B1A',
    },
    errorText: {
      flex: 1,
      fontSize: 12.5,
      lineHeight: 17,
      fontWeight: '600',
      color: colors.text,
    },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 12,
      paddingHorizontal: 12,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchInput: {
      flex: 1,
      fontSize: 14.5,
      color: colors.text,
      paddingVertical: 0,
    },
    list: {
      marginTop: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 4,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    rowText: {
      flex: 1,
      minWidth: 0,
    },
    rowName: {
      fontSize: 14.5,
      fontWeight: '700',
      color: colors.text,
    },
    rowNameSelected: {
      color: colors.primary,
    },
    rowMeta: {
      marginTop: 1,
      fontSize: 11.5,
      color: colors.textSecondary,
    },
    empty: {
      paddingVertical: 24,
      textAlign: 'center',
      fontSize: 13,
      color: colors.textSecondary,
    },
    pressed: {
      opacity: 0.7,
    },
  });
}
