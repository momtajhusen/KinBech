import { useCallback, useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  AdminActions,
  AdminCard,
  AdminChips,
  AdminHeader,
  AdminList,
  AdminSearch,
  MetaChip,
  MetaRow,
  MiniStats,
  StatusPill,
  confirmAction,
  showAdminError,
  useAdminList,
  useDebouncedValue,
} from '../../components/admin/AdminKit';
import { api } from '../../services/api';
import { useAdminStyles as useThemedStyles } from '../../components/admin/adminTheme';
import { formatDateTime, timeAgo, titleCase } from '../../utils/admin';
import { resolveMediaUrl } from '../../utils/listing';

const STATUS_FILTERS = [
  { value: '', labelKey: 'adminUsers.statusFilters.any', icon: 'apps' },
  { value: 'active', labelKey: 'adminUsers.statusFilters.active', icon: 'checkmark-circle' },
  { value: 'suspended', labelKey: 'adminUsers.statusFilters.suspended', icon: 'close-circle' },
  { value: 'strikes', labelKey: 'adminUsers.statusFilters.strikes', icon: 'warning' },
  { value: 'chat_locked', labelKey: 'adminUsers.statusFilters.chat_locked', icon: 'lock-closed' },
];

const SORTS = [
  { value: 'newest', labelKey: 'adminUsers.sorts.newest', icon: 'sparkles' },
  { value: 'recently_active', labelKey: 'adminUsers.sorts.recently_active', icon: 'time' },
  { value: 'active_listings', labelKey: 'adminUsers.sorts.active_listings', icon: 'pricetags' },
  { value: 'most_sold', labelKey: 'adminUsers.sorts.most_sold', icon: 'trophy' },
  { value: 'most_bought', labelKey: 'adminUsers.sorts.most_bought', icon: 'cart' },
  { value: 'top_rated', labelKey: 'adminUsers.sorts.top_rated', icon: 'star' },
  { value: 'trust', labelKey: 'adminUsers.sorts.trust', icon: 'shield-checkmark' },
  { value: 'oldest', labelKey: 'adminUsers.sorts.oldest', icon: 'calendar' },
];

const TYPE_LABEL_KEYS = {
  buyer: 'adminUsers.types.buyer',
  individual: 'adminUsers.types.individual',
  shop: 'adminUsers.types.shop',
  both: 'adminUsers.types.both',
};

