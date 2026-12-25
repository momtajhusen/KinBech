import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import Icon from './Icon';
import i18n from '../i18n';
import { useTheme, useThemedStyles } from '../theme';

const DAYS_AHEAD = 14;
const SLOT_MINUTES = 30;
/** Earliest slot offered; the server accepts anything a couple of minutes out. */
const MIN_LEAD_MS = 15 * 60 * 1000;
const LOCALES = { en: 'en-GB', ne: 'ne-NP', hi: 'hi-IN' };

function locale() {
  return LOCALES[String(i18n.language || 'en').slice(0, 2)] || 'en-GB';
}

function startOfDay(date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

function sameDay(a, b) {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}

/** The first bookable slot: at least 15 minutes out, rounded up to the next half hour. */
export function defaultScheduleDate(now = new Date()) {
  const date = new Date(now.getTime() + MIN_LEAD_MS);
  const minutes = date.getMinutes();
  date.setMinutes(minutes === 0 ? 0 : minutes <= SLOT_MINUTES ? SLOT_MINUTES : 60, 0, 0);
  return date;
}

export function formatScheduleTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  const time = date.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}

export function isFutureSchedule(value, now = Date.now()) {
  return Boolean(value) && new Date(value).getTime() > now + 2 * 60 * 1000;
}

function slotsFor(day, now) {
  const slots = [];
  const start = startOfDay(day);
  for (let m = 0; m < 24 * 60; m += SLOT_MINUTES) {
    const slot = new Date(start.getTime() + m * 60 * 1000);
    if (slot.getTime() >= now.getTime() + MIN_LEAD_MS) slots.push(slot);
  }
  return slots;
}

/**
 * Optional "go live later" control for the post/edit forms.
 * `value` is a Date or null (null = publish immediately).
 */
export default function ScheduleListingPicker({ value, onChange, editing = false }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const enabled = Boolean(value);
  const now = new Date();

  const days = useMemo(() => {
    const today = startOfDay(new Date());
    return Array.from({ length: DAYS_AHEAD }, (_, i) => new Date(today.getTime() + i * 86400000))
      .filter((day) => slotsFor(day, new Date()).length);
  }, [enabled]);

  const selectedDay = value ? startOfDay(value) : null;
  const slots = selectedDay ? slotsFor(selectedDay, now) : [];

  const dayLabel = (day) => {
    if (sameDay(day, now)) return t('scheduleListing.today');
    if (sameDay(day, new Date(now.getTime() + 86400000))) return t('scheduleListing.tomorrow');
    return day.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  };

  const pickDay = (day) => {
    const daySlots = slotsFor(day, new Date());
    if (!daySlots.length) return;
    const keep = value
      ? daySlots.find((slot) => slot.getHours() === value.getHours() && slot.getMinutes() === value.getMinutes())
      : null;
    onChange(keep || daySlots[0]);
  };

  return (
    <View style={styles.box}>
      <View style={styles.headRow}>
        <Icon name="calendar-outline" size={18} color={colors.icon} />
        <View style={styles.headCopy}>
          <Text style={styles.title}>{t('scheduleListing.title')}</Text>
          <Text style={styles.hint}>
            {enabled
              ? t('scheduleListing.goesLive', { when: formatScheduleTime(value) })
              : editing
                ? t('scheduleListing.offEditHint')
                : t('scheduleListing.offHint')}
          </Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={(on) => onChange(on ? defaultScheduleDate() : null)}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.surface}
        />
      </View>

      {enabled ? (
        <>
          <Text style={styles.label}>{t('scheduleListing.day')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {days.map((day) => {
              const active = selectedDay && sameDay(day, selectedDay);
              return (
                <Pressable
                  key={day.getTime()}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => pickDay(day)}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{dayLabel(day)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={styles.label}>{t('scheduleListing.time')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {slots.map((slot) => {
              const active = value && slot.getTime() === value.getTime();
              return (
                <Pressable
                  key={slot.getTime()}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => onChange(slot)}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {slot.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      ) : null}
    </View>
  );
}

const createStyles = (colors) => ({
  box: {
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 8,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headCopy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
  hint: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  label: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
  },
  chips: {
    gap: 8,
    paddingRight: 4,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.text,
  },
  chipTextActive: {
    color: colors.onPrimary || '#FFFFFF',
  },
});
