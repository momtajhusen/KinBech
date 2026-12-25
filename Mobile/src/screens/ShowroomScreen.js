import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import ScreenLoader from '../components/ScreenLoader';
import { ScreenSkeleton } from '../components/SkeletonLoader';
import EmptyState from '../components/EmptyState';
import { api } from '../services/api';
import { withCached } from '../services/swrCache';
import { openItemDetail, ROUTES } from '../navigation/helpers';
import { useAuth } from '../context/AuthContext';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { formatPrice, resolveMediaUrl, thumbUrl } from '../utils/listing';

const TABS = ['all', 'categories', 'about'];

function formatResponseTime(minutes, t) {
  if (minutes == null || !Number.isFinite(Number(minutes))) return t('showroom.responseFast');
  const m = Math.max(1, Math.round(Number(minutes)));
  if (m < 60) return t('showroom.responseMins', { count: m });
  const h = Math.round(m / 60);
  return t('showroom.responseHours', { count: h });
}

function trustBadgeLabel(tier, score, t) {
  const tierKey = `showroom.trustTier.${tier || 'new'}`;
  const label = t(tierKey, { defaultValue: t('showroom.trustTier.standard') });
  return score != null ? `${label} · ${Math.round(score)}` : label;
}

export default function ShowroomScreen({ route, navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const sellerId = route?.params?.sellerId || route?.params?.shopId || route?.params?.id;
  const [showroom, setShowroom] = useState(null);
  const [listings, setListings] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (!sellerId) {
      setLoading(false);
      return;
    }
    if (isRefresh) setRefreshing(true);
    const { data } = await withCached(({ data: cached }) => {
      if (!cached?.showroom) return;
      setShowroom(cached.showroom);
      setListings(Array.isArray(cached.listings) ? cached.listings : []);
      setCategories(Array.isArray(cached.categories) ? cached.categories : []);
      setLoading(false);
    }, () => api.getShowroom(sellerId));
    if (data?.showroom) {
      setShowroom(data.showroom);
      setListings(Array.isArray(data.listings) ? data.listings : []);
      setCategories(Array.isArray(data.categories) ? data.categories : []);
    }
    setLoading(false);
    setRefreshing(false);
  }, [sellerId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const visibleListings = useMemo(() => {
    if (!selectedCategory) return listings;
    return listings.filter((item) => (item.category || 'Other') === selectedCategory);
  }, [listings, selectedCategory]);

  const handleFollow = async () => {
    if (!showroom || followBusy) return;
    if (!user) {
      navigation.navigate(ROUTES.LOGIN);
      return;
    }
    setFollowBusy(true);
    const { data, error } = await api.toggleFollowShowroom(showroom.sellerId);
    setFollowBusy(false);
    if (error) {
      Alert.alert(t('showroom.errorTitle'), error);
      return;
    }
    if (data) {
      setShowroom((prev) =>
        prev ? { ...prev, isFollowing: Boolean(data.following), followerCount: data.followerCount } : prev
      );
    }
  };

  const handleShare = async () => {
    if (!showroom) return;
    try {
      await Share.share({
        message: t('showroom.shareMessage', { name: showroom.name, url: showroom.shareUrl }),
        url: showroom.shareUrl,
      });
    } catch {
      /* user cancelled */
    }
  };

  const handleEditCover = async () => {
    if (!showroom?.isOwn || coverBusy) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.8,
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      setCoverBusy(true);
      const uploaded = await api.uploadListingPhoto?.(picked.assets[0].uri);
      const url = uploaded?.data?.url || picked.assets[0].uri;
      const { error } = await api.updateMyShowroom({ coverImage: url });
      setCoverBusy(false);
      if (error) {
        Alert.alert(t('showroom.errorTitle'), error);
        return;
      }
      setShowroom((prev) => (prev ? { ...prev, coverImage: url } : prev));
    } catch {
      setCoverBusy(false);
    }
  };

  const handleChat = () => {
    if (!showroom) return;
    if (!user) {
      navigation.navigate(ROUTES.LOGIN);
      return;
    }
    const first = listings[0];
    if (first) {
      openItemDetail(navigation, first);
    } else {
      Alert.alert(t('showroom.noItemsTitle'), t('showroom.noItemsChatHint'));
    }
  };

  const handleCall = () => {
    if (!showroom?.phone) return;
    Linking.openURL(`tel:${showroom.phone}`).catch(() => {});
  };

  if (loading && !showroom) {
    return (
      <View style={styles.root}>
        <ThemeStatusBar variant="header" />
        <ScreenSkeleton headerHeight={0} />
      </View>
    );
  }

  if (!showroom) {
    return (
      <View style={styles.root}>
        <ThemeStatusBar variant="header" />
        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={() => navigation.goBack()} style={styles.circleBtn} hitSlop={10}>
            <Icon name="chevron-back" size={22} color={colors.text} />
          </Pressable>
        </View>
        <EmptyState
          icon="storefront-outline"
          title={t('showroom.notFoundTitle')}
          subtitle={t('showroom.notFoundBody')}
        />
      </View>
    );
  }

  const coverUri = showroom.coverImage ? resolveMediaUrl(showroom.coverImage) : '';
  const logoUri = showroom.logo ? resolveMediaUrl(showroom.logo) : '';

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="light" />
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.primary} />}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      >
        {/* Cover Banner */}
        <View style={styles.coverWrap}>
          {coverUri ? (
            <Image source={{ uri: coverUri }} style={styles.coverImage} resizeMode="cover" />
          ) : (
            <LinearGradient colors={colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.coverImage} />
          )}
          <LinearGradient
            colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0.05)', 'rgba(0,0,0,0.55)']}
            style={styles.coverScrim}
          />
          <View style={[styles.coverNav, { paddingTop: insets.top + 8 }]}>
            <Pressable onPress={() => navigation.goBack()} style={styles.coverBtn} hitSlop={10}>
              <Icon name="chevron-back" size={22} color="#FFFFFF" />
            </Pressable>
            <View style={styles.coverNavRight}>
              {showroom.isOwn ? (
                <Pressable onPress={handleEditCover} style={styles.coverPillBtn} disabled={coverBusy}>
                  {coverBusy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Icon name="camera-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.coverPillText}>{t('showroom.editCover')}</Text>
                    </>
                  )}
                </Pressable>
              ) : null}
              <Pressable onPress={handleShare} style={styles.coverBtn} hitSlop={10} accessibilityLabel={t('showroom.share')}>
                <Icon name="share-social-outline" size={20} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        </View>

        {/* Header Card */}
        <View style={styles.headerCard}>
          <View style={styles.avatarRow}>
            <View style={styles.logoWrap}>
              {logoUri ? (
                <Image source={{ uri: logoUri }} style={styles.logoImg} />
              ) : (
                <Icon name="storefront" size={30} color={colors.primary} />
              )}
            </View>
            <View style={styles.headerActions}>
              {!showroom.isOwn ? (
                <Pressable
                  onPress={handleFollow}
                  disabled={followBusy}
                  style={[styles.followBtn, showroom.isFollowing && styles.followingBtn]}
                >
                  <Icon
                    name={showroom.isFollowing ? 'checkmark' : 'add'}
                    size={16}
                    color={showroom.isFollowing ? colors.primary : '#FFFFFF'}
                  />
                  <Text style={[styles.followBtnText, showroom.isFollowing && styles.followingBtnText]}>
                    {showroom.isFollowing ? t('showroom.following') : t('showroom.follow')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.nameRow}>
            <Text style={styles.shopName} numberOfLines={2}>{showroom.name}</Text>
            {showroom.isVerified ? <Icon name="checkmark-circle" size={18} color={colors.primary} /> : null}
          </View>

          {showroom.tagline ? <Text style={styles.tagline}>{showroom.tagline}</Text> : null}

          <View style={styles.metaLine}>
            {showroom.location ? (
              <View style={styles.metaChip}>
                <Icon name="location-outline" size={14} color={colors.textSecondary} />
                <Text style={styles.metaChipText} numberOfLines={1}>{showroom.location}</Text>
              </View>
            ) : null}
            <View style={[styles.metaChip, styles.trustBadge]}>
              <Icon name="shield-checkmark" size={13} color={colors.success} />
              <Text style={[styles.metaChipText, { color: colors.success, fontWeight: '700' }]}>
                {trustBadgeLabel(showroom.trustTier, showroom.trustScore, t)}
              </Text>
            </View>
          </View>

          {/* Stats Strip */}
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{showroom.listingCount}</Text>
              <Text style={styles.statLabel}>{t('showroom.statItems')}</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{showroom.followerCount}</Text>
              <Text style={styles.statLabel}>{t('showroom.statFollowers')}</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{showroom.visitorCount}</Text>
              <Text style={styles.statLabel}>{t('showroom.statVisits')}</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>
                {showroom.rating > 0 ? showroom.rating.toFixed(1) : '—'}
              </Text>
              <Text style={styles.statLabel}>{t('showroom.statRating')}</Text>
            </View>
          </View>

          <View style={styles.responseRow}>
            <Icon name="time-outline" size={14} color={colors.textSecondary} />
            <Text style={styles.responseText}>
              {formatResponseTime(showroom.replyMinutes, t)}
            </Text>
          </View>
        </View>

        {/* Tabs */}
        <View style={styles.tabsRow}>
          {TABS.map((key) => {
            const active = tab === key;
            const label =
              key === 'all'
                ? t('showroom.tabAll', { count: listings.length })
                : key === 'categories'
                  ? t('showroom.tabCategories', { count: categories.length })
                  : t('showroom.tabAbout');
            return (
              <Pressable
                key={key}
                onPress={() => {
                  setTab(key);
                  if (key !== 'all') setSelectedCategory('');
                }}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Tab: All Items */}
        {tab === 'all' ? (
          <View style={styles.section}>
            {selectedCategory ? (
              <View style={styles.filterPillRow}>
                <Text style={styles.filterLabel}>{selectedCategory}</Text>
                <Pressable onPress={() => setSelectedCategory('')} style={styles.clearFilterBtn}>
                  <Icon name="close" size={14} color={colors.textSecondary} />
                  <Text style={styles.clearFilterText}>{t('showroom.clearFilter')}</Text>
                </Pressable>
              </View>
            ) : null}

            {visibleListings.length === 0 ? (
              <EmptyState
                icon="cube-outline"
                title={t('showroom.emptyTitle')}
                subtitle={t('showroom.emptyBody')}
              />
            ) : (
              <View style={styles.grid}>
                {visibleListings.map((item) => {
                  const photo = item.photos?.[0] || item.images?.[0];
                  const isFeatured = Boolean(item.isFeatured || (item.featuredUntil && new Date(item.featuredUntil) > new Date()));
                  return (
                    <Pressable
                      key={item.id}
                      style={styles.card}
                      onPress={() => openItemDetail(navigation, item)}
                    >
                      <View style={styles.cardImgWrap}>
                        {photo ? (
                          <Image source={{ uri: thumbUrl(photo) }} style={styles.cardImg} resizeMode="cover" />
                        ) : (
                          <View style={styles.cardImgPlaceholder}>
                            <Icon name="image-outline" size={26} color={colors.textMuted} />
                          </View>
                        )}
                        {isFeatured ? (
                          <View style={styles.featuredBadge}>
                            <Icon name="flash" size={11} color="#FFFFFF" />
                            <Text style={styles.featuredBadgeText}>{t('showroom.featured')}</Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={styles.cardBody}>
                        <Text style={styles.cardPrice} numberOfLines={1}>
                          {formatPrice(item.price, item.currency)}
                        </Text>
                        <Text style={styles.cardTitle} numberOfLines={2}>
                          {item.title}
                        </Text>
                        {item.location ? (
                          <Text style={styles.cardLoc} numberOfLines={1}>
                            {item.location}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}

        {/* Tab: Categories */}
        {tab === 'categories' ? (
          <View style={styles.section}>
            {categories.length === 0 ? (
              <EmptyState
                icon="grid-outline"
                title={t('showroom.emptyTitle')}
                subtitle={t('showroom.emptyBody')}
              />
            ) : (
              <View style={styles.catList}>
                {categories.map((cat) => (
                  <Pressable
                    key={cat.name}
                    style={styles.catRow}
                    onPress={() => {
                      setSelectedCategory(cat.name);
                      setTab('all');
                    }}
                  >
                    {cat.previewPhoto ? (
                      <Image source={{ uri: thumbUrl(cat.previewPhoto) }} style={styles.catThumb} />
                    ) : (
                      <View style={[styles.catThumb, styles.catThumbPlaceholder]}>
                        <Icon name="pricetag-outline" size={20} color={colors.primary} />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.catName}>{cat.name}</Text>
                      <Text style={styles.catCount}>{t('showroom.categoryCount', { count: cat.count })}</Text>
                    </View>
                    <Icon name="chevron-forward" size={18} color={colors.textMuted} />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        ) : null}

        {/* Tab: About */}
        {tab === 'about' ? (
          <View style={styles.section}>
            <View style={styles.aboutCard}>
              <Text style={styles.aboutHeading}>{t('showroom.aboutTitle')}</Text>
              <Text style={styles.aboutText}>
                {showroom.description || t('showroom.noDescription')}
              </Text>

              {showroom.openingHours ? (
                <View style={styles.aboutRow}>
                  <Icon name="time-outline" size={18} color={colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.aboutLabel}>{t('showroom.hours')}</Text>
                    <Text style={styles.aboutValue}>{showroom.openingHours}</Text>
                  </View>
                </View>
              ) : null}

              {showroom.location || showroom.address ? (
                <View style={styles.aboutRow}>
                  <Icon name="location-outline" size={18} color={colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.aboutLabel}>{t('showroom.location')}</Text>
                    <Text style={styles.aboutValue}>{showroom.address || showroom.location}</Text>
                  </View>
                </View>
              ) : null}

              <View style={styles.aboutRow}>
                <Icon name="chatbubble-ellipses-outline" size={18} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.aboutLabel}>{t('showroom.responseLabel')}</Text>
                  <Text style={styles.aboutValue}>{formatResponseTime(showroom.replyMinutes, t)}</Text>
                </View>
              </View>

              <View style={styles.contactBtns}>
                <Pressable onPress={handleChat} style={[styles.contactBtn, styles.chatBtn]}>
                  <Icon name="chatbubble-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.chatBtnText}>{t('showroom.chat')}</Text>
                </Pressable>
                {showroom.phone ? (
                  <Pressable onPress={handleCall} style={[styles.contactBtn, styles.callBtn]}>
                    <Icon name="call-outline" size={17} color={colors.primary} />
                    <Text style={styles.callBtnText}>{t('showroom.call')}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  topBar: { paddingHorizontal: 16, paddingBottom: 8 },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  coverWrap: { height: 180, width: '100%', position: 'relative' },
  coverImage: { width: '100%', height: '100%' },
  coverScrim: { position: 'absolute', inset: 0 },
  coverNav: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  coverNavRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  coverBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.48)',
  },
  coverPillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  headerCard: {
    marginTop: -28,
    marginHorizontal: 14,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  avatarRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -42 },
  logoWrap: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 3,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    elevation: 4,
  },
  logoImg: { width: '100%', height: '100%' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  followBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  followingBtn: {
    backgroundColor: `${colors.primary}18`,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  followBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  followingBtnText: { color: colors.primary },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  shopName: { fontSize: 20, fontWeight: '900', color: colors.text, flexShrink: 1 },
  tagline: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  metaLine: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.background,
  },
  trustBadge: { backgroundColor: `${colors.success}16` },
  metaChipText: { fontSize: 12, color: colors.textSecondary },
  statsRow: {
    flexDirection: 'row',
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  statBox: { flex: 1, alignItems: 'center' },
  statVal: { fontSize: 16, fontWeight: '900', color: colors.text },
  statLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  responseRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  responseText: { fontSize: 12, color: colors.textSecondary, fontWeight: '600' },
  tabsRow: {
    flexDirection: 'row',
    marginTop: 14,
    marginHorizontal: 14,
    padding: 4,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10 },
  tabBtnActive: { backgroundColor: colors.primary },
  tabText: { fontSize: 12.5, fontWeight: '700', color: colors.textSecondary },
  tabTextActive: { color: '#FFFFFF' },
  section: { paddingHorizontal: 14, paddingTop: 14 },
  filterPillRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  filterLabel: { fontSize: 14, fontWeight: '800', color: colors.text },
  clearFilterBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.surface },
  clearFilterText: { fontSize: 12, color: colors.textSecondary, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    width: '48.4%',
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cardImgWrap: { width: '100%', aspectRatio: 1.05, backgroundColor: colors.background, position: 'relative' },
  cardImg: { width: '100%', height: '100%' },
  cardImgPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  featuredBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#F59E0B',
  },
  featuredBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  cardBody: { padding: 10, gap: 3 },
  cardPrice: { fontSize: 15, fontWeight: '900', color: colors.price || colors.primary },
  cardTitle: { fontSize: 13, fontWeight: '700', color: colors.text },
  cardLoc: { fontSize: 11, color: colors.textMuted },
  catList: { gap: 10 },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  catThumb: { width: 48, height: 48, borderRadius: 12 },
  catThumbPlaceholder: { backgroundColor: `${colors.primary}15`, alignItems: 'center', justifyContent: 'center' },
  catName: { fontSize: 15, fontWeight: '800', color: colors.text },
  catCount: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  aboutCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 14,
  },
  aboutHeading: { fontSize: 16, fontWeight: '800', color: colors.text },
  aboutText: { fontSize: 13.5, lineHeight: 20, color: colors.textSecondary },
  aboutRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  aboutLabel: { fontSize: 11.5, color: colors.textMuted, fontWeight: '600' },
  aboutValue: { fontSize: 13.5, color: colors.text, fontWeight: '700', marginTop: 2 },
  contactBtns: { flexDirection: 'row', gap: 10, marginTop: 6 },
  contactBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 14,
  },
  chatBtn: { backgroundColor: colors.primary },
  chatBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  callBtn: { backgroundColor: `${colors.primary}16`, borderWidth: 1, borderColor: colors.primary },
  callBtnText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
});
