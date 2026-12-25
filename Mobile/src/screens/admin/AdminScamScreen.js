import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from '../../components/Icon';
import {
  AdminActions,
  AdminCard,
  AdminChips,
  AdminHeader,
  AdminList,
  AdminSearch,
  MetaChip,
  MetaRow,
  StatusPill,
  showAdminError,
  useAdminList,
  useDebouncedValue,
  usePrompt,
} from '../../components/admin/AdminKit';
import { Pulse } from '../../components/Motion';
import { api } from '../../services/api';
import { useAdminStyles as useThemedStyles, useAdminTheme as useTheme } from '../../components/admin/adminTheme';
import { formatDateTime, formatNpr, timeAgo, titleCase } from '../../utils/admin';

const FILTERS = [
  { value: 'open', labelKey: 'adminScam.filters.open', icon: 'warning' },
  { value: 'actioned', labelKey: 'adminScam.filters.actioned', icon: 'checkmark-circle' },
  { value: 'dismissed', labelKey: 'adminScam.filters.dismissed', icon: 'close-circle' },
  { value: 'all', labelKey: 'adminScam.filters.all', icon: 'apps' },
];

export default function AdminScamScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [status, setStatus] = useState('open');
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 350);
  const [prompt, ask] = usePrompt();

  const load = useCallback(async (page) => {
    const { data, error } = await api.adminScamFlags({ status, q, days: 30, page, limit: 20 });
    if (error) return { error };
    return {
      items: data?.flags || [],
      total: data?.total,
      totalPages: data?.totalPages,
      extra: data?.summary || null,
    };
  }, [status, q]);

  const list = useAdminList(load, `${status}|${q}`);
  const summary = list.extra || {};

  const act = async (flag, action) => {
    const copyKey = `adminScam.actionCopy.${action}`;
    const answer = await ask({
      title: t(`${copyKey}.title`),
      message: t('adminScam.actMessage', { name: flag.sender?.name || t('adminScam.thisSender') }),
      placeholder: t(`${copyKey}.placeholder`),
      required: true,
      destructive: action !== 'warn',
      confirmText: t(`${copyKey}.confirm`),
      maxLength: 300,
      ...(action === 'restrict_chat'
        ? { choices: [1, 3, 7, 30].map((d) => ({ value: d, label: t('adminCommon.days', { count: d }) })), choiceInitial: 3 }
        : {}),
    });
    if (answer === null) return;
    const reason = typeof answer === 'string' ? answer : answer.text;
    const { error } = await api.adminActOnScamFlag(flag.id, {
      action,
      reason,
      ...(action === 'restrict_chat' ? { days: answer.choice } : {}),
    });
    if (error) {
      showAdminError(error);
      return;
    }
    list.reload('refresh');
  };

  const review = async (flag, next) => {
    const { error } = await api.adminReviewScamFlag(flag.id, { status: next });
    if (error) {
      showAdminError(error);
      return;
    }
    if (status === 'all') list.patchItem(flag.id, { review: { ...flag.review, status: next } });
    else list.removeItem(flag.id);
  };

  const renderItem = ({ item }) => {
    const reviewed = item.review?.status;
    const sender = item.sender || {};
    return (
      <AdminCard>
        <View style={styles.head}>
          <Pulse active={!reviewed} to={1.12} style={styles.icon}>
            <Icon name="warning" size={16} color={colors.error} />
          </Pulse>
          <View style={styles.flex1}>
            <Text
              style={styles.sender}
              numberOfLines={1}
              onPress={sender.id ? () => navigation.navigate('AdminUserDetail', { userId: sender.id, name: sender.name }) : undefined}
            >
              {sender.name || t('adminCommon.unknown')} <Text style={styles.arrow}>→ {item.recipient?.name || t('adminScam.someone')}</Text>
            </Text>
            <View style={styles.timeRow}>
              <Icon name="time-outline" size={11} color={colors.textMuted} />
              <Text style={styles.time}>{timeAgo(item.createdAt)}</Text>
            </View>
          </View>
          <StatusPill status={reviewed === 'actioned' ? 'resolved' : reviewed === 'dismissed' ? 'dismissed' : 'pending'} label={reviewed ? t(`adminScam.reviewStatus.${reviewed}`, { defaultValue: titleCase(reviewed) }) : t('adminCommon.open')} />
        </View>

        <View style={styles.bubble}>
          <Icon name="chatbubble-ellipses-outline" size={13} color={colors.textMuted} />
          <Text style={styles.message} selectable>{item.text || t('adminScam.noText')}</Text>
        </View>

        {item.matches?.length ? (
          <MetaRow>
            {item.matches.slice(0, 5).map((m) => (
              <MetaChip
                key={m.category}
                icon="alert-circle"
                tone="error"
                label={`${t(`adminScam.category.${m.category}`, { defaultValue: titleCase(m.category) })}${m.phrases?.length ? `: ${m.phrases.slice(0, 3).join(', ')}` : ''}`}
              />
            ))}
          </MetaRow>
        ) : null}

        <MetaRow>
          {item.listing ? <MetaChip icon="pricetag" label={`${item.listing.title} · ${formatNpr(item.listing.price)}`} /> : null}
          {sender.strikes ? <MetaChip icon="warning" tone="warning" label={t('adminCommon.strikeCount', { count: sender.strikes })} /> : null}
          {sender.chatRestricted ? <MetaChip icon="lock-closed" tone="error" label={t('adminCommon.chatRestricted')} /> : null}
          <MetaChip icon="calendar" label={formatDateTime(item.createdAt)} />
        </MetaRow>
        {item.review?.note ? (
          <Text style={styles.note}>
            {t('adminCommon.note', { note: item.review.note })}{item.review.by ? ` (${item.review.by})` : ''}
          </Text>
        ) : null}

        <AdminActions
          actions={
            reviewed
              ? [{ label: t('adminCommon.reopen'), icon: 'refresh', tone: 'warning', onPress: () => review(item, '') }]
              : [
                  { label: t('adminScam.warn'), icon: 'notifications', tone: 'warning', solid: true, onPress: () => act(item, 'warn') },
                  { label: t('adminScam.restrict'), icon: 'chatbubbles', tone: 'error', onPress: () => act(item, 'restrict_chat') },
                  { label: t('adminScam.strike'), icon: 'ban', tone: 'error', onPress: () => act(item, 'strike') },
                  { label: t('adminScam.falseAlarm'), icon: 'checkmark', tone: 'muted', onPress: () => review(item, 'dismissed') },
                ]
          }
        />
      </AdminCard>
    );
  };

  return (
    <View style={styles.container}>
      <AdminList
        list={list}
        renderItem={renderItem}
        emptyIcon="shield-checkmark"
        emptyTitle={status === 'open' ? t('adminScam.emptyOpen') : t('adminScam.emptyOther')}
        emptyBody={t('adminScam.emptyBody')}
        header={
          <>
            <AdminHeader
              icon="warning"
              title={t('adminScam.title')}
              subtitle={t('adminScam.subtitle', { open: summary.open ?? 0, last24h: summary.last24h ?? 0 })}
              onBack={() => navigation.goBack()}
            />
            <AdminSearch value={query} onChangeText={setQuery} placeholder={t('adminScam.search')} />
            <AdminChips options={FILTERS.map((f) => ({ ...f, label: t(f.labelKey) }))} value={status} onChange={setStatus} />
          </>
        }
      />
      {prompt}
    </View>
  );
}

const createStyles = (colors) => ({
  container: { flex: 1, backgroundColor: colors.background, experimental_backgroundImage: colors.canvas },
  flex1: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pastelRed, boxShadow: colors.clayTint },
  sender: { fontSize: 14, fontWeight: '800', color: colors.text },
  arrow: { fontWeight: '600', color: colors.textTertiary },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  time: { fontSize: 10.5, fontWeight: '700', color: colors.textMuted },
  bubble: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 9,
    padding: 10,
    borderRadius: 16,
    borderTopLeftRadius: 6,
    backgroundColor: colors.backgroundSecondary,
    boxShadow: colors.clayPressed,
  },
  message: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.text },
  note: { marginTop: 6, fontSize: 12, fontStyle: 'italic', color: colors.textTertiary },
});
