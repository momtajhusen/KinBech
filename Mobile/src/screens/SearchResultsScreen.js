import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import EmptyState from '../components/EmptyState';
import { VoiceSearchToggle, useVoiceSearchBox } from '../components/VoiceHost';
import { ImageMatchBanner, ImageSearchButton } from '../components/ImageSearch';
import { QrScanButton } from '../components/QrScanButton';
import FilterBottomSheet from '../components/FilterBottomSheet';
import HighlightText from '../components/HighlightText';
import ProductCard, { compactCardLayout } from '../components/ProductCard';
import LazyList, { LazyScrollProvider, useLazyScroll } from '../components/LazyList';
import { INDIVIDUAL_GRADIENT } from '../components/SellerProfileCard';
import { ProductCardSkeleton } from '../components/SkeletonLoader';
import { openItemDetail, ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { recordSubmittedDemand } from '../utils/demandSearch';
import {
  attachDistanceToCard,
  attachDistanceToSeller,
  cardPrice,
  conditionLabel,
  formatDistanceLabel,
  formatPrice,
  resolveMediaUrl,
  thumbUrl,
  toCardItem,
} from '../utils/listing';
import { useDisplayCurrency } from '../utils/currency';
import {
  catalogFingerprint,
  getHomeListingsMemory,
  readSearchMemory,
  writeSearchMemory,
} from '../utils/homeListingsCache';
import { useCategories } from '../utils/categories';
import { isNearEnd } from '../utils/scroll';
import {
  clearRecentSearches,
  forgetSearch,
  loadRecentSearches,
  rememberSearch,
} from '../utils/recentSearches';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { useWishlist } from '../context/WishlistContext';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';

const GRID_PADDING = 16;
const GRID_GUTTER = 12;
const PRICE_DEFAULT_MIN = 5000;
const PRICE_DEFAULT_MAX = 100000;
const SELLER_PREVIEW = 8;
const SEARCH_PAUSE_MS = 450;
const MIN_SEARCH_CHARS = 2;

const SCOPES = [
  { key: 'all', labelKey: 'searchResultsScreen.scope.all' },
  { key: 'products', labelKey: 'searchResultsScreen.scope.products' },
  { key: 'sellers', labelKey: 'searchResultsScreen.scope.sellers' },
];

const VOICE_SORTS = { 'price-low': 'price-low', 'price-high': 'price-high', nearby: 'distance', newest: 'newest', popular: 'trending' };

const SORT_ORDER = [
  { key: 'relevance', labelKey: 'searchResultsScreen.sort.relevance', icon: 'sparkles-outline' },
  { key: 'recommended', labelKey: 'searchResultsScreen.sort.recommended', icon: 'heart-outline' },
  { key: 'distance', labelKey: 'searchResultsScreen.sort.distance', icon: 'navigate-outline' },
  { key: 'newest', labelKey: 'searchResultsScreen.sort.newest', icon: 'time-outline' },
  { key: 'trending', labelKey: 'searchResultsScreen.sort.trending', icon: 'flame-outline' },
  { key: 'price-low', labelKey: 'searchResultsScreen.sort.priceLow', icon: 'trending-up-outline' },
  { key: 'price-high', labelKey: 'searchResultsScreen.sort.priceHigh', icon: 'trending-down-outline' },
];

// The selected-sort value FilterBottomSheet expects back; it is matched, not shown.
const SHEET_SORT_LABELS = {
  distance: 'Nearest First',
  relevance: 'Most Relevant',
  recommended: 'For You',
  newest: 'Newest First',
  trending: 'Trending',
  'price-low': 'Price: Low to High',
  'price-high': 'Price: High to Low',
};

function cleanPrice(value, fallback) {
  const n = Number(value);
  if (value == null || value === '' || !Number.isFinite(n) || n === fallback) return null;
  return n;
}

function priceLabel(min, max) {
  if (min != null && max != null) return `${formatPrice(min)} – ${formatPrice(max, { approx: false })}`;
  if (min != null) return i18n.t('searchResultsScreen.priceFrom', { price: formatPrice(min) });
  return i18n.t('searchResultsScreen.priceUpTo', { price: formatPrice(max) });
}

export default function SearchResultsScreen({ navigation, route }) {
  const lazyScroll = useLazyScroll();
  useDisplayCurrency();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = (windowWidth - GRID_PADDING * 2 - GRID_GUTTER) / 2;
  const storeCardWidth = Math.min(320, Math.round(windowWidth * 0.8));
  const productCategories = useCategories('product');
  const params = route?.params || {};
  const initialQuery = String(params.query || '').trim();
  const spokenQuery = String(route?.params?.query || '').trim();
  const presetTitle = params.title ? String(params.title) : '';
  const presetSubtitle = params.subtitle ? String(params.subtitle) : '';

  const inputRef = useRef(null);
  const sortTouchedRef = useRef(Boolean(params.sort));
  const layoutTouchedRef = useRef(false);
  const listingsFpRef = useRef('');
  const searchAbortRef = useRef(null);
  const loadResultsRef = useRef(null);
  const hasListingsRef = useRef(false);
  const userCoordsRef = useRef({ lat: null, lng: null });
  // Live voice words are not searched; the AI's cleaned-up search follows a moment later.
  const voiceTypingRef = useRef(false);

  const [searchText, setSearchText] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [browseAll] = useState(Boolean(params.browse));
  const [featuredOnly] = useState(Boolean(params.featured));
  const [inputFocused, setInputFocused] = useState(false);
  const [sortKey, setSortKey] = useState(params.sort || (initialQuery ? 'relevance' : 'distance'));
  const [layout, setLayout] = useState('grid');
  const [scope, setScope] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const { isSaved, toggle } = useWishlist();
  const [recent, setRecent] = useState([]);

  const [filters, setFilters] = useState(() => ({
    category: params.category,
    condition: params.condition,
    priceMin: cleanPrice(params.priceMin ?? params.minPrice, PRICE_DEFAULT_MIN),
    priceMax: cleanPrice(params.priceMax ?? params.maxPrice, PRICE_DEFAULT_MAX),
    radiusKm: params.radiusKm ?? null,
  }));

  const [listings, setListings] = useState([]);
  const [sellers, setSellers] = useState([]);
  const [sellerPaging, setSellerPaging] = useState(null);
  const [loadingMoreSellers, setLoadingMoreSellers] = useState(false);
  const sellerPagingRef = useRef(null);
  sellerPagingRef.current = sellerPaging;
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalResults, setTotalResults] = useState(0);
  const [matchMode, setMatchMode] = useState('all');
  const [userCoords, setUserCoords] = useState({ lat: null, lng: null });
  userCoordsRef.current = userCoords;
  const [voiceAlt, setVoiceAlt] = useState(null);
  // Photo search results replace the list until the search, filters or sort change.
  const [imageSearch, setImageSearch] = useState(null);
  const imageOpenRef = useRef(null);
  const imageActiveRef = useRef(false);
  imageActiveRef.current = Boolean(imageSearch);
  const [hasLocationPerm, setHasLocationPerm] = useState(true);

  const categoryActive = Boolean(filters.category && filters.category !== 'All' && filters.category !== 'More');
  const conditionActive = Boolean(filters.condition && filters.condition !== 'All');
  const distanceActive = filters.radiusKm != null && Number(filters.radiusKm) > 0;
  const priceActive = filters.priceMin != null || filters.priceMax != null;
  const activeFilterCount = [categoryActive, conditionActive, distanceActive, priceActive].filter(Boolean).length;

  const trimmedText = searchText.trim();
  const hasContext = Boolean(query) || activeFilterCount > 0 || browseAll || Boolean(imageSearch);
  const showDiscovery = !trimmedText && (!hasContext || inputFocused);
  const showResults = !showDiscovery;

  useEffect(() => {
    loadRecentSearches().then(setRecent);
  }, []);

  const spokenAppliedRef = useRef('');
  useEffect(() => {
    if (!spokenQuery || spokenQuery === spokenAppliedRef.current) return;
    spokenAppliedRef.current = spokenQuery;
    setSearchText(spokenQuery);
    setQuery(spokenQuery);
  }, [spokenQuery]);

  useEffect(() => {
    if (initialQuery || params.category || params.browse) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (!active) return;
        if (status !== 'granted') {
          setHasLocationPerm(false);
          return;
        }
        setHasLocationPerm(true);
        const loc = await Location.getLastKnownPositionAsync().catch(() => null)
          || await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          }).catch(() => null);
        if (active && loc?.coords) {
          setUserCoords({ lat: loc.coords.latitude, lng: loc.coords.longitude });
        }
      } catch {
        if (active) setHasLocationPerm(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const clean = trimmedText.replace(/\s+/g, ' ').trim();
    if (clean === query || voiceTypingRef.current) return undefined;
    if (clean.length > 0 && clean.length < MIN_SEARCH_CHARS) return undefined;
    const timer = setTimeout(() => {
      setQuery(clean);
      setScope('all');
      if (!sortTouchedRef.current) setSortKey(clean ? 'relevance' : 'distance');
    }, clean ? SEARCH_PAUSE_MS : 0);
    return () => clearTimeout(timer);
  }, [trimmedText, query]);

  const queryParams = useMemo(() => {
    const next = { sort: sortKey };
    if (query) next.q = query;
    if (query && voiceAlt?.q === query) next.alt = voiceAlt.alt;
    if (categoryActive) next.category = filters.category;
    if (conditionActive) next.condition = filters.condition;
    if (filters.priceMin != null) next.minPrice = Number(filters.priceMin);
    if (filters.priceMax != null) next.maxPrice = Number(filters.priceMax);
    if (distanceActive) next.radius = Number(filters.radiusKm);
    if (featuredOnly && !query) next.featured = 1;
    return next;
  }, [query, voiceAlt, filters, sortKey, categoryActive, conditionActive, distanceActive, featuredOnly]);

  const loadResults = useCallback(async ({ silent = false, pageToLoad = 1, append = false } = {}) => {
    let controller = null;
    if (!append) {
      searchAbortRef.current?.abort();
      controller = new AbortController();
      searchAbortRef.current = controller;
    }
    const requestOptions = controller ? { signal: controller.signal } : {};
    const coords = userCoordsRef.current;
    const requestParams = { ...queryParams, page: pageToLoad, limit: 20 };
    if (coords.lat != null && coords.lng != null) {
      requestParams.lat = coords.lat;
      requestParams.lng = coords.lng;
    }
    if (append) setLoadingMore(true);
    else {
      setSearching(true);
      if (!silent) setLoading(true);
    }

    const listingPromise = api.searchListings(requestParams, requestOptions);
    const sellerParams = { ...requestParams, nearby: requestParams.lat != null ? 'true' : undefined };
    const sellerPromise = append || !queryParams.q
      ? Promise.resolve(null)
      : api.searchSellers(sellerParams, requestOptions);
    const [listingResult, sellerResult] = await Promise.all([listingPromise, sellerPromise]);
    if (controller?.signal?.aborted || listingResult?.aborted || sellerResult?.aborted) return;
    const { data, error } = listingResult;
    const radiusKm = Number(queryParams.radius);
    const nextSellers = (sellerResult?.data?.sellers || []).filter((seller) => {
      if (!radiusKm) return true;
      return seller.distance != null && Number(seller.distance) <= radiusKm;
    });
    if (!append) {
      setSellers(nextSellers);
      const found = sellerResult?.data;
      setSellerPaging(found ? { params: sellerParams, page: 1, hasMore: Boolean(found.hasMore), total: Number(found.total) || 0 } : null);
    }

    if (error) {
      console.error('Failed to load search results:', error);
      if (!append && !listingsFpRef.current) {
        setListings([]);
        setHasMore(false);
        setTotalResults(0);
      }
    } else {
      const next = data?.listings || [];
      const nextFp = catalogFingerprint(next);
      if (append || nextFp !== listingsFpRef.current || !next.length) {
        listingsFpRef.current = append ? `${listingsFpRef.current}\n${nextFp}` : nextFp;
        setListings((prev) => (append ? [...prev, ...next] : next));
      }
      const total = Number(data?.total) || next.length;
      setPage(data?.page || pageToLoad);
      setHasMore(Boolean(data?.hasMore));
      setTotalResults(total);
      if (!append) {
        setMatchMode(data?.matchMode || 'all');
        writeSearchMemory(JSON.stringify(queryParams), {
          listings: next,
          sellers: nextSellers,
          page: data?.page || pageToLoad,
          hasMore: Boolean(data?.hasMore),
          total,
          matchMode: data?.matchMode || 'all',
        });
      }
    }

    if (append) setLoadingMore(false);
    else {
      setSearching(false);
      setLoading(false);
    }
  }, [queryParams]);

  const { refreshing, onRefresh } = usePullRefresh(() =>
    imageActiveRef.current ? Promise.resolve() : loadResults({ silent: true, pageToLoad: 1, append: false })
  );

  const searchKey = JSON.stringify(queryParams);
  loadResultsRef.current = loadResults;
  hasListingsRef.current = listings.length > 0;

  const imageKey = imageSearch ? imageSearch.key : undefined;
  useEffect(() => {
    if (imageSearch) {
      if (imageSearch.key == null) {
        setImageSearch((prev) => (prev ? { ...prev, key: searchKey } : prev));
        return undefined;
      }
      if (imageSearch.key === searchKey) return undefined;
      setImageSearch(null);
    }
    if (!hasContext) {
      searchAbortRef.current?.abort();
      listingsFpRef.current = '';
      hasListingsRef.current = false;
      setListings([]);
      setSellers([]);
      setSellerPaging(null);
      setTotalResults(0);
      setLoading(false);
      setSearching(false);
      return undefined;
    }
    const cached = readSearchMemory(searchKey);
    if (cached?.listings?.length) {
      listingsFpRef.current = catalogFingerprint(cached.listings || []);
      hasListingsRef.current = true;
      setListings(cached.listings || []);
      setSellers(cached.sellers || []);
      setSellerPaging(null);
      setPage(cached.page || 1);
      setHasMore(Boolean(cached.hasMore));
      setTotalResults(cached.total || cached.listings?.length || 0);
      setMatchMode(cached.matchMode || 'all');
      setLoading(false);
    }
    loadResultsRef.current({
      silent: Boolean(cached?.listings?.length || hasListingsRef.current),
      pageToLoad: 1,
      append: false,
    });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, hasContext, imageKey]);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore || scope === 'sellers') return;
    loadResults({ silent: true, pageToLoad: page + 1, append: true });
  }, [loading, loadingMore, hasMore, page, loadResults, scope]);

  const loadMoreSellers = useCallback(async () => {
    if (!sellerPaging?.hasMore || loadingMoreSellers) return;
    const paging = sellerPaging;
    setLoadingMoreSellers(true);
    const { data } = await api.searchSellers({ ...paging.params, page: paging.page + 1 });
    if (Array.isArray(data?.sellers) && sellerPagingRef.current === paging) {
      setSellerPaging({ ...paging, page: paging.page + 1, hasMore: Boolean(data.hasMore) });
      setSellers((prev) => {
        const seen = new Set(prev.map((seller) => String(seller._id || seller.id)));
        return [...prev, ...data.sellers.filter((seller) => !seen.has(String(seller._id || seller.id)))];
      });
    }
    setLoadingMoreSellers(false);
  }, [sellerPaging, loadingMoreSellers]);

  const cards = useMemo(
    () => listings.map(toCardItem).filter(Boolean).map((it) => ({
      ...attachDistanceToCard(it, userCoords),
      condition: it.condition || it.listing?.condition || undefined,
      postedAt: it.postedAt || it.listing?.createdAt || undefined,
    })),
    [listings, userCoords],
  );

  const placedSellers = useMemo(
    () => sellers.map((seller) => attachDistanceToSeller(seller, userCoords)),
    [sellers, userCoords],
  );

  const trending = useMemo(() => {
    const items = getHomeListingsMemory()?.listings || [];
    return [...items].sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0)).slice(0, 6);
  }, []);

  const showProducts = scope !== 'sellers';
  const showSellers = Boolean(query) && scope !== 'products';
  const sellerTotal = Math.max(placedSellers.length, sellerPaging?.total || 0);
  const visibleCount = (showProducts ? totalResults : 0) + (showSellers ? sellerTotal : 0);
  const sortLabel = t(SORT_ORDER.find((s) => s.key === sortKey)?.labelKey || SORT_ORDER[0].labelKey);

  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const submitSearch = useCallback((text, { category } = {}) => {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean && !category) return;
    if (category) setFilters((prev) => ({ ...prev, category }));
    setSearchText(clean);
    setQuery(clean);
    setScope('all');
    if (clean) setRecent(rememberSearch(clean));
    if (!sortTouchedRef.current) setSortKey(clean ? 'relevance' : 'distance');
    Keyboard.dismiss();
    inputRef.current?.blur();
    // Typing pause searches listings only. A real submit is what creates demand.
    if (clean) {
      const coords = userCoordsRef.current;
      recordSubmittedDemand(clean, {
        category: category || filtersRef.current?.category,
        lat: coords.lat,
        lng: coords.lng,
      });
    }
  }, []);

  useEffect(() => {
    if (!initialQuery) return undefined;
    const coords = userCoordsRef.current;
    recordSubmittedDemand(initialQuery, {
      category: params.category,
      lat: coords.lat,
      lng: coords.lng,
    });
    return undefined;
    // Submitted from Home or All Categories, not from the typing pause.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const applyImageResult = useCallback((result, uri) => {
    Keyboard.dismiss();
    inputRef.current?.blur();
    searchAbortRef.current?.abort();
    setSearchText('');
    setQuery('');
    setVoiceAlt(null);
    setFilters({ category: undefined, condition: undefined, priceMin: null, priceMax: null, radiusKm: null });
    setScope('all');
    const next = result?.listings || [];
    listingsFpRef.current = catalogFingerprint(next);
    setListings(next);
    setSellers([]);
    setSellerPaging(null);
    setTotalResults(next.length);
    setHasMore(false);
    setMatchMode('all');
    setLoading(false);
    setSearching(false);
    setImageSearch({ result, uri, key: null });
  }, []);

  const imageSearchText = (text, match) => {
    setImageSearch(null);
    const alts = match ? [...(match.terms || [])].filter((term) => term !== text) : [];
    setVoiceAlt(alts.length ? { q: text, alt: alts.join(',') } : null);
    submitSearch(text);
  };

  const imageBrowseCategory = (category) => {
    setImageSearch(null);
    submitSearch('', { category });
  };

  const typeSearch = (text) => {
    voiceTypingRef.current = false;
    setSearchText(text);
  };

  useVoiceSearchBox({
    searchAll: true,
    value: searchText,
    onChange: (text) => {
      voiceTypingRef.current = true;
      setSearchText(text);
    },
    onSearch: (text, turn) => {
      voiceTypingRef.current = false;
      const search = turn.search || {};
      if (turn.action === 'clear') {
        setVoiceAlt(null);
        setFilters({ category: undefined, condition: undefined, priceMin: null, priceMax: null, radiusKm: null });
        setSearchText('');
        setQuery('');
        return;
      }
      const alts = Array.isArray(search.alts) ? search.alts.filter(Boolean) : [];
      setVoiceAlt(text && search.query && alts.length ? { q: text, alt: alts.join(',') } : null);
      setFilters((prev) => ({
        ...prev,
        category: search.query ? prev.category : search.category || prev.category,
        condition: search.condition || undefined,
        priceMin: search.minPrice ?? null,
        priceMax: search.maxPrice ?? null,
        radiusKm: search.nearby ? prev.radiusKm || 10 : prev.radiusKm,
      }));
      if (VOICE_SORTS[search.sort]) {
        sortTouchedRef.current = true;
        setSortKey(VOICE_SORTS[search.sort]);
      }
      if (text) submitSearch(text);
      else if (search.category) {
        setSearchText('');
        setQuery('');
      } else setSearchText(query);
    },
  });

  const clearInput = () => {
    setSearchText('');
    inputRef.current?.focus();
  };

  const handleBlur = () => {
    setInputFocused(false);
    if (!searchText.trim() && query) setSearchText(query);
  };

  const clearFilter = (key) => {
    setFilters((prev) => {
      if (key === 'price') return { ...prev, priceMin: null, priceMax: null };
      if (key === 'distance') return { ...prev, radiusKm: null };
      return { ...prev, [key]: undefined };
    });
  };

  const clearAllFilters = () => {
    setFilters({ category: undefined, condition: undefined, priceMin: null, priceMax: null, radiusKm: null });
  };

  const toggleFavorite = (id) => toggle(id);

  const openProduct = (item) =>
    openItemDetail(navigation, { listingId: item.id, item: item.listing || item, sharedId: item.id, searchQuery: query });

  const openSeller = (seller) => {
    if (seller.sellerType === 'shop' || seller.shopId) {
      navigation.navigate(ROUTES.SHOP_PROFILE, { shopId: seller.shopId || seller._id || seller.id });
      return;
    }
    navigation.navigate(ROUTES.SELLER_PROFILE, {
      seller,
      sellerId: seller._id || seller.id || seller.userId,
    });
  };

  const filterInitial = {
    category: filters.category ?? 'All',
    condition: filters.condition ?? 'All',
    distance: distanceActive ? `Within ${filters.radiusKm} km` : 'All Distances',
    radiusKm: distanceActive ? Number(filters.radiusKm) : null,
    sortBy: SHEET_SORT_LABELS[sortKey] || 'Nearest First',
    priceMin: filters.priceMin ?? PRICE_DEFAULT_MIN,
    priceMax: filters.priceMax ?? PRICE_DEFAULT_MAX,
  };

  const highlight = styles.highlight;

  const renderFilterChip = (key, active, icon, label) => (
    <Pressable
      key={key}
      style={[styles.chip, active && styles.chipActive]}
      onPress={() => setFiltersOpen(true)}
    >
      <Icon name={icon} size={14} color={active ? colors.onPrimary : colors.textSecondary} />
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
      {active ? (
        <Pressable hitSlop={8} onPress={() => clearFilter(key)}>
          <Icon name="close-circle" size={15} color={colors.onPrimary} />
        </Pressable>
      ) : (
        <Icon name="chevron-down" size={12} color={colors.textMuted} />
      )}
    </Pressable>
  );

  const renderSellerCard = (seller, { carousel = false } = {}) => {
    const isShop = seller.sellerType === 'shop' || Boolean(seller.shopId);
    const avatar = resolveMediaUrl(seller.avatarUrl || '');
    const distance = formatDistanceLabel(seller.distance);
    const about = seller.tagline || seller.description || '';
    const rating = Number(seller.rating) || 0;
    const reviews = Number(seller.reviewsCount) || 0;
    const gallery = (seller.productGallery || []).map((photo) => resolveMediaUrl(photo)).filter(Boolean).slice(0, 4);
    const city = String(seller.location || '').split(',')[0].trim();
    const subline = [seller.category, city].filter(Boolean).join(' · ');
    const accent = isShop ? colors.primary : colors.info;
    return (
      <Pressable
        key={`seller-${seller._id || seller.id}`}
        style={({ pressed }) => [
          styles.storeCard,
          carousel && { width: storeCardWidth },
          pressed && styles.pressed,
        ]}
        onPress={() => openSeller(seller)}
      >
        <View style={styles.storeBanner}>
          <LinearGradient
            colors={isShop ? colors.gradient : INDIVIDUAL_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.fill}
          />
          <View style={styles.bannerTags}>
            {distance ? (
              <View style={styles.bannerPill}>
                <Icon name="navigate" size={10} color={colors.white} />
                <Text style={styles.bannerPillText}>{distance}</Text>
              </View>
            ) : <View />}
            <View style={styles.bannerPill}>
              <Icon name={isShop ? 'storefront' : 'person'} size={10} color={colors.white} />
              <Text style={styles.bannerPillText}>{isShop ? t('item.store') : t('searchResultsScreen.sellerBadge')}</Text>
            </View>
          </View>
        </View>

        <View style={styles.storeHead}>
          <View style={[styles.storeLogo, !isShop && styles.storeLogoRound]}>
            {avatar ? (
              <Image source={{ uri: thumbUrl(avatar, 200) }} resizeMethod="resize" style={styles.fill} resizeMode="cover" />
            ) : (
              <Text style={[styles.storeInitial, { color: accent }]}>
                {String(seller.name || '?').charAt(0).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.storeTitleBox}>
            <View style={styles.sellerNameRow}>
              <HighlightText
                text={seller.name}
                query={query}
                style={styles.storeName}
                highlightStyle={highlight}
                numberOfLines={1}
              />
              {seller.verified ? (
                <Icon
                  name={isShop ? 'shield-checkmark' : 'checkmark-circle'}
                  size={16}
                  color={isShop ? colors.success : colors.info}
                />
              ) : null}
            </View>
            {subline ? <Text style={styles.storeSub} numberOfLines={1}>{subline}</Text> : null}
          </View>
        </View>

        <View style={styles.storeBody}>
          {about ? (
            <HighlightText
              text={about}
              query={query}
              style={styles.storeAbout}
              highlightStyle={highlight}
              numberOfLines={2}
            />
          ) : null}

          <View style={styles.storeStats}>
            <View style={styles.statPill}>
              <Icon name="star" size={12} color={colors.warning} />
              <Text style={styles.statText}>
                {rating > 0 ? `${rating.toFixed(1)}${reviews ? ` (${reviews})` : ''}` : t('common.new')}
              </Text>
            </View>
            <View style={styles.statPill}>
              <Icon name="cube-outline" size={12} color={accent} />
              <Text style={styles.statText}>{t('home.itemCount', { count: Number(seller.listingCount) || 0 })}</Text>
            </View>
            {seller.verificationLabel ? (
              <View style={styles.statPill}>
                <Icon name="ribbon-outline" size={12} color={colors.success} />
                <Text style={styles.statText} numberOfLines={1}>{seller.verificationLabel}</Text>
              </View>
            ) : null}
          </View>

          {gallery.length > 0 ? (
            <View style={styles.storeGallery}>
              {gallery.map((photo, index) => (
                <View key={`${photo}-${index}`} style={styles.galleryThumb}>
                  <Image source={{ uri: thumbUrl(photo, 200) }} resizeMethod="resize" style={styles.fill} resizeMode="cover" />
                  {index === gallery.length - 1 && (seller.listingCount || 0) > gallery.length ? (
                    <View style={styles.galleryMore}>
                      <Text style={styles.galleryMoreText}>+{seller.listingCount - gallery.length}</Text>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          <View style={[styles.visitBtn, { backgroundColor: `${accent}14`, borderColor: `${accent}40` }]}>
            <Text style={[styles.visitText, { color: accent }]}>
              {isShop ? t('searchResultsScreen.visitStore') : t('item.viewProfile')}
            </Text>
            <Icon name="arrow-forward" size={15} color={accent} />
          </View>
        </View>
      </Pressable>
    );
  };

  const renderProductRow = (item, index) => {
    const isShop = item.sellerType === 'shop';
    const bestMatch = index === 0 && query && sortKey === 'relevance' && matchMode === 'all';
    const saved = isSaved(item.id);
    const place = [String(item.location || '').split(',')[0].trim(), item.distanceLabel]
      .filter(Boolean)
      .join(' · ');
    return (
      <View
        key={`row-${item.id}`}
        style={[styles.productRow, bestMatch && styles.productRowBest]}
      >
      <Pressable
        style={({ pressed }) => [styles.productRowMain, pressed && styles.pressed]}
        onPress={() => openProduct(item)}
      >
        <View style={styles.thumb}>
          {item.photo ? (
            <Image source={{ uri: thumbUrl(item.photo, 200) }} resizeMethod="resize" style={styles.thumbImg} />
          ) : (
            <Icon name={item.icon || 'cube-outline'} size={28} color={colors.textTertiary} />
          )}
          {item.isFeatured ? (
            <View style={styles.featuredTag}>
              <Icon name="flash" size={9} color={colors.onPrimary} />
            </View>
          ) : null}
        </View>
        <View style={styles.productBody}>
          {bestMatch ? (
            <View style={styles.bestTag}>
              <Icon name="sparkles" size={10} color={colors.icon} />
              <Text style={styles.bestTagText}>{t('searchResultsScreen.sort.relevance')}</Text>
            </View>
          ) : null}
          <HighlightText
            text={item.title}
            query={query}
            style={styles.productTitle}
            highlightStyle={highlight}
            numberOfLines={2}
          />
          <Text style={styles.productPrice}>{cardPrice(item)}</Text>
          {place ? (
            <View style={styles.metaItem}>
              <Icon name="location-outline" size={12} color={colors.textMuted} />
              <Text style={styles.metaText} numberOfLines={1}>{place}</Text>
            </View>
          ) : null}
          <View style={styles.metaItem}>
            <Icon
              name={isShop ? 'storefront-outline' : 'person-outline'}
              size={12}
              color={colors.textMuted}
            />
            <Text style={styles.metaText} numberOfLines={1}>{item.sellerName}</Text>
            {item.verificationKind ? (
              <Icon
                name={item.verificationKind === 'business' ? 'shield-checkmark' : 'checkmark-circle'}
                size={12}
                color={item.verificationKind === 'business' ? colors.success : colors.info}
              />
            ) : null}
          </View>
        </View>
      </Pressable>
        <Pressable hitSlop={10} style={styles.heartBtn} onPress={() => toggleFavorite(item.id)}>
          <Icon
            name={saved ? 'heart' : 'heart-outline'}
            size={18}
            color={saved ? colors.favorite : colors.textTertiary}
          />
        </Pressable>
      </View>
    );
  };

  const renderProducts = () => {
    if (layout === 'list') {
      return <LazyList data={cards} gap={10} estimatedRowHeight={110} renderItem={renderProductRow} />;
    }
    return (
      <LazyList
        data={cards}
        columns={2}
        gap={GRID_GUTTER}
        estimatedRowHeight={compactCardLayout(cardWidth).height}
        renderItem={(item) => (
          <ProductCard
            key={`product-${item.id}`}
            {...item}
            compact
            width={cardWidth}
            sharedId={item.id}
            onPress={() => openProduct(item)}
            onToggleSave={() => toggleFavorite(item.id)}
          />
        )}
      />
    );
  };

  const renderLoading = () => (layout === 'list' ? (
    <View style={styles.list}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={styles.productRow}>
          <View style={[styles.thumb, styles.skeleton]} />
          <View style={styles.productBody}>
            <View style={[styles.skeletonLine, { width: '85%' }]} />
            <View style={[styles.skeletonLine, { width: '40%' }]} />
            <View style={[styles.skeletonLine, { width: '60%' }]} />
          </View>
        </View>
      ))}
    </View>
  ) : (
    <View style={styles.grid}>
      {[0, 1, 2, 3].map((i) => (
        <ProductCardSkeleton key={i} width={cardWidth} compact />
      ))}
    </View>
  ));

  const renderDiscovery = () => (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.panel, { paddingBottom: insets.bottom + 32 }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
    >
      {recent.length > 0 ? (
        <View style={styles.block}>
          <View style={styles.blockHeader}>
            <Text style={styles.blockTitle}>{t('searchResultsScreen.recentSearches')}</Text>
            <Pressable hitSlop={8} onPress={() => setRecent(clearRecentSearches())}>
              <Text style={styles.blockAction}>{t('searchResultsScreen.clearAll')}</Text>
            </Pressable>
          </View>
          <View style={styles.recentWrap}>
            {recent.map((text) => (
              <Pressable key={text} style={styles.recentChip} onPress={() => submitSearch(text)}>
                <Icon name="time-outline" size={14} color={colors.textMuted} />
                <Text style={styles.recentText} numberOfLines={1}>{text}</Text>
                <Pressable hitSlop={8} onPress={() => setRecent(forgetSearch(text))}>
                  <Icon name="close" size={14} color={colors.textTertiary} />
                </Pressable>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {productCategories.length > 0 ? (
        <View style={styles.block}>
          <View style={styles.blockHeader}>
            <Text style={styles.blockTitle}>{t('searchResultsScreen.browseCategories')}</Text>
          </View>
          <View style={styles.categoryGrid}>
            {productCategories.slice(0, 8).map((cat) => {
              const tint = cat.tint || cat.color || colors.primary;
              return (
                <Pressable
                  key={cat.label}
                  style={({ pressed }) => [styles.categoryTile, pressed && styles.pressed]}
                  onPress={() => submitSearch('', { category: cat.label })}
                >
                  <View style={[styles.categoryIcon, { backgroundColor: `${tint}1F` }]}>
                    {cat.imageUrl ? (
                      <Image source={{ uri: cat.imageUrl }} style={styles.categoryImg} />
                    ) : (
                      <Icon name={cat.icon || 'pricetag-outline'} size={22} color={tint} />
                    )}
                  </View>
                  <Text style={styles.categoryLabel} numberOfLines={2}>{cat.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {trending.length > 0 ? (
        <View style={styles.block}>
          <View style={styles.blockHeader}>
            <View style={styles.blockTitleRow}>
              <Icon name="flame" size={16} color={colors.favorite} />
              <Text style={styles.blockTitle}>{t('home.trendingTitle')}</Text>
            </View>
          </View>
          <View style={styles.trendList}>
            {trending.map((item, index) => (
              <Pressable
                key={`trend-${item.id}`}
                style={({ pressed }) => [styles.trendRow, pressed && styles.pressed]}
                onPress={() => openProduct(item)}
              >
                <Text style={styles.trendRank}>{index + 1}</Text>
                <View style={styles.trendThumb}>
                  {item.photo ? (
                    <Image source={{ uri: thumbUrl(item.photo, 200) }} resizeMethod="resize" style={styles.thumbImg} />
                  ) : (
                    <Icon name={item.icon || 'cube-outline'} size={18} color={colors.textTertiary} />
                  )}
                </View>
                <View style={styles.flex}>
                  <Text style={styles.trendTitle} numberOfLines={1}>{item.title}</Text>
                  <Text style={styles.trendPrice}>{cardPrice(item)}</Text>
                </View>
                <Icon name="chevron-forward" size={16} color={colors.textTertiary} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {!recent.length && !productCategories.length && !trending.length ? (
        <EmptyState
          compact
          icon="search-outline"
          title={t('searchResultsScreen.discoverTitle')}
          body={t('searchResultsScreen.discoverBody')}
        />
      ) : null}
    </ScrollView>
  );

  const renderEmptyResults = () => (
    <View style={styles.emptyWrap}>
      <EmptyState
        compact
        icon="search-outline"
        title={query ? t('exploreScreen.noResultsTitle', { query }) : t('searchResultsScreen.nothingYet')}
        body={activeFilterCount
          ? t('searchResultsScreen.emptyFiltered')
          : t('searchResultsScreen.emptyHint')}
        buttonLabel={activeFilterCount ? t('exploreScreen.clearFilters') : undefined}
        onButtonPress={activeFilterCount ? clearAllFilters : undefined}
      />
      {productCategories.length > 0 ? (
        <View style={styles.emptyCats}>
          <Text style={styles.emptyCatsTitle}>{t('searchResultsScreen.orBrowse')}</Text>
          <View style={styles.recentWrap}>
            {productCategories.slice(0, 6).map((cat) => (
              <Pressable
                key={`empty-${cat.label}`}
                style={styles.recentChip}
                onPress={() => submitSearch('', { category: cat.label })}
              >
                <Icon name={cat.icon || 'pricetag-outline'} size={14} color={cat.tint || colors.primary} />
                <Text style={styles.recentText}>{cat.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );

  const renderResults = () => {
    const sellerList = scope === 'sellers' ? placedSellers : placedSellers.slice(0, SELLER_PREVIEW);
    const imageProduct = imageSearch?.result?.match?.product || '';
    const titleText = imageSearch
      ? imageProduct ? imageProduct.charAt(0).toUpperCase() + imageProduct.slice(1) : t('imageSearch.title')
      : query
      ? `“${query}”`
      : categoryActive ? filters.category : presetTitle || t('searchResultsScreen.allItems');
    const metaParts = [t('searchResultsScreen.productCount', { count: totalResults })];
    if (imageSearch) metaParts.push(t('imageSearch.fromPhoto'));
    else if (query) metaParts.push(t('searchResultsScreen.storeCount', { count: placedSellers.length }));
    else if (presetTitle && presetSubtitle) metaParts.push(presetSubtitle);

    return (
      <View style={styles.flex}>
        <View style={styles.resultsTop}>
          <View style={styles.resultsHead}>
            <View style={styles.flex}>
              <Text style={styles.resultsTitle} numberOfLines={1}>{titleText}</Text>
              <Text style={styles.resultsMeta} numberOfLines={1}>
                {loading ? t('searchResultsScreen.searching') : metaParts.join(' · ')}
              </Text>
            </View>
            {imageSearch ? null : (
              <Pressable style={styles.sortPill} onPress={() => setSortOpen(true)}>
                <Icon name="swap-vertical" size={14} color={colors.text} />
                <Text style={styles.sortPillText} numberOfLines={1}>{sortLabel}</Text>
              </Pressable>
            )}
            <Pressable
              style={styles.layoutBtn}
              onPress={() => {
                layoutTouchedRef.current = true;
                setLayout((prev) => (prev === 'list' ? 'grid' : 'list'));
              }}
              hitSlop={6}
            >
              <Icon
                name={layout === 'list' ? 'grid-outline' : 'list-outline'}
                size={18}
                color={colors.text}
              />
            </Pressable>
          </View>

          {query ? (
            <View style={styles.scopeTrack}>
              {SCOPES.map((item) => {
                const active = scope === item.key;
                const count = item.key === 'products'
                  ? totalResults
                  : item.key === 'sellers'
                    ? sellerTotal
                    : totalResults + sellerTotal;
                return (
                  <Pressable
                    key={item.key}
                    style={[styles.scopeTab, active && styles.scopeTabActive]}
                    onPress={() => setScope(item.key)}
                  >
                    <Text style={[styles.scopeText, active && styles.scopeTextActive]} numberOfLines={1}>
                      {t(item.labelKey)}
                    </Text>
                    <View style={[styles.scopeBadge, active && styles.scopeBadgeActive]}>
                      <Text style={[styles.scopeCount, active && styles.scopeCountActive]}>{count}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
            keyboardShouldPersistTaps="handled"
          >
            {renderFilterChip('distance', distanceActive, 'navigate-outline', distanceActive ? `${filters.radiusKm} km` : t('searchResultsScreen.chip.distance'))}
            {renderFilterChip('category', categoryActive, 'grid-outline', categoryActive ? filters.category : t('searchResultsScreen.chip.category'))}
            {renderFilterChip('condition', conditionActive, 'shield-checkmark-outline', conditionActive ? conditionLabel(filters.condition) : t('searchResultsScreen.chip.condition'))}
            {renderFilterChip('price', priceActive, 'pricetag-outline', priceActive ? priceLabel(filters.priceMin, filters.priceMax) : t('searchResultsScreen.chip.price'))}
            {activeFilterCount > 1 ? (
              <Pressable style={styles.clearChip} onPress={clearAllFilters}>
                <Text style={styles.clearChipText}>{t('searchResultsScreen.clearAll')}</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>

        <LazyScrollProvider value={lazyScroll.value}>
        <ScrollView
          ref={lazyScroll.scrollRef}
          style={styles.flex}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="none"
          refreshControl={refreshControl(colors, refreshing, onRefresh, !inputFocused)}
          scrollEventThrottle={50}
          onContentSizeChange={lazyScroll.onContentSizeChange}
          onScroll={(event) => {
            lazyScroll.onScroll(event);
            if (showProducts && hasMore && isNearEnd(event, 900)) loadMore();
            if (scope === 'sellers' && isNearEnd(event, 900)) loadMoreSellers();
          }}
        >
          {!hasLocationPerm ? (
            <View style={styles.notice}>
              <Icon name="location-outline" size={15} color={colors.icon} />
              <Text style={styles.noticeText}>{t('searchResultsScreen.locationNotice')}</Text>
            </View>
          ) : null}

          {imageSearch ? (
            <ImageMatchBanner
              result={imageSearch.result}
              photoUri={imageSearch.uri}
              categories={productCategories}
              onSearchText={imageSearchText}
              onBrowseCategory={imageBrowseCategory}
              onRetry={() => imageOpenRef.current?.()}
              onTypeInstead={() => {
                setImageSearch(null);
                inputRef.current?.focus();
              }}
              onClose={() => setImageSearch(null)}
            />
          ) : null}

          {!loading && matchMode === 'partial' && totalResults > 0 ? (
            <View style={[styles.notice, styles.noticeWarn]}>
              <Icon name="information-circle-outline" size={15} color={colors.warning} />
              <Text style={styles.noticeText}>
                {t('searchResultsScreen.partialMatch', { query })}
              </Text>
            </View>
          ) : null}

          {loading || (trimmedText.length >= MIN_SEARCH_CHARS && trimmedText !== query) ? renderLoading() : visibleCount === 0 ? (imageSearch ? null : renderEmptyResults()) : (
            <>
              {showSellers && sellerList.length > 0 ? (
                <View style={styles.resultBlock}>
                  {scope === 'all' ? (
                    <View style={styles.blockHeader}>
                      <Text style={styles.blockTitle}>{t('searchResultsScreen.storesAndSellers')}</Text>
                      {placedSellers.length > SELLER_PREVIEW ? (
                        <Pressable hitSlop={8} onPress={() => setScope('sellers')}>
                          <Text style={styles.blockAction}>{t('searchResultsScreen.seeAllCount', { count: sellerTotal })}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                  {scope === 'all' && sellerList.length > 1 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={styles.storeCarousel}
                      contentContainerStyle={styles.storeCarouselContent}
                      snapToInterval={storeCardWidth + 12}
                      decelerationRate="fast"
                    >
                      {sellerList.map((seller) => renderSellerCard(seller, { carousel: true }))}
                    </ScrollView>
                  ) : (
                    <View style={styles.sellerList}>{sellerList.map((seller) => renderSellerCard(seller))}</View>
                  )}
                </View>
              ) : null}

              {showProducts && cards.length > 0 ? (
                <View style={styles.resultBlock}>
                  {scope === 'all' && showSellers && sellerList.length > 0 ? (
                    <View style={styles.blockHeader}>
                      <Text style={styles.blockTitle}>{t('searchResultsScreen.scope.products')}</Text>
                    </View>
                  ) : null}
                  {renderProducts()}
                </View>
              ) : null}

              {scope === 'sellers' && loadingMoreSellers ? (
                <View style={styles.loadMoreSpinner}>
                  <ActivityIndicator size="small" color={colors.primary} />
                </View>
              ) : scope === 'sellers' && sellerPaging?.hasMore ? (
                <Pressable style={styles.loadMoreBtn} onPress={loadMoreSellers}>
                  <Text style={styles.loadMoreText}>{t('searchResultsScreen.showMore')}</Text>
                  <Icon name="chevron-down" size={16} color={colors.icon} />
                </Pressable>
              ) : null}

              {showProducts && loadingMore ? (
                <View style={styles.loadMoreSpinner}>
                  <ActivityIndicator size="small" color={colors.primary} />
                </View>
              ) : showProducts && hasMore ? (
                <Pressable style={styles.loadMoreBtn} onPress={loadMore}>
                  <Text style={styles.loadMoreText}>{t('searchResultsScreen.showMore')}</Text>
                  <Icon name="chevron-down" size={16} color={colors.icon} />
                </Pressable>
              ) : null}
            </>
          )}
        </ScrollView>
        </LazyScrollProvider>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <LinearGradient
        colors={colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <View style={styles.headerRow}>
          <Pressable onPress={() => navigation.goBack()} hitSlop={10} style={styles.back}>
            <Icon name="chevron-back" size={22} color={colors.onGradient} />
          </Pressable>

          <View style={[styles.searchBar, inputFocused && styles.searchBarFocused]} collapsable={false}>
            <Icon name="search" size={18} color={inputFocused ? colors.primary : colors.textMuted} />
            <TextInput
              ref={inputRef}
              value={searchText}
              onChangeText={typeSearch}
              onFocus={() => setInputFocused(true)}
              onBlur={handleBlur}
              style={styles.searchInput}
              placeholder={t('searchResultsScreen.searchPlaceholder')}
              placeholderTextColor={colors.textTertiary}
              numberOfLines={1}
              returnKeyType="search"
              autoCorrect={false}
              spellCheck={false}
              blurOnSubmit={false}
              onSubmitEditing={() => submitSearch(searchText)}
            />
            {searchText.length > 0 ? (
              <View style={styles.inputSpinner} pointerEvents="none">
                <ActivityIndicator
                  size="small"
                  color={colors.primary}
                  animating={searching || (trimmedText.length >= MIN_SEARCH_CHARS && trimmedText !== query)}
                  style={{ opacity: searching || (trimmedText.length >= MIN_SEARCH_CHARS && trimmedText !== query) ? 1 : 0 }}
                />
              </View>
            ) : null}
            {searchText.length > 0 ? (
              <Pressable onPress={clearInput} hitSlop={8}>
                <Icon name="close-circle" size={18} color={colors.textMuted} />
              </Pressable>
            ) : null}
            <ImageSearchButton size={30} coords={userCoords} openRef={imageOpenRef} onResult={applyImageResult} />
            <QrScanButton size={30} />
            <VoiceSearchToggle size={30} />
          </View>

          <Pressable style={styles.filterIconBtn} onPress={() => setFiltersOpen(true)}>
            <Icon name="options-outline" size={20} color={colors.icon} />
            {activeFilterCount > 0 ? (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </LinearGradient>

      {query ? (
        <Text style={{ color: colors.textMuted, paddingHorizontal: 16, paddingTop: 8, fontSize: 12 }}>
          {t('searchResultsScreen.demandNotice')}
        </Text>
      ) : null}

      {showDiscovery ? renderDiscovery() : null}
      {showResults ? renderResults() : null}

      <FilterBottomSheet
        visible={filtersOpen}
        initial={filterInitial}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => {
          setFilters({
            category: next.category,
            condition: next.condition,
            priceMin: cleanPrice(next.priceMin, PRICE_DEFAULT_MIN),
            priceMax: cleanPrice(next.priceMax, PRICE_DEFAULT_MAX),
            radiusKm: next.radiusKm ?? null,
          });
          if (next.sortKey && next.sortKey !== sortKey) {
            sortTouchedRef.current = true;
            setSortKey(next.sortKey);
          }
          setFiltersOpen(false);
        }}
      />

      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setSortOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{t('searchResultsScreen.sortTitle')}</Text>
            {SORT_ORDER.map((option) => {
              const active = option.key === sortKey;
              return (
                <Pressable
                  key={option.key}
                  style={[styles.sortOption, active && styles.sortOptionActive]}
                  onPress={() => {
                    sortTouchedRef.current = true;
                    setSortKey(option.key);
                    setSortOpen(false);
                  }}
                >
                  <View style={[styles.sortIcon, active && styles.sortIconActive]}>
                    <Icon name={option.icon} size={16} color={active ? colors.onPrimary : colors.textSecondary} />
                  </View>
                  <Text style={[styles.sortOptionText, active && styles.sortOptionTextActive]}>
                    {t(option.labelKey)}
                  </Text>
                  {active ? <Icon name="checkmark-circle" size={20} color={colors.icon} /> : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const createStyles = (colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  header: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 46,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  searchBarFocused: {
    borderColor: colors.primary,
  },
  searchInput: {
    flex: 1,
    alignSelf: 'stretch',
    fontSize: 15,
    color: colors.text,
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  inputSpinner: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterIconBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.white,
  },
  highlight: {
    color: colors.primary,
    fontWeight: '800',
    backgroundColor: `${colors.primary}1A`,
  },

  panel: {
    paddingHorizontal: 16,
    paddingTop: 18,
  },
  block: {
    marginBottom: 24,
  },
  blockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  blockTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  blockTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  blockAction: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.link,
  },
  recentWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  recentText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    flexShrink: 1,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 14,
  },
  categoryTile: {
    width: '25%',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
  },
  categoryIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  categoryImg: {
    width: 54,
    height: 54,
  },
  categoryLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 14,
  },
  trendList: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  trendRank: {
    width: 18,
    fontSize: 15,
    fontWeight: '800',
    color: colors.textTertiary,
    textAlign: 'center',
  },
  trendThumb: {
    width: 42,
    height: 42,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trendTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  trendPrice: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.price,
    marginTop: 2,
  },

  suggestPanel: {
    paddingTop: 10,
  },
  searchForRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: `${colors.primary}14`,
  },
  searchForIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchForText: {
    flex: 1,
    fontSize: 14,
    color: colors.textSecondary,
  },
  searchForQuery: {
    fontWeight: '800',
    color: colors.text,
  },
  suggestGroup: {
    paddingTop: 6,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  suggestGroupTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textMuted,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 2,
  },
  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  suggestIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  suggestPhoto: {
    width: 32,
    height: 32,
  },
  suggestStoreLogo: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: `${colors.primary}1A`,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  suggestText: {
    flexShrink: 1,
    fontSize: 15,
    color: colors.textSecondary,
  },
  suggestHighlight: {
    color: colors.text,
    fontWeight: '800',
  },
  suggestSub: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 1,
  },
  suggestIn: {
    color: colors.primary,
    fontWeight: '700',
  },
  suggestCount: {
    marginLeft: 'auto',
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
  },
  fillBtn: {
    padding: 4,
  },
  fillIcon: {
    transform: [{ rotate: '-45deg' }],
  },
  suggestSpinner: {
    marginTop: 18,
  },
  suggestEmpty: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: 32,
    marginTop: 18,
  },

  resultsTop: {
    paddingTop: 12,
    gap: 10,
  },
  resultsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  resultsTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  resultsMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 2,
  },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 150,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sortPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
  },
  layoutBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scopeTrack: {
    flexDirection: 'row',
    marginHorizontal: 16,
    padding: 4,
    gap: 4,
    borderRadius: 14,
    backgroundColor: colors.iconBackground,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scopeTab: {
    flex: 1,
    height: 36,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  scopeTabActive: {
    backgroundColor: colors.primary,
  },
  scopeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    flexShrink: 1,
  },
  scopeTextActive: {
    color: colors.onPrimary,
  },
  scopeBadge: {
    minWidth: 20,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  scopeBadgeActive: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  scopeCount: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textMuted,
  },
  scopeCountActive: {
    color: colors.onPrimary,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 4,
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    paddingHorizontal: 12,
    height: 34,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    maxWidth: 140,
  },
  chipTextActive: {
    color: colors.onPrimary,
  },
  clearChip: {
    height: 34,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  clearChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.danger,
  },

  content: {
    paddingHorizontal: GRID_PADDING,
    paddingTop: 12,
    flexGrow: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: `${colors.primary}12`,
  },
  noticeWarn: {
    backgroundColor: `${colors.warning}1A`,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  resultBlock: {
    marginBottom: 18,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_GUTTER,
  },
  list: {
    gap: 10,
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  productRowMain: {
    flex: 1,
    flexDirection: 'row',
    gap: 12,
  },
  productRowBest: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  thumb: {
    width: 96,
    height: 96,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  featuredTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productBody: {
    flex: 1,
    gap: 4,
    paddingVertical: 2,
  },
  bestTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: `${colors.primary}1A`,
  },
  bestTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
  },
  productTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    lineHeight: 19,
  },
  productPrice: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.price,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  metaText: {
    fontSize: 12,
    color: colors.textMuted,
    flexShrink: 1,
  },
  heartBtn: {
    alignSelf: 'flex-start',
    padding: 2,
  },
  skeleton: {
    backgroundColor: colors.iconBackground,
  },
  skeletonLine: {
    height: 12,
    borderRadius: 6,
    marginVertical: 4,
    backgroundColor: colors.iconBackground,
  },
  sellerList: {
    gap: 14,
  },
  sellerAvatarImg: {
    width: '100%',
    height: '100%',
  },
  sellerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  fill: {
    width: '100%',
    height: '100%',
  },
  storeCarousel: {
    marginHorizontal: -GRID_PADDING,
  },
  storeCarouselContent: {
    paddingHorizontal: GRID_PADDING,
    gap: 12,
  },
  storeCard: {
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  storeBanner: {
    height: 92,
    backgroundColor: colors.iconBackground,
  },
  bannerTags: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  bannerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  bannerPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
    color: colors.white,
  },
  storeHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: 14,
    marginTop: -30,
  },
  storeLogo: {
    width: 64,
    height: 64,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: colors.surface,
    backgroundColor: colors.iconBackground,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  storeLogoRound: {
    borderRadius: 32,
  },
  storeInitial: {
    fontSize: 24,
    fontWeight: '800',
  },
  storeTitleBox: {
    flex: 1,
    paddingBottom: 2,
  },
  storeName: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  storeSub: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 1,
  },
  storeBody: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    gap: 10,
  },
  storeAbout: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  storeStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: colors.iconBackground,
  },
  statText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
  },
  storeGallery: {
    flexDirection: 'row',
    gap: 6,
  },
  galleryThumb: {
    flex: 1,
    aspectRatio: 1,
    maxWidth: 72,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.iconBackground,
  },
  galleryMore: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryMoreText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.white,
  },
  visitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
  },
  visitText: {
    fontSize: 13,
    fontWeight: '800',
  },
  loadMoreSpinner: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    minWidth: 180,
    height: 44,
    marginTop: 4,
    paddingHorizontal: 20,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: `${colors.primary}0F`,
  },
  loadMoreText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  emptyWrap: {
    paddingTop: 12,
  },
  emptyCats: {
    marginTop: 8,
    alignItems: 'center',
    gap: 10,
  },
  emptyCatsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMuted,
  },

  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 16,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 14,
  },
  sortOptionActive: {
    backgroundColor: `${colors.primary}12`,
  },
  sortIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBackground,
  },
  sortIconActive: {
    backgroundColor: colors.primary,
  },
  sortOptionText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  sortOptionTextActive: {
    fontWeight: '800',
  },
});
