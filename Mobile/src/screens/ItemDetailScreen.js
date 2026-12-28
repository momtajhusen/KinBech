import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import {
  Alert,
  Dimensions,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView, ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import { useIsFocused } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import ZoomableImage from '../components/ZoomableImage';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import { useRequireLogin } from '../components/LoginPrompt';
import GroupBuyBanner from '../components/GroupBuyBanner';
import FlashDealBanner from '../components/FlashDealBanner';
import { INFO_COPY, ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { withCached } from '../services/swrCache';
import { DetailSkeleton } from '../components/SkeletonLoader';
import EmptyState from '../components/EmptyState';
import ProductCard from '../components/ProductCard';
import VariantPicker from '../components/VariantPicker';
import { useDisplayCurrency } from '../utils/currency';
import {
  cardPrice,
  categoryIcon,
  attachDistanceToCard,
  resolveListingCoords,
  resolveMediaUrl,
  toCardItem,
  toDetailItem,
} from '../utils/listing';
import { getDefaultVariantSelection } from '../utils/listingVariants';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';
import { rememberViewedListing } from '../utils/recentlyViewed';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const RELATED_GUTTER = 8;
const RELATED_CARD_WIDTH = (SCREEN_WIDTH - 32 - RELATED_GUTTER) / 2;
const THUMB_SIZE = 36;
const THUMB_GAP = 6;
const THUMB_PAD = 8;
const IMAGE_HEIGHT = 340;
const AUTO_SLIDE_MS = 2500;
const HERO_WIDTH = SCREEN_WIDTH - 32;

const RELATED_FILTERS = [
  { key: 'all', icon: 'apps-outline' },
  { key: 'nearest', icon: 'navigate-outline', sort: true },
  { key: 'cheapest', icon: 'trending-down-outline', sort: true },
  { key: 'cheaper', icon: 'pricetag-outline' },
  { key: 'new', icon: 'sparkles-outline' },
  { key: 'used', icon: 'refresh-outline' },
  { key: 'shop', icon: 'storefront-outline' },
  { key: 'individual', icon: 'person-outline' },
];

const amountOf = (card) => Number(card?.listing?.price) || 0;
const isNewCondition = (card) => /new/i.test(String(card?.listing?.condition || ''));

function filterRelated(cards, key, currentPrice) {
  switch (key) {
    case 'nearest':
      return cards.filter((card) => card.distanceKm != null).sort((a, b) => a.distanceKm - b.distanceKm);
    case 'cheapest':
      return cards.filter((card) => amountOf(card) > 0).sort((a, b) => amountOf(a) - amountOf(b));
    case 'cheaper':
      return currentPrice > 0 ? cards.filter((card) => amountOf(card) > 0 && amountOf(card) < currentPrice) : [];
    case 'new':
      return cards.filter(isNewCondition);
    case 'used':
      return cards.filter((card) => !isNewCondition(card));
    case 'shop':
      return cards.filter((card) => card.sellerType === 'shop');
    case 'individual':
      return cards.filter((card) => card.sellerType !== 'shop');
    default:
      return cards;
  }
}

function isVideoUri(uri) {
  const value = String(uri || '').toLowerCase();
  return (
    value.startsWith('video:') ||
    /\.(mp4|mov|m4v|webm|avi|3gp)(\?|$)/i.test(value) ||
    value.includes('/video')
  );
}

function collectMedia(listing, detail) {
  const items = [];
  const push = (uri, type) => {
    if (!uri || items.some((m) => m.uri === uri)) return;
    items.push({
      uri,
      type: type || (isVideoUri(uri) ? 'video' : 'image'),
    });
  };
  (detail?.photos || listing?.photos || []).forEach((photo) => {
    if (typeof photo === 'string') push(photo);
    else if (photo?.uri) push(photo.uri, photo.type);
  });
  (listing?.videos || []).forEach((video) => {
    const uri = typeof video === 'string' ? video : video?.uri;
    push(uri, 'video');
  });
  return items;
}

export default function ItemDetailScreen({ navigation, route }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const requireLogin = useRequireLogin();
  useDisplayCurrency();
  const { isSaved, toggle } = useWishlist();
  const [activeIndex, setActiveIndex] = useState(0);
  const [descOpen, setDescOpen] = useState(true);
  const [listing, setListing] = useState(route?.params?.item || null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerZoomed, setViewerZoomed] = useState(false);
  const [ptrReady, setPtrReady] = useState(false);
  const [variantSelection, setVariantSelection] = useState({});
  const [distanceLabel, setDistanceLabel] = useState(null);
  const [relatedItems, setRelatedItems] = useState([]);
  const [relatedFilter, setRelatedFilter] = useState('all');
  const pagerRef = useRef(null);
  const thumbsRef = useRef(null);
  const photoCountRef = useRef(0);
  const thumbStripWidthRef = useRef(0);
  const [autoPaused, setAutoPaused] = useState(false);
  const isFocused = useIsFocused();
  const viewerRef = useRef(null);
  const viewerThumbsRef = useRef(null);
  const viewerThumbWidthRef = useRef(0);
  const listingId = route?.params?.listingId || listing?.id || listing?._id;
  const searchQuery = route?.params?.searchQuery || '';

  const [loadFailed, setLoadFailed] = useState(false);

  const loadListing = useCallback(async () => {
    if (!listingId) {
      setLoadFailed(true);
      return;
    }
    const showCached = ({ data }) => {
      if (data?.listing) setListing((current) => current || data.listing);
    };
    const { data, error } = await withCached(showCached, () => api.getListing(listingId));
    if (error) {
      console.error('Failed to load listing:', error);
      setLoadFailed(true);
    } else if (data?.listing) {
      setLoadFailed(false);
      setListing(data.listing);
      rememberViewedListing(data.listing);
      if (data.listing.hasVariants) {
        setVariantSelection(getDefaultVariantSelection(data.listing));
      }
    }
  }, [listingId]);

  const { refreshing, onRefresh } = usePullRefresh(loadListing);

  useEffect(() => {
    const t = setTimeout(() => setPtrReady(true), 600);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    loadListing();
  }, [loadListing]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted' || cancelled) return;
        let point = await Location.getLastKnownPositionAsync();
        if (!point?.coords) {
          point = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
        }
        if (cancelled || !point?.coords) return;
        const measured = attachDistanceToCard(
          { listing },
          { lat: point.coords.latitude, lng: point.coords.longitude },
        );
        if (!cancelled) setDistanceLabel(measured?.distanceLabel || null);
      } catch {
        if (!cancelled) setDistanceLabel(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [listing]);

  useEffect(() => {
    const title = listing?.title;
    setRelatedFilter('all');
    if (!title || !listingId) {
      setRelatedItems([]);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      let coords = null;
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status === 'granted') {
          const point = await Location.getLastKnownPositionAsync();
          if (point?.coords) {
            coords = { lat: point.coords.latitude, lng: point.coords.longitude };
          }
        }
      } catch {
        coords = null;
      }
      const { data, error } = await api.getRelatedListings({
        title,
        exclude: listingId,
        category: listing?.category || '',
        q: searchQuery,
        limit: 20,
      });
      if (cancelled || error || !data?.listings) return;
      const cards = data.listings
        .map(toCardItem)
        .filter((card) => card && String(card.id) !== String(listingId))
        .map((card) => (coords ? attachDistanceToCard(card, coords) : card));
      if (!cancelled) setRelatedItems(cards);
    })();
    return () => {
      cancelled = true;
    };
  }, [listing?.title, listing?.category, listingId, searchQuery]);

  useEffect(() => {
    if (photoCountRef.current < 2) return;
    const step = THUMB_SIZE + THUMB_GAP;
    const stripWidth = thumbStripWidthRef.current || HERO_WIDTH - 32;
    const x = Math.max(0, THUMB_PAD + activeIndex * step - (stripWidth - THUMB_SIZE) / 2);
    thumbsRef.current?.scrollTo({ x, animated: true });
    const viewerWidth = viewerThumbWidthRef.current || SCREEN_WIDTH - 32;
    const viewerX = Math.max(0, THUMB_PAD + activeIndex * step - (viewerWidth - THUMB_SIZE) / 2);
    viewerThumbsRef.current?.scrollTo({ x: viewerX, animated: true });
  }, [activeIndex]);

  useEffect(() => {
    const count = photoCountRef.current;
    if (!listing || count < 2 || autoPaused || viewerOpen || !isFocused) return undefined;
    const timer = setTimeout(() => {
      const next = (activeIndex + 1) % count;
      setActiveIndex(next);
      pagerRef.current?.scrollTo({ x: next * HERO_WIDTH, animated: true });
    }, AUTO_SLIDE_MS);
    return () => clearTimeout(timer);
  }, [activeIndex, autoPaused, viewerOpen, isFocused, listing]);

  if (!listing && !loadFailed) {
    return (
      <View style={styles.root}>
        <ThemeStatusBar variant="header" />
        <DetailSkeleton topInset={insets.top} onBack={() => navigation.goBack()} />
      </View>
    );
  }

  if (!listing) {
    return (
      <View style={styles.root}>
        <ThemeStatusBar variant="header" />
        <EmptyState
          compact
          icon="cube-outline"
          title={t('item.notFoundTitle')}
          body={t('item.notFoundBody')}
          buttonLabel={t('common.goBack')}
          onButtonPress={() => navigation.goBack()}
        />
      </View>
    );
  }

  const item = toDetailItem(listing) || {
    title: t('item.fallbackTitle'),
    price: '',
    condition: 'Good',
    location: '',
    posted: '',
    seller: t('item.fallbackSeller'),
    rating: '',
    description: '',
    mapAddress: '',
    photos: [],
    listing: null,
  };

  const sellerPhone = String(item.sellerData?.phone || '').trim();
  const shopPhone = String(listing.shopId?.phone || '').trim();
  const signals = item.sellerData?.signals;
  const sellerTrustLine = signals
    ? [
        signals.badge,
        signals.replyText,
        signals.dealsCompleted ? t('item.dealCount', { count: signals.dealsCompleted }) : '',
        signals.reviewCount ? `★ ${Number(signals.ratingAverage).toFixed(1)} (${signals.reviewCount})` : '',
      ].filter(Boolean).join(' · ')
    : '';
  const stockLine = { low_stock: t('item.lowStock'), out_of_stock: t('item.outOfStock') }[listing.stockState] || '';
  const shopOpenLine = listing.shopId?.openNow === true ? t('item.openNow') : listing.shopId?.openNow === false ? t('item.closedNow') : '';
  const shopTrustLine = [shopOpenLine, stockLine].filter(Boolean).join(' · ');

  const handleOpenMap = async () => {
    const coords = resolveListingCoords(listing);
    const query = coords
      ? `${coords.lat},${coords.lng}`
      : String(listing.location || item.mapAddress || '').trim();
    if (!query) {
      Alert.alert(t('item.noLocationTitle'), t('item.noLocationBody'));
      return;
    }
    try {
      await Linking.openURL(
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
      );
    } catch {
      Alert.alert(t('item.mapFailedTitle'), t('item.mapFailedBody'));
    }
  };

  const media = collectMedia(listing, item);
  const resolvedPhotos = media.length
    ? media.map((entry) => ({
        ...entry,
        icon: categoryIcon(listing?.category),
      }))
    : [{ icon: categoryIcon(listing?.category), bg: colors.photoDark1, type: 'image' }];
  const hasThumbs = resolvedPhotos.length > 1;
  const heroWidth = HERO_WIDTH;
  photoCountRef.current = resolvedPhotos.length;

  const selectMedia = (index) => {
    setActiveIndex(index);
    pagerRef.current?.scrollTo({ x: index * heroWidth, animated: true });
  };

  const onPagerEnd = (event) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.max(
      0,
      Math.min(Math.round(offsetX / heroWidth), resolvedPhotos.length - 1),
    );
    if (index !== activeIndex) setActiveIndex(index);
  };

  const onViewerEnd = (event) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.max(
      0,
      Math.min(Math.round(offsetX / SCREEN_WIDTH), resolvedPhotos.length - 1),
    );
    if (index !== activeIndex) setActiveIndex(index);
  };

  const showMedia = (index) => {
    setViewerZoomed(false);
    setActiveIndex(index);
    viewerRef.current?.scrollTo({ x: index * SCREEN_WIDTH, animated: true });
  };

  const renderThumb = (photo, index, onSelect) => (
    <Pressable
      key={`${photo.uri || 'empty'}-${index}`}
      onPress={() => onSelect(index)}
      style={[styles.thumb, index === activeIndex && styles.thumbActive]}
    >
      {photo.uri && photo.type !== 'video' ? (
        <Image source={{ uri: photo.uri }} style={styles.thumbImage} />
      ) : (
        <View style={[styles.thumbFallback, { backgroundColor: photo.bg || colors.photoDark1 }]}>
          <Icon
            name={photo.type === 'video' ? 'videocam' : photo.icon || 'cube-outline'}
            size={12}
            color="#fff"
          />
        </View>
      )}
      {photo.type === 'video' ? (
        <View style={styles.thumbPlay}>
          <Icon name="play" size={8} color="#fff" />
        </View>
      ) : null}
    </Pressable>
  );

  const closeViewer = () => {
    setViewerOpen(false);
    setViewerZoomed(false);
    requestAnimationFrame(() => {
      pagerRef.current?.scrollTo({ x: activeIndex * heroWidth, animated: false });
    });
  };

  const startChat = () => requireLogin('chat', async () => {
    const sellerId = item.sellerId;
    if (!sellerId) {
      navigation.navigate(ROUTES.CHAT, { name: item.seller });
      return;
    }
    if (user?.id && String(user.id) === String(sellerId)) {
      Alert.alert(t('item.ownListingTitle'), t('item.ownListingBody'));
      return;
    }
    const { data, error } = await api.createChat({
      listingId,
      userId: sellerId,
    });
    if (error) {
      Alert.alert(t('item.chatFailedTitle'), error);
      return;
    }
    navigation.navigate(ROUTES.CHAT, {
      chatId: data.chat.id,
      name: data.chat.otherUser?.shop?.name || data.chat.otherUser?.name || item.seller,
      listing: listing,
      otherUserId: data.chat.otherUser?.id || sellerId,
      image: resolveMediaUrl(data.chat.otherUser?.shop?.logo || data.chat.otherUser?.avatarUrl || ''),
    });
  });

  const openSellerPage = () => {
    if (listing.sellerType === 'shop' && listing.shopId) {
      navigation.navigate(ROUTES.SHOP_PROFILE, { shopId: listing.shopId._id || listing.shopId.id || listing.shopId });
    } else {
      navigation.navigate(ROUTES.SELLER_PROFILE, { seller: item.sellerData });
    }
  };

  const currentPrice = Number(listing.price) || 0;
  // A chip shows only when it changes the list: sorts need two items, filters a real subset.
  const relatedChips = RELATED_FILTERS.map((filter) => ({
    ...filter,
    count: filterRelated(relatedItems, filter.key, currentPrice).length,
  })).filter((chip) =>
    chip.key === 'all' || (chip.sort ? chip.count >= 2 : chip.count > 0 && chip.count < relatedItems.length)
  );
  const activeRelatedFilter = relatedChips.some((chip) => chip.key === relatedFilter) ? relatedFilter : 'all';
  const shownRelated = filterRelated([...relatedItems], activeRelatedFilter, currentPrice);

  const openRelated = (card) =>
    navigation.push(ROUTES.ITEM_DETAIL, {
      listingId: card.id,
      item: card.listing || card,
      sharedId: card.id,
      searchQuery,
    });

  const renderContactActions = () => (
    <View style={styles.priceActions}>
      <Pressable style={styles.viewMapBtn} onPress={() => requireLogin('map', handleOpenMap)}>
        <Icon name="map-outline" size={14} color={colors.link} />
        <Text style={styles.viewMapText}>{t('item.viewMap')}</Text>
      </Pressable>
      <Pressable
        style={styles.chatBtnWrap}
        onPress={startChat}
      >
        <LinearGradient
          colors={colors.gradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.chatBtn}
        >
          <Icon name="chatbubble-ellipses" size={15} color={colors.onGradient} />
          <Text style={styles.chatText}>{t('item.chatNow')}</Text>
        </LinearGradient>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top }}
        refreshControl={ptrReady ? refreshControl(colors, refreshing, onRefresh) : undefined}
      >
        <View style={styles.imageWrap}>
          <View style={styles.heroArea}>
            <ScrollView
              ref={pagerRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScrollBeginDrag={() => setAutoPaused(true)}
              onMomentumScrollEnd={(event) => {
                onPagerEnd(event);
                setAutoPaused(false);
              }}
              style={styles.heroPager}
            >
              {resolvedPhotos.map((photo, index) => (
                <Pressable
                  key={`hero-${photo.uri || 'empty'}-${index}`}
                  style={[styles.heroPress, { width: heroWidth }]}
                  onPress={() => setViewerOpen(true)}
                >
                  {photo.uri && photo.type !== 'video' ? (
                    <Image
                      source={{ uri: photo.uri }}
                      style={styles.heroImage}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={[styles.heroFallback, { backgroundColor: photo.bg || colors.photoDark1 }]}>
                      <Icon
                        name={photo.type === 'video' ? 'videocam' : photo.icon || 'cube-outline'}
                        size={64}
                        color="rgba(255,255,255,0.9)"
                      />
                      {photo.type === 'video' ? (
                        <Text style={styles.heroHint}>{t('item.tapToViewVideo')}</Text>
                      ) : null}
                    </View>
                  )}
                  {photo.type === 'video' && photo.uri ? (
                    <View style={styles.heroPlay} pointerEvents="none">
                      <View style={styles.heroPlayBtn}>
                        <Icon name="play" size={22} color="#fff" />
                      </View>
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.imageActions} pointerEvents="box-none">
              <Pressable style={styles.headerBtn} onPress={() => navigation.goBack()} hitSlop={10}>
                <Icon name="chevron-back" size={22} color="#fff" />
              </Pressable>
              <View style={styles.headerActions}>
                {listing?.sellerType === 'shop' && listingId ? (
                  <Pressable
                    style={styles.headerBtn}
                    onPress={async () => {
                      const { data, error } = await api.getListingShareLink(listingId);
                      if (error || !data?.url) {
                        Alert.alert(t('item.shareFailed'), error || t('item.shareFailed'));
                        return;
                      }
                      try {
                        await Share.share({
                          message: `${listing.title || t('item.fallbackTitle')}\n${data.url}`,
                          url: data.url,
                          title: listing.title || t('item.fallbackTitle'),
                        });
                      } catch {
                        /* dismissed */
                      }
                    }}
                    hitSlop={10}
                    accessibilityLabel={t('item.share')}
                  >
                    <Icon name="share-social-outline" size={18} color="#fff" />
                  </Pressable>
                ) : null}
                <Pressable
                  style={styles.headerBtn}
                  onPress={() => listingId && toggle(listingId)}
                  hitSlop={10}
                >
                  <Icon
                    name={isSaved(listingId) ? 'heart' : 'heart-outline'}
                    size={20}
                    color={isSaved(listingId) ? colors.danger : '#fff'}
                  />
                </Pressable>
              </View>
            </View>

            {hasThumbs ? (
              <View style={styles.thumbOverlay} pointerEvents="box-none">
                <ScrollView
                  ref={thumbsRef}
                  horizontal
                  nestedScrollEnabled
                  showsHorizontalScrollIndicator={false}
                  style={styles.thumbStrip}
                  contentContainerStyle={styles.thumbStripContent}
                  onLayout={(event) => {
                    thumbStripWidthRef.current = event.nativeEvent.layout.width;
                  }}
                  onScrollBeginDrag={() => setAutoPaused(true)}
                  onMomentumScrollEnd={() => setAutoPaused(false)}
                >
                  {resolvedPhotos.map((photo, index) => renderThumb(photo, index, selectMedia))}
                </ScrollView>
                <View style={styles.counterPill}>
                  <Text style={styles.counterText}>
                    {Math.min(activeIndex + 1, resolvedPhotos.length)} / {resolvedPhotos.length}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.content}>
          <View
            style={styles.titleRow}

          >
            <Text style={styles.title}>{item.title}</Text>
            <View style={styles.conditionPill}>
              <Text style={styles.conditionText}>{item.condition}</Text>
            </View>
          </View>

          {!listing.hasVariants ? (
            <View style={styles.priceRow}>
              <Text style={styles.price} numberOfLines={1}>
                {cardPrice(item)}
              </Text>
              {renderContactActions()}
            </View>
          ) : null}

          {listing.hasVariants ? (
            <VariantPicker
              listing={listing}
              selection={variantSelection}
              onChangeSelection={setVariantSelection}
              colors={colors}
              styles={styles}
              trailing={renderContactActions()}
            />
          ) : null}

          <FlashDealBanner
            listing={listing}
            navigation={navigation}
            isOwner={Boolean(user?.id && item.sellerId && String(user.id) === String(item.sellerId))}
          />

          <View style={styles.metaRow}>
            <View style={styles.metaPlace}>
              <Icon name="location" size={15} color={colors.icon} />
              <Text style={styles.metaText} numberOfLines={1}>
                {String(item.location || '').split(',')[0].trim() || t('item.fallbackLocation')}
              </Text>
              {distanceLabel ? (
                <Text style={styles.metaDistance}>{distanceLabel}</Text>
              ) : null}
            </View>
            <Text style={styles.metaTime}>{item.posted}</Text>
          </View>

          <View>
            {/* Individual Seller Card */}
            {listing.sellerType === 'individual' && (
              <Pressable
                style={styles.sellerCard}
                onPress={() => navigation.navigate(ROUTES.SELLER_PROFILE, { seller: item.sellerData })}
                accessibilityRole="button"
                accessibilityLabel={t('item.viewProfile')}
              >
                <View style={styles.sellerAvatar}>
                  {item.sellerData?.avatarUrl ? (
                    <Image source={{ uri: item.sellerData.avatarUrl }} style={styles.sellerAvatarImage} />
                  ) : (
                    <Icon name="person" size={18} color={colors.onGradient} />
                  )}
                </View>
                <View style={styles.sellerInfo}>
                  <View style={styles.sellerNameRow}>
                    <Text style={styles.sellerName} numberOfLines={1}>{item.seller}</Text>
                    <View style={styles.shopTag}>
                      <Text style={styles.shopTagText}>{t('item.individual')}</Text>
                    </View>
                  </View>
                  {sellerTrustLine ? (
                    <Text style={styles.sellerTrustText} numberOfLines={1}>{sellerTrustLine}</Text>
                  ) : sellerPhone ? (
                    <View style={styles.sellerMetaRow}>
                      <Icon name="call" size={12} color={colors.success} />
                      <Text style={styles.sellerMetaText} numberOfLines={1}>
                        {sellerPhone}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View style={styles.profileBtn}>
                  <Icon name="person-outline" size={14} color={colors.link} />
                  <Text style={styles.viewProfile} numberOfLines={1}>{t('item.profileShort')}</Text>
                  <Icon name="chevron-forward" size={13} color={colors.link} />
                </View>
              </Pressable>
            )}

            {/* Shop Seller Card */}
            {listing.sellerType === 'shop' && listing.shopId && (
              <Pressable
                style={styles.shopCard}
                onPress={() => navigation.navigate(ROUTES.SHOP_PROFILE, { shopId: listing.shopId._id || listing.shopId.id || listing.shopId })}
                accessibilityRole="button"
                accessibilityLabel={t('item.viewStore')}
              >
                <View style={styles.shopLogo}>
                  {listing.shopId?.logo ? (
                    <Image source={{ uri: resolveMediaUrl(listing.shopId.logo) }} style={styles.sellerAvatarImage} />
                  ) : (
                    <Icon name="storefront" size={18} color={colors.icon} />
                  )}
                </View>
                <View style={styles.sellerInfo}>
                  <View style={styles.sellerNameRow}>
                    <Text style={styles.sellerName} numberOfLines={1}>{listing.shopId?.name || t('item.fallbackShop')}</Text>
                    <View style={styles.shopTag}>
                      <Text style={styles.shopTagText}>{t('item.store')}</Text>
                    </View>
                  </View>
                  {shopTrustLine ? (
                    <Text style={[styles.sellerTrustText, listing.stockState === 'out_of_stock' && { color: colors.deleteRed }]} numberOfLines={1}>
                      {shopTrustLine}
                    </Text>
                  ) : listing.shopId?.tagline ? (
                    <Text style={styles.shopTagline} numberOfLines={1}>
                      {listing.shopId.tagline}
                    </Text>
                  ) : shopPhone ? (
                    <View style={styles.sellerMetaRow}>
                      <Icon name="call" size={12} color={colors.success} />
                      <Text style={styles.sellerMetaText} numberOfLines={1}>
                        {shopPhone}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View style={styles.profileBtn}>
                  <Icon name="storefront-outline" size={14} color={colors.link} />
                  <Text style={styles.viewProfile} numberOfLines={1}>{t('item.storeShort')}</Text>
                  <Icon name="chevron-forward" size={13} color={colors.link} />
                </View>
              </Pressable>
            )}

            {/* Fallback for old listings without sellerType */}
            {!listing.sellerType && (
              <Pressable
                style={styles.sellerCard}
                onPress={() => navigation.navigate(ROUTES.SELLER_PROFILE, { seller: item.sellerData })}
                accessibilityRole="button"
                accessibilityLabel={t('item.viewProfile')}
              >
                <View style={styles.sellerAvatar}>
                  {item.sellerData?.avatarUrl ? (
                    <Image source={{ uri: item.sellerData.avatarUrl }} style={styles.sellerAvatarImage} />
                  ) : (
                    <Icon name="person" size={18} color={colors.onGradient} />
                  )}
                </View>
                <View style={styles.sellerInfo}>
                  <View style={styles.sellerNameRow}>
                    <Text style={styles.sellerName} numberOfLines={1}>{item.seller}</Text>
                    <View style={styles.shopTag}>
                      <Text style={styles.shopTagText}>{t('item.individual')}</Text>
                    </View>
                  </View>
                  {sellerTrustLine ? (
                    <Text style={styles.sellerTrustText} numberOfLines={1}>{sellerTrustLine}</Text>
                  ) : sellerPhone ? (
                    <View style={styles.sellerMetaRow}>
                      <Icon name="call" size={12} color={colors.success} />
                      <Text style={styles.sellerMetaText} numberOfLines={1}>
                        {sellerPhone}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View style={styles.profileBtn}>
                  <Icon name="person-outline" size={14} color={colors.link} />
                  <Text style={styles.viewProfile} numberOfLines={1}>{t('item.profileShort')}</Text>
                  <Icon name="chevron-forward" size={13} color={colors.link} />
                </View>
              </Pressable>
            )}
            <GroupBuyBanner
              listing={listing}
              navigation={navigation}
              isOwner={Boolean(user?.id && item.sellerId && String(user.id) === String(item.sellerId))}
              sibling={
                listing.seller?._id || listing.seller?.id || listing.seller || item.sellerData?._id || item.sellerData?.id ? (
                  <Pressable
                    style={styles.visitShopBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t('showroom.visitShop')}
                    onPress={() =>
                      navigation.navigate(ROUTES.SHOWROOM, {
                        sellerId:
                          listing.seller?._id ||
                          listing.seller?.id ||
                          (typeof listing.seller === 'string' ? listing.seller : null) ||
                          item.sellerData?._id ||
                          item.sellerData?.id,
                      })
                    }
                  >
                    <View style={styles.visitShopIcon}>
                      <Icon name="storefront-outline" size={15} color={colors.primary} />
                    </View>
                    <Text style={styles.visitShopText} numberOfLines={1}>{t('showroom.visitShop')}</Text>
                    <Icon name="chevron-forward" size={14} color={colors.primary} />
                  </Pressable>
                ) : null
              }
            />
          </View>

          <View
            style={styles.divider}

          />

          <View

          >
            <Pressable style={styles.sectionHeaderRow} onPress={() => setDescOpen((v) => !v)}>
              <View style={styles.sectionHeaderLeft}>
                <Icon name="document-text-outline" size={18} color={colors.text} />
                <Text style={styles.sectionTitle}>{t('item.description')}</Text>
              </View>
              <Icon
                name={descOpen ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={colors.icon}
              />
            </Pressable>
            {descOpen && <Text style={styles.description}>{item.description}</Text>}
          </View>

          <View

          >
            <Pressable style={styles.safetyBanner} onPress={() => navigation.navigate(ROUTES.INFO, INFO_COPY.SafetyTips)}>
              <View style={styles.safetyIcon}>
                <Icon name="shield-checkmark" size={22} color={colors.onGradient} />
              </View>
              <View style={styles.safetyText}>
                <Text style={styles.safetyTitle}>{t('item.safetyTitle')}</Text>
                <Text style={styles.safetySubtitle}>
                  {t('item.safetyBody')}
                </Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.link} />
            </Pressable>
          </View>

          {relatedItems.length > 0 ? (
            <View style={styles.relatedSection}>
              <Text style={[styles.sectionTitle, styles.relatedTitle]}>{t('item.related')}</Text>
              {relatedChips.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.relatedChips}
                  contentContainerStyle={styles.relatedChipsContent}
                >
                  {relatedChips.map((chip) => {
                    const active = chip.key === activeRelatedFilter;
                    return (
                      <Pressable
                        key={chip.key}
                        onPress={() => setRelatedFilter(chip.key)}
                        style={[styles.relatedChip, active && styles.relatedChipActive]}
                      >
                        <Icon name={chip.icon} size={14} color={active ? colors.onPrimary : colors.textSecondary} />
                        <Text style={[styles.relatedChipText, active && styles.relatedChipTextActive]}>{t(`item.filters.${chip.key}`)}</Text>
                        {!chip.sort && chip.key !== 'all' ? (
                          <Text style={[styles.relatedChipCount, active && styles.relatedChipTextActive]}>{chip.count}</Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}
              <View style={styles.relatedGrid}>
                {shownRelated.map((card) => (
                  <ProductCard
                    key={card.id}
                    {...card}
                    compact
                    width={RELATED_CARD_WIDTH}
                    sharedId={card.id}
                    onPress={() => openRelated(card)}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <Modal
        visible={viewerOpen}
        animationType="fade"
        onRequestClose={closeViewer}
        onShow={() => {
          viewerRef.current?.scrollTo({ x: activeIndex * SCREEN_WIDTH, animated: false });
          const width = viewerThumbWidthRef.current || SCREEN_WIDTH - 32;
          const x = Math.max(0, THUMB_PAD + activeIndex * (THUMB_SIZE + THUMB_GAP) - (width - THUMB_SIZE) / 2);
          viewerThumbsRef.current?.scrollTo({ x, animated: false });
        }}
      >
        <GestureHandlerRootView style={styles.viewer}>
          <Pressable style={[styles.viewerClose, { top: insets.top + 8 }]} onPress={closeViewer}>
            <Icon name="close" size={24} color="#fff" />
          </Pressable>
          <GestureScrollView
            ref={viewerRef}
            horizontal
            pagingEnabled
            scrollEnabled={!viewerZoomed}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onViewerEnd}
            style={styles.viewerBody}
          >
            {resolvedPhotos.map((photo, index) =>
              photo.uri && photo.type !== 'video' ? (
                <View key={`viewer-${photo.uri}-${index}`} style={styles.viewerSlide}>
                  <ZoomableImage
                    uri={photo.uri}
                    style={styles.viewerImage}
                    active={index === activeIndex}
                    zoomed={viewerZoomed && index === activeIndex}
                    onZoomChange={setViewerZoomed}
                    onTap={closeViewer}
                  />
                </View>
              ) : (
                <Pressable
                  key={`viewer-${photo.uri || 'empty'}-${index}`}
                  style={styles.viewerSlide}
                  onPress={closeViewer}
                >
                  <View style={styles.viewerFallback}>
                    <Icon
                      name={photo.type === 'video' ? 'videocam' : 'image-outline'}
                      size={64}
                      color="#fff"
                    />
                    <Text style={styles.heroHint}>
                      {photo.type === 'video' ? t('item.videoPreview') : t('item.noPreview')}
                    </Text>
                  </View>
                </Pressable>
              )
            )}
          </GestureScrollView>
          <View style={[styles.viewerBar, { paddingBottom: insets.bottom + 16 }]}>
            {hasThumbs ? (
              <ScrollView
                ref={viewerThumbsRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.viewerThumbStrip}
                contentContainerStyle={styles.thumbStripContent}
                onLayout={(event) => {
                  viewerThumbWidthRef.current = event.nativeEvent.layout.width;
                }}
              >
                {resolvedPhotos.map((photo, index) => renderThumb(photo, index, showMedia))}
              </ScrollView>
            ) : null}
            <View style={styles.viewerNavRow}>
              <Pressable
                style={styles.viewerNav}
                onPress={() => showMedia(activeIndex === 0 ? resolvedPhotos.length - 1 : activeIndex - 1)}
              >
                <Icon name="chevron-back" size={22} color="#fff" />
              </Pressable>
              <View style={[styles.counterPill, styles.viewerCounter]}>
                <Text style={styles.counterText}>
                  {Math.min(activeIndex + 1, resolvedPhotos.length)} / {resolvedPhotos.length}
                </Text>
              </View>
              <Pressable
                style={styles.viewerNav}
                onPress={() => showMedia((activeIndex + 1) % resolvedPhotos.length)}
              >
                <Icon name="chevron-forward" size={22} color="#fff" />
              </Pressable>
            </View>
          </View>
        </GestureHandlerRootView>
      </Modal>
    </View>
  );
}

const createStyles = (colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  imageActions: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    zIndex: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  imageWrap: {
    height: IMAGE_HEIGHT,
    backgroundColor: colors.surface,
    borderRadius: 16,
    overflow: 'hidden',
    marginHorizontal: 16,
  },
  thumbOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 8,
    alignItems: 'center',
    zIndex: 2,
  },
  thumbStrip: {
    flexGrow: 0,
    maxWidth: HERO_WIDTH - 32,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  thumbStripContent: {
    alignItems: 'center',
    gap: THUMB_GAP,
    paddingHorizontal: THUMB_PAD,
    paddingVertical: 6,
  },
  heroArea: {
    flex: 1,
    position: 'relative',
    backgroundColor: colors.photoDark1,
  },
  heroPager: {
    flex: 1,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.iconBackground,
  },
  thumbActive: {
    borderColor: colors.primary,
    transform: [{ scale: 1.08 }],
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbPlay: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroPress: {
    width: '100%',
    height: '100%',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  heroHint: {
    marginTop: 8,
    color: 'rgba(255,255,255,0.85)',
    fontWeight: '700',
    fontSize: 13,
  },
  heroPlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroPlayBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewer: {
    flex: 1,
    backgroundColor: '#000',
  },
  viewerClose: {
    position: 'absolute',
    right: 16,
    zIndex: 2,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerBody: {
    flex: 1,
  },
  viewerSlide: {
    width: SCREEN_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerImage: {
    width: SCREEN_WIDTH,
    height: '80%',
  },
  viewerFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerBar: {
    alignItems: 'center',
    gap: 10,
  },
  viewerThumbStrip: {
    flexGrow: 0,
    maxWidth: SCREEN_WIDTH - 32,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  viewerCounter: {
    marginTop: 0,
  },
  viewerNavRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  viewerNav: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterPill: {
    marginTop: 6,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  counterText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.onPrimary,
  },
  content: {
    padding: 16,
    paddingBottom: 28,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    lineHeight: 24,
  },
  conditionPill: {
    backgroundColor: colors.conditionColor,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  conditionText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.onPrimary,
  },
  priceRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  price: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: colors.price,
  },
  priceActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 8,
  },
  variantPickerWrap: {
    marginTop: 12,
    gap: 12,
  },
  variantPickerGroup: {
    gap: 8,
  },
  variantPickerLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  variantPickerOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  variantPickerChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  variantPickerChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft || `${colors.primary}18`,
  },
  variantPickerChipDisabled: {
    opacity: 0.45,
  },
  variantPickerChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  variantPickerChipTextActive: {
    color: colors.primary,
  },
  variantPickerChipTextDisabled: {
    textDecorationLine: 'line-through',
  },
  variantPickerSummary: {
    gap: 4,
  },
  variantPickerPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  variantPickerPrice: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: colors.price,
  },
  variantPickerStock: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  variantPickerSelected: {
    fontSize: 12,
    color: colors.textTertiary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    gap: 12,
  },
  metaText: {
    flexShrink: 1,
    fontSize: 13,
    color: colors.textSecondary,
  },
  metaPlace: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  viewMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.link,
  },
  viewMapText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.link,
  },
  metaTime: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  metaDistance: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  sellerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sellerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  sellerTrustText: {
    marginTop: 1,
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sellerAvatarImage: {
    width: '100%',
    height: '100%',
  },
  shopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 8,
  },
  shopTag: {
    flexShrink: 0,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
    backgroundColor: colors.primarySoft || `${colors.primary}18`,
  },
  shopTagText: {
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.3,
    color: colors.primary,
  },
  shopLogo: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.pastelGreen,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  shopTagline: {
    marginTop: 1,
    fontSize: 11,
    color: colors.textMuted,
  },
  sellerInfo: {
    flex: 1,
    minWidth: 0,
  },
  sellerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  sellerName: {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.text,
  },
  sellerRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  sellerRating: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  sellerReviewCount: {
    fontSize: 12,
    color: colors.textMuted,
  },
  sellerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  sellerMetaText: {
    flexShrink: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  profileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: `${colors.link}14`,
  },
  viewProfile: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '700',
    color: colors.link,
  },
  visitShopBtn: {
    flex: 1,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: `${colors.primary}14`,
    borderWidth: 1,
    borderColor: `${colors.primary}40`,
  },
  visitShopIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: `${colors.primary}18`,
  },
  visitShopText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  description: {
    marginTop: 10,
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 21,
  },
  relatedSection: {
    marginTop: 10,
  },
  relatedTitle: {
    marginBottom: 14,
  },
  relatedHint: {
    marginTop: 2,
    marginBottom: 12,
    fontSize: 13,
    color: colors.textSecondary,
  },
  relatedGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: RELATED_GUTTER,
  },
  relatedChips: {
    marginBottom: 14,
    marginHorizontal: -16,
  },
  relatedChipsContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  relatedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  relatedChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  relatedChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  relatedChipTextActive: {
    color: colors.onPrimary,
  },
  relatedChipCount: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textMuted,
  },
  safetyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    backgroundColor: colors.photoPlusBackground,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  safetyIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyText: {
    flex: 1,
  },
  safetyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.link,
  },
  safetySubtitle: {
    marginTop: 3,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  chatBtnWrap: {},
  chatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  chatText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.onPrimary,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  emptyIconWrap: {
    width: 100,
    height: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkle: {
    position: 'absolute',
    fontSize: 13,
    color: colors.primary,
    opacity: 0.5,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
    marginTop: 16,
  },
  emptySubtitle: {
    marginTop: 8,
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 24,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.link,
  },
  backBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.link,
  },
});
