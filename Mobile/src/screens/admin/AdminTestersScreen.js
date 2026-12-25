import { useCallback, useState } from 'react';
import { Alert, Image, Text, View } from 'react-native';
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
  confirmAction,
  showAdminError,
  useAdminList,
  useDebouncedValue,
  usePrompt,
} from '../../components/admin/AdminKit';
import { Float, Wiggle } from '../../components/Motion';
import { api } from '../../services/api';
import { useAdminStyles as useThemedStyles, useAdminTheme as useTheme } from '../../components/admin/adminTheme';
import { formatDateTime, timeAgo } from '../../utils/admin';
import { resolveMediaUrl } from '../../utils/listing';

const SCOPES = [
  { value: 'sellers', labelKey: 'adminTesters.scopes.sellers', icon: 'storefront' },
  { value: 'all', labelKey: 'adminTesters.scopes.all', icon: 'people' },
];

export default function AdminTestersScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [scope, setScope] = useState('sellers');
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 350);
  const [prompt, ask] = usePrompt();

  const load = useCallback(async (page) => {
    const { data, error } = await api.adminTesters({ scope, q, page, limit: 25 });
    if (error) return { error };
    const testers = page === 1 ? (data?.testers || []).map((u) => ({ ...u, id: String(u.id), tester: true })) : [];
    const sellers = (data?.sellers || []).map((u) => ({ ...u, id: String(u.id) }));
    return {
      items: [...testers, ...sellers],
      total: data?.total,
      totalPages: data?.totalPages,
      extra: { testers: page === 1 ? testers.length : undefined },
    };
  }, [scope, q]);

  const list = useAdminList(load, `${scope}|${q}`);
  const testerCount = list.items.filter((u) => u.tester).length;

  const makeTester = async (user) => {
    const ok = await confirmAction({
      title: t('adminTesters.makeTitle', { name: user.name }),
      message: t('adminTesters.makeMessage'),
      confirmText: t('adminCommon.makeTester'),
    });
    if (!ok) return;
    const { data, error } = await api.adminMakeTester(user.id);
    if (error) {
      showAdminError(error);
      return;
    }
    Alert.alert(t('adminTesters.makeDoneTitle'), data?.message || t('adminTesters.makeDoneBody', { name: user.name }));
    list.reload('refresh');
  };

  const exitTester = async (user) => {
    const plan = user.restore || {};
    const ok = await confirmAction({
      title: t('adminTesters.exitTitle', { name: user.name }),
      message: t('adminTesters.exitMessage', {
        listingsBack: plan.listingsBack || 0,
        shopsBack: plan.shopsBack || 0,
        listingsDropped: plan.listingsDropped || 0,
        shopsDropped: plan.shopsDropped || 0,
      }),
      confirmText: t('adminCommon.exitTester'),
      destructive: true,
    });
    if (!ok) return;
    const { data, error } = await api.adminRestoreTester(user.id);
    if (error) {
      showAdminError(error);
      return;
    }
    const r = data?.result || {};
    Alert.alert(
      t('adminTesters.exitDoneTitle'),
      t('adminTesters.exitDoneBody', {
        message: data?.message || t('adminCommon.done'),
        back: r.listingsBack || 0,
        deleted: r.listingsDeleted || 0,
      })
    );
    list.reload('refresh');
  };

  const deleteTester = async (user) => {
    const ok = await confirmAction({
      title: t('adminTesters.deleteTitle', { name: user.name }),
      message: t('adminTesters.deleteMessage'),
      confirmText: t('adminCommon.continue'),
      destructive: true,
    });
    if (!ok) return;
    const typed = await ask({
      title: t('adminCommon.typeDeleteTitle'),
      message: t('adminTesters.deleteTypeMessage', { name: user.name }),
      placeholder: 'DELETE',
      required: true,
      destructive: true,
      confirmText: t('adminCommon.deleteForever'),
      maxLength: 10,
    });
    if (typed === null) return;
    if (typed.toUpperCase() !== 'DELETE') {
      Alert.alert(t('adminCommon.notDeleted'), t('adminCommon.typeDeleteBody'));
      return;
    }
    const { data, error } = await api.adminDeleteTester(user.id);
    if (error) {
      showAdminError(error);
      return;
    }
    const r = data?.removed || {};
    Alert.alert(
      t('adminCommon.deleted'),
      t('adminTesters.deletedBody', {
        message: data?.message || t('adminCommon.deleted'),
        listings: r.listings || 0,
        shops: r.shops || 0,
        chats: r.chats || 0,
        files: r.files || 0,
      })
    );
    list.removeItem(user.id);
  };

  const renderItem = ({ item, index }) => {
    const avatar = resolveMediaUrl(item.avatarUrl);
    const firstSeller = !item.tester && (index === 0 || list.items[index - 1]?.tester);
    return (
      <>
        {firstSeller ? (
          <Text style={styles.groupTitle}>
            {t('adminTesters.groupTitle', { group: scope === 'all' ? t('adminTesters.scopes.all') : t('adminTesters.scopes.sellers') })}
          </Text>
        ) : null}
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
              {item.tester ? (
                <Wiggle angle={14} every={5000} style={styles.testerBadge}>
                  <Icon name="flask" size={10} color={colors.white} />
                </Wiggle>
              ) : null}
            </View>
            <View style={styles.flex1}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                {item.tester ? <StatusPill status="reviewed" label={t('adminCommon.tester')} /> : null}
                {item.status !== 'active' ? <StatusPill status={item.status} /> : null}
              </View>
              <View style={styles.timeRow}>
                <Icon name="time-outline" size={11} color={colors.textMuted} />
                <Text style={styles.small}>
                  {item.tester
                    ? t('adminTesters.testerSince', { date: formatDateTime(item.testerSince) })
                    : item.lastActiveAt
                      ? t('adminTesters.activeAgo', { time: timeAgo(item.lastActiveAt) })
                      : t('adminTesters.joinedAgo', { time: timeAgo(item.createdAt) })}
                </Text>
              </View>
            </View>
          </View>
          <MetaRow>
            {item.phone ? <MetaChip icon="call" label={item.phone} /> : null}
            {item.shop?.name ? <MetaChip icon="storefront" tone="info" label={item.shop.name} /> : null}
            <MetaChip icon="pricetags" tone={item.activeListings ? 'success' : undefined} label={t('adminTesters.live', { active: item.activeListings || 0, total: item.listings || 0 })} />
          </MetaRow>
          <AdminActions
            actions={
              item.tester
                ? [
                    { label: t('adminCommon.exitTester'), icon: 'exit', tone: 'warning', onPress: () => exitTester(item) },
                    { label: t('adminCommon.delete'), icon: 'trash', tone: 'error', onPress: () => deleteTester(item) },
                  ]
                : [{ label: t('adminCommon.makeTester'), icon: 'flask', tone: 'info', onPress: () => makeTester(item) }]
            }
          />
        </AdminCard>
      </>
    );
  };

  return (
    <View style={styles.container}>
      <AdminList
        list={list}
        renderItem={renderItem}
        emptyIcon="flask"
        emptyTitle={t('adminTesters.emptyTitle')}
        emptyBody={t('adminTesters.emptyBody')}
        header={
          <>
            <AdminHeader
              icon="flask"
              title={t('adminTesters.title')}
              subtitle={t('adminTesters.subtitle', { count: testerCount })}
              onBack={() => navigation.goBack()}
            />
            <View style={styles.info}>
              <Float distance={2}>
                <Icon name="information-circle" size={16} color={colors.info} />
              </Float>
              <Text style={styles.infoText}>{t('adminTesters.info')}</Text>
            </View>
            <AdminSearch value={query} onChangeText={setQuery} placeholder={t('adminCommon.searchNameOrPhone')} />
            <AdminChips options={SCOPES.map((s) => ({ ...s, label: t(s.labelKey) }))} value={scope} onChange={setScope} />
            {testerCount ? <Text style={styles.groupTitle}>{t('adminTesters.currentTesters')}</Text> : null}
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
  info: { flexDirection: 'row', gap: 8, marginTop: 14, marginHorizontal: 16, padding: 12, borderRadius: 18, backgroundColor: colors.pastelBlue, boxShadow: colors.clayTint },
  infoText: { flex: 1, fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  groupTitle: { marginTop: 10, marginBottom: 10, marginHorizontal: 20, fontSize: 10.5, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase', color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceMuted },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pastelGreen, boxShadow: colors.clayTint },
  avatarLetter: { fontSize: 16, fontWeight: '800', color: colors.primary },
  testerBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.card,
    backgroundColor: colors.info,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, fontSize: 14, fontWeight: '800', color: colors.text },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  small: { fontSize: 10.5, fontWeight: '700', color: colors.textMuted },
});
