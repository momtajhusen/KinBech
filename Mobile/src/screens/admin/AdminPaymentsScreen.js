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
  CountUp,
  MetaChip,
  MetaRow,
  StatusPill,
  confirmAction,
  showAdminError,
  useAdminList,
  useDebouncedValue,
  usePrompt,
} from '../../components/admin/AdminKit';
import { Pulse, Reanimated, enterCard } from '../../components/Motion';
import { api } from '../../services/api';
import { useAdminStyles as useThemedStyles, useAdminTheme as useTheme } from '../../components/admin/adminTheme';
import { formatDateTime, formatNpr, timeAgo, waitingFor } from '../../utils/admin';

const STATUSES = [
  { value: 'pending', labelKey: 'adminPayments.filters.pending', icon: 'time' },
  { value: 'approved', labelKey: 'adminPayments.filters.approved', icon: 'checkmark-circle' },
  { value: 'rejected', labelKey: 'adminPayments.filters.rejected', icon: 'close-circle' },
  { value: 'failed', labelKey: 'adminPayments.filters.failed', icon: 'alert-circle' },
  { value: 'cancelled', labelKey: 'adminPayments.filters.cancelled', icon: 'ban' },
];

export default function AdminPaymentsScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [status, setStatus] = useState('pending');
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 350);
  const [prompt, ask] = usePrompt();

  const load = useCallback(async (page) => {
    const { data, error } = await api.adminPayments({ status, q, page });
    if (error) return { error };
    return {
      items: data?.requests || [],
      total: data?.total,
      totalPages: data?.totalPages,
      extra: { counts: data?.counts || {}, revenue: data?.revenue || {} },
    };
  }, [status, q]);

  const list = useAdminList(load, `${status}|${q}`);
  const counts = list.extra?.counts || {};
  const revenue = list.extra?.revenue || {};

  const approve = async (req) => {
    const ok = await confirmAction({
      title: t('adminPayments.approveTitle'),
      message: t(req.reference ? 'adminPayments.approveMessageRef' : 'adminPayments.approveMessage', {
        amount: formatNpr(req.price),
        method: req.methodLabel || req.method,
        reference: req.reference,
        name: req.user?.name || t('adminPayments.theUser'),
        plan: req.planName,
      }),
      confirmText: t('adminPayments.approve'),
    });
    if (!ok) return;
    const { error } = await api.adminApprovePayment(req.id);
    if (error) {
      showAdminError(error);
      return;
    }
    list.removeItem(req.id);
  };

  const reject = async (req) => {
    const reason = await ask({
      title: t('adminPayments.rejectTitle'),
      message: t('adminPayments.rejectMessage'),
      placeholder: t('adminPayments.rejectPlaceholder'),
      required: true,
      destructive: true,
      confirmText: t('adminPayments.reject'),
      maxLength: 300,
    });
    if (reason === null) return;
    const { error } = await api.adminRejectPayment(req.id, reason);
    if (error) {
      showAdminError(error);
      return;
    }
    list.removeItem(req.id);
  };

  const renderItem = ({ item }) => (
    <AdminCard>
      <View style={styles.row}>
        <Pulse active={item.status === 'pending'} to={1.1} pause={2000} style={styles.icon}>
          <Icon name="wallet" size={16} color={colors.icon} />
        </Pulse>
        <View style={styles.flex1}>
          <Text style={styles.plan} numberOfLines={1}>{item.planName}</Text>
          <View style={styles.timeRow}>
            <Icon name="receipt-outline" size={11} color={colors.textMuted} />
            <Text style={styles.receipt}>
              {item.receiptNo} · {timeAgo(item.createdAt)}
              {item.status === 'pending' ? ` · ${t('adminPayments.waiting', { time: waitingFor(item.createdAt) })}` : ''}
            </Text>
          </View>
        </View>
        <View style={styles.priceCol}>
          <Text style={styles.price}>{formatNpr(item.price)}</Text>
          <StatusPill status={item.status} />
        </View>
      </View>

      <View style={styles.details}>
        <Detail styles={styles} colors={colors} icon="person" label={t('adminPayments.detail.user')} value={[item.user?.name, item.user?.phone].filter(Boolean).join(' · ') || t('adminPayments.unknown')} />
        <Detail styles={styles} colors={colors} icon="card" label={t('adminPayments.detail.method')} value={item.methodLabel || item.method} />
        {item.reference ? <Detail styles={styles} colors={colors} icon="pricetag" label={t('adminPayments.detail.reference')} value={item.reference} /> : null}
        <Detail styles={styles} colors={colors} icon="calendar" label={t('adminPayments.detail.duration')} value={t('adminPayments.days', { count: item.durationDays || 0 })} />
        {item.note ? <Detail styles={styles} colors={colors} icon="document-text" label={t('adminPayments.detail.note')} value={item.note} /> : null}
        {item.rejectReason ? <Detail styles={styles} colors={colors} icon="close-circle" label={t('adminPayments.detail.reason')} value={item.rejectReason} /> : null}
        {item.reviewedBy ? <Detail styles={styles} colors={colors} icon="shield-checkmark" label={t('adminPayments.detail.reviewedBy')} value={item.reviewedBy} /> : null}
      </View>

      <MetaRow>
        <MetaChip icon="calendar" label={formatDateTime(item.createdAt)} />
        {item.gatewayMode === 'sandbox' ? <MetaChip icon="flask" tone="warning" label={t('adminPayments.testPayment')} /> : null}
      </MetaRow>

      {item.status === 'pending' ? (
        <AdminActions
          actions={[
            { label: t('adminPayments.approve'), icon: 'checkmark-circle', tone: 'success', solid: true, onPress: () => approve(item) },
            { label: t('adminPayments.reject'), icon: 'close-circle', tone: 'error', onPress: () => reject(item) },
          ]}
        />
      ) : null}
    </AdminCard>
  );

  return (
    <View style={styles.container}>
      <AdminList
        list={list}
        renderItem={renderItem}
        emptyIcon="wallet"
        emptyTitle={status === 'pending' ? t('adminPayments.empty.pendingTitle') : t('adminPayments.empty.title')}
        emptyBody={t('adminPayments.empty.body')}
        header={
          <>
            <AdminHeader icon="wallet" title={t('adminPayments.title')} subtitle={t('adminPayments.subtitle')} onBack={() => navigation.goBack()}>
              <View style={styles.revenueRow}>
                <Reanimated.View entering={enterCard(0, 60)} style={styles.revenueBox}>
                  <View style={styles.revenueIcon}>
                    <Icon name="trending-up" size={14} color={colors.icon} />
                  </View>
                  <CountUp value={revenue.amount30d || 0} format={formatNpr} style={styles.revenueValue} />
                  <Text style={styles.revenueLabel}>{t('adminPayments.last30Days')}</Text>
                </Reanimated.View>
                <Reanimated.View entering={enterCard(1, 60)} style={styles.revenueBox}>
                  <View style={styles.revenueIcon}>
                    <Icon name="cash" size={14} color={colors.icon} />
                  </View>
                  <CountUp value={revenue.amount || 0} format={formatNpr} style={styles.revenueValue} />
                  <Text style={styles.revenueLabel}>{t('adminPayments.allTime', { count: revenue.count || 0 })}</Text>
                </Reanimated.View>
              </View>
            </AdminHeader>
            <AdminSearch value={query} onChangeText={setQuery} placeholder={t('adminPayments.search')} />
            <AdminChips
              options={STATUSES.map((s) => ({ ...s, label: t(s.labelKey), count: counts[s.value] || 0 }))}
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

function Detail({ styles, colors, icon, label, value }) {
  return (
    <View style={styles.detailRow}>
      <View style={styles.detailHead}>
        <Icon name={`${icon}-outline`} size={12} color={colors.textMuted} />
        <Text style={styles.detailLabel}>{label}</Text>
      </View>
      <Text style={styles.detailValue} selectable>{value}</Text>
    </View>
  );
}

const createStyles = (colors) => ({
  container: { flex: 1, backgroundColor: colors.background, experimental_backgroundImage: colors.canvas },
  flex1: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pastelGreen, boxShadow: colors.clayTint },
  plan: { fontSize: 14, fontWeight: '800', color: colors.text },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  receipt: { flexShrink: 1, fontSize: 10.5, fontWeight: '700', color: colors.textMuted },
  priceCol: { alignItems: 'flex-end', gap: 4 },
  price: { fontSize: 15, fontWeight: '900', color: colors.primary },
  details: { marginTop: 10, gap: 5, padding: 10, borderRadius: 14, backgroundColor: colors.backgroundSecondary, boxShadow: colors.clayPressed },
  detailRow: { flexDirection: 'row', gap: 8 },
  detailHead: { width: 96, flexDirection: 'row', alignItems: 'center', gap: 4 },
  detailLabel: { fontSize: 11.5, fontWeight: '700', color: colors.textMuted },
  detailValue: { flex: 1, fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  revenueRow: { flexDirection: 'row', gap: 12, marginTop: 16, marginBottom: 6 },
  revenueBox: { flex: 1, padding: 12, borderRadius: 20, backgroundColor: colors.card, boxShadow: colors.clay },
  revenueIcon: {
    width: 26,
    height: 26,
    marginBottom: 6,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.pastelGreen,
    boxShadow: colors.clayTint,
  },
  revenueValue: { fontSize: 17, fontWeight: '900', color: colors.text },
  revenueLabel: { marginTop: 2, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase', color: colors.textMuted },
});