export default function AdminUsersScreen({ navigation }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('newest');
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 350);

  const load = useCallback(async (page) => {
    const { data, error } = await api.adminUsers({ type, status, sort, q, page, limit: 20 });
    if (error) return { error };
    return {
      items: (data?.users || []).map((u) => ({ ...u, id: String(u.id || u._id) })),
      total: data?.total,
      totalPages: data?.totalPages,
      extra: data?.counts || null,
    };
  }, [type, status, sort, q]);

  const list = useAdminList(load, `${type}|${status}|${sort}|${q}`);
  const counts = list.extra || {};

  const typeOptions = [
    { value: '', label: t('adminUsers.typeFilters.all'), icon: 'people', count: counts.all },
    { value: 'buyer', label: t('adminUsers.typeFilters.buyer'), icon: 'cart', count: counts.buyer },
    { value: 'individual', label: t('adminUsers.typeFilters.individual'), icon: 'person', count: counts.individual },
    { value: 'shop', label: t('adminUsers.typeFilters.shop'), icon: 'storefront', count: counts.shop },
  ];

  const changeStatus = async (user, action) => {
    const name = user.name || t('adminUsers.thisUser');
    const ok = await confirmAction({
      title: action === 'suspend' ? t('adminUsers.suspendTitle') : t('adminUsers.reinstateTitle'),
      message: action === 'suspend' ? t('adminUsers.suspendMessage', { name }) : t('adminUsers.reinstateMessage', { name }),
      confirmText: action === 'suspend' ? t('adminCommon.suspend') : t('adminCommon.reinstate'),
      destructive: action === 'suspend',
    });
    if (!ok) return;
    const { error } = await api.adminUpdateUserStatus(user.id, action);
    if (error) {
      showAdminError(error);
      return;
    }
    const nextStatus = action === 'suspend' ? 'suspended' : 'active';
    if (status && status !== nextStatus && status !== 'strikes' && status !== 'chat_locked') list.removeItem(user.id);
    else list.patchItem(user.id, { status: nextStatus });
  };

  const renderItem = ({ item }) => {
    const avatar = resolveMediaUrl(item.avatarUrl);
    const listings = item.listings || {};
    const suspended = item.status === 'suspended';
    const online = item.lastActiveAt && Date.now() - new Date(item.lastActiveAt).getTime() < 10 * 60 * 1000;
    return (
      <AdminCard onPress={() => navigation.navigate('AdminUserDetail', { userId: item.id, name: item.name })}>
        <View style={styles.row}>
          <View>
            {avatar ? (
              <Image source={{ uri: avatar }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarEmpty]}>
                <Text style={styles.avatarLetter}>{String(item.name || '?').charAt(0).toUpperCase()}</Text>
              </View>
            )}
            {online ? <View style={styles.onlineDot} /> : null}
          </View>
          <View style={styles.flex1}>
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1}>{item.name || t('adminCommon.noName')}</Text>
              <StatusPill status={item.status} />
            </View>
            <Text style={styles.contact} numberOfLines={1}>
              {[item.phone, item.email].filter(Boolean).join(' · ') || t('adminUsers.noContact')}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {online
                ? t('adminUsers.onlineNow')
                : item.lastActiveAt
                  ? t('adminUsers.seenAgo', { time: timeAgo(item.lastActiveAt) })
                  : t('adminUsers.neverActive')}
              {item.joinDate ? ` · ${t('adminUsers.joinedAgo', { time: timeAgo(item.joinDate) })}` : ''}
            </Text>
          </View>
        </View>

        <MetaRow>
          <MetaChip
            icon={item.type === 'buyer' ? 'bag-handle' : item.type === 'individual' ? 'person' : 'storefront'}
            label={TYPE_LABEL_KEYS[item.type] ? t(TYPE_LABEL_KEYS[item.type]) : titleCase(item.type)}
            tone="info"
          />
          {item.isTester ? <MetaChip icon="flask" label={t('adminCommon.tester')} tone="warning" /> : null}
          {item.plan ? <MetaChip icon="diamond" label={item.plan.name} tone="success" /> : null}
          {item.trustTier ? (
            <MetaChip
              icon="shield-checkmark"
              label={`${t(`adminCommon.trustTier.${item.trustTier}`, { defaultValue: titleCase(item.trustTier) })}${item.trustScore != null ? ` · ${item.trustScore}` : ''}`}
            />
          ) : null}
          {!item.profileComplete ? <MetaChip icon="person-circle" label={t('adminUsers.profileIncomplete')} tone="warning" /> : null}
          {item.chatRestricted ? <MetaChip icon="chatbubble" label={t('adminCommon.chatLocked')} tone="error" /> : null}
          {item.deletionScheduledFor ? <MetaChip icon="trash" label={t('adminUsers.deleting', { date: formatDateTime(item.deletionScheduledFor) })} tone="error" /> : null}
          {item.suspendedUntil && suspended ? <MetaChip icon="time" label={t('adminUsers.until', { date: formatDateTime(item.suspendedUntil) })} tone="error" /> : null}
          <MetaChip icon="location" label={item.location} />
          {item.shop?.name ? (
            <MetaChip
              icon="storefront"
              label={`${item.shop.name}${item.shop.isVerified ? ' ✓' : ''}${item.shop.followersCount ? ` · ${t('adminUsers.followerCount', { count: item.shop.followersCount })}` : ''}`}
              tone={item.shop.isVerified ? 'success' : undefined}
            />
          ) : null}
          {listings.lastPostedAt ? <MetaChip icon="add-circle" label={t('adminUsers.postedAgo', { time: timeAgo(listings.lastPostedAt) })} /> : null}
        </MetaRow>

        <MiniStats
          items={[
            { label: t('adminCommon.active'), value: listings.active, tone: listings.active ? 'success' : undefined },
            { label: t('adminCommon.pending'), value: listings.pending, tone: listings.pending ? 'warning' : undefined },
            { label: t('adminCommon.sold'), value: item.soldCount ?? listings.sold },
            { label: t('adminUsers.bought'), value: item.boughtCount },
            { label: t('adminCommon.rating'), value: item.reviewCount ? `${Number(item.ratingAverage || 0).toFixed(1)}★` : '–' },
            { label: t('adminCommon.strikes'), value: item.strikes || 0, tone: item.strikes > 0 ? 'error' : undefined },
          ]}
        />

        <AdminActions
          actions={[
            item.phone && {
              label: t('adminCommon.call'),
              icon: 'call',
              tone: 'info',
              onPress: () => Linking.openURL(`tel:${String(item.phone).replace(/\s+/g, '')}`),
            },
            suspended
              ? { label: t('adminCommon.reinstate'), icon: 'refresh', tone: 'success', solid: true, onPress: () => changeStatus(item, 'reinstate') }
              : { label: t('adminCommon.suspend'), icon: 'ban', tone: 'error', onPress: () => changeStatus(item, 'suspend') },
            {
              label: t('adminUsers.moreActions'),
              icon: 'chevron-forward',
              tone: 'muted',
              onPress: () => navigation.navigate('AdminUserDetail', { userId: item.id, name: item.name }),
            },
          ]}
        />
      </AdminCard>
    );
  };

  return (
    <View style={styles.container}>
      <AdminList
        list={list}
        renderItem={renderItem}
        emptyIcon="people"
        emptyTitle={t('adminUsers.emptyTitle')}
        emptyBody={t('adminUsers.emptyBody')}
        header={
          <>
            <AdminHeader icon="people" title={t('adminUsers.title')} subtitle={t('adminUsers.subtitle', { count: list.total || 0 })} />
            <AdminSearch value={query} onChangeText={setQuery} placeholder={t('adminUsers.search')} />
            <AdminChips options={typeOptions} value={type} onChange={setType} />
            <AdminChips options={STATUS_FILTERS.map((f) => ({ ...f, label: t(f.labelKey) }))} value={status} onChange={setStatus} />
            <AdminChips options={SORTS.map((s) => ({ ...s, label: t(s.labelKey) }))} value={sort} onChange={setSort} />
          </>
        }
      />
    </View>
  );
}

const createStyles = (colors) => ({
  container: { flex: 1, backgroundColor: colors.background, experimental_backgroundImage: colors.canvas },
  flex1: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pastelGreen, boxShadow: colors.clayTint },
  avatarLetter: { fontSize: 17, fontWeight: '800', color: colors.primary },
  onlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.card,
    backgroundColor: colors.success,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 14, fontWeight: '800', color: colors.text },
  contact: { marginTop: 1, fontSize: 11.5, fontWeight: '700', color: colors.textSecondary },
  meta: { marginTop: 1, fontSize: 10.5, fontWeight: '600', color: colors.textMuted },
});
