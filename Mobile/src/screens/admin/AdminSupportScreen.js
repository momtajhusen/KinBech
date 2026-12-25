import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';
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
import { formatDateTime, timeAgo, waitingFor } from '../../utils/admin';

export default function AdminSupportScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [status, setStatus] = useState('open');
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 350);
  const [prompt, ask] = usePrompt();

  const load = useCallback(async (page) => {
    const { data, error } = await api.adminSupportTickets({ status, q, page });
    if (error) return { error };
    return {
      items: (data?.tickets || []).map((ticket) => ({ ...ticket, id: String(ticket.id || ticket._id) })),
      total: data?.total,
      totalPages: data?.totalPages,
      extra: data?.counts || null,
    };
  }, [status, q]);

  const list = useAdminList(load, `${status}|${q}`);
  const counts = list.extra || {};

  const save = async (ticket, payload) => {
    const { data, error } = await api.adminUpdateTicket(ticket.id, payload);
    if (error) {
      showAdminError(error);
      return;
    }
    const next = { ...ticket, ...payload, ...(data?.ticket || {}) };
    if (status && next.status !== status) list.removeItem(ticket.id);
    else list.patchItem(ticket.id, next);
  };

  const reply = async (ticket) => {
    const text = await ask({
      title: t('adminSupport.replyTitle', { name: ticket.name || t('adminSupport.userFallback') }),
      message: t('adminSupport.replyMessage'),
      placeholder: t('adminSupport.replyPlaceholder'),
      initial: ticket.reply || '',
      required: true,
      confirmText: t('adminSupport.sendResolve'),
      maxLength: 1000,
    });
    if (text === null) return;
    await save(ticket, { reply: text, status: 'resolved' });
  };

  const note = async (ticket) => {
    const text = await ask({
      title: t('adminSupport.noteTitle'),
      message: t('adminSupport.noteMessage'),
      placeholder: t('adminSupport.notePlaceholder'),
      initial: ticket.adminNote || '',
      confirmText: t('adminSupport.saveNote'),
      maxLength: 1000,
    });
    if (text === null) return;
    await save(ticket, { adminNote: text });
  };

  const renderItem = ({ item }) => (
    <AdminCard>
      <View style={styles.row}>
        <Pulse active={item.status === 'open'} to={1.1} pause={2200} style={styles.icon}>
          <Icon name="chatbubble-ellipses" size={16} color={colors.info} />
        </Pulse>
        <View style={styles.flex1}>
          <Text style={styles.subject} numberOfLines={2}>{item.subject || t('adminSupport.defaultSubject')}</Text>
          <View style={styles.timeRow}>
            <Icon name="time-outline" size={11} color={colors.textMuted} />
            <Text style={styles.meta}>
              {timeAgo(item.createdAt)}
              {item.status === 'open' ? ` · ${t('adminCommon.waiting', { time: waitingFor(item.createdAt) })}` : ''}
            </Text>
          </View>
        </View>
        <StatusPill status={item.status} />
      </View>

      <MetaRow>
        {item.name ? <MetaChip icon="person" label={item.name} /> : null}
        {item.phone ? <MetaChip icon="call" tone="info" label={item.phone} /> : null}
        <MetaChip icon="calendar" label={formatDateTime(item.createdAt)} />
      </MetaRow>

      <Text style={styles.message} selectable>{item.message}</Text>

      {item.reply ? (
        <View style={styles.replyBox}>
          <View style={styles.replyHead}>
            <Icon name="return-down-forward" size={12} color={colors.success} />
            <Text style={styles.replyLabel}>{t('adminSupport.yourReply')}{item.repliedAt ? ` · ${timeAgo(item.repliedAt)}` : ''}</Text>
          </View>
          <Text style={styles.replyText}>{item.reply}</Text>
        </View>
      ) : null}
      {item.adminNote ? (
        <View style={styles.noteRow}>
          <Icon name="create-outline" size={12} color={colors.textTertiary} />
          <Text style={styles.note}>{item.adminNote}</Text>
        </View>
      ) : null}

      <AdminActions
        actions={[
          { label: item.reply ? t('adminSupport.editReply') : t('adminSupport.reply'), icon: 'send', tone: 'success', solid: !item.reply, onPress: () => reply(item) },
          item.phone && {
            label: t('adminCommon.call'),
            icon: 'call',
            tone: 'info',
            onPress: () => Linking.openURL(`tel:${String(item.phone).replace(/\s+/g, '')}`),
          },
          { label: t('adminSupport.note'), icon: 'create', tone: 'muted', onPress: () => note(item) },
          item.status === 'open'
            ? { label: t('adminSupport.resolve'), icon: 'checkmark-done', tone: 'success', onPress: () => save(item, { status: 'resolved' }) }
            : { label: t('adminCommon.reopen'), icon: 'refresh', tone: 'warning', onPress: () => save(item, { status: 'open' }) },
        ]}
      />
    </AdminCard>
  );

  return (
    <View style={styles.container}>
      <AdminList
        list={list}
        renderItem={renderItem}
        emptyIcon="headset"
        emptyTitle={status === 'open' ? t('adminSupport.emptyOpen') : t('adminSupport.emptyOther')}
        emptyBody={t('adminSupport.emptyBody')}
        header={
          <>
            <AdminHeader icon="headset" title={t('adminSupport.title')} subtitle={t('adminSupport.subtitle')} onBack={() => navigation.goBack()} />
            <AdminSearch value={query} onChangeText={setQuery} placeholder={t('adminSupport.search')} />
            <AdminChips
              options={[
                { value: 'open', label: t('adminSupport.filters.open'), icon: 'mail', count: counts.open },
                { value: 'resolved', label: t('adminSupport.filters.resolved'), icon: 'checkmark-circle', count: counts.resolved },
                { value: '', label: t('adminSupport.filters.all'), icon: 'apps' },
              ]}
              value={status}
              onChange={setStatus}
            />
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pastelBlue, boxShadow: colors.clayTint },
  subject: { fontSize: 14, fontWeight: '800', color: colors.text },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  meta: { fontSize: 10.5, fontWeight: '700', color: colors.textMuted },
  message: { marginTop: 9, fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  replyBox: { marginTop: 10, padding: 10, borderRadius: 14, backgroundColor: colors.pastelGreen, boxShadow: colors.clayTint },
  replyHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  replyLabel: { fontSize: 11, fontWeight: '800', color: colors.success },
  replyText: { marginTop: 3, fontSize: 12.5, lineHeight: 17, color: colors.textSecondary },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 8 },
  note: { flex: 1, fontSize: 12, fontStyle: 'italic', color: colors.textTertiary },
});
