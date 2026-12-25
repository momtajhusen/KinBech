import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon';
import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import { LinearGradient } from 'expo-linear-gradient';
import { Alert, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { navigateToTab, openItemDetail, TABS } from '../navigation/helpers';
import { api } from '../services/api';
import ProductCard, { compactCardLayout } from '../components/ProductCard';
import LazyList, { LazyScrollProvider, useLazyScroll } from '../components/LazyList';
import EmptyState from '../components/EmptyState';
import { attachDistanceToCard } from '../utils/listing';
import { clearRecentlyViewed, loadRecentlyViewed } from '../utils/recentlyViewed';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';

const GRID_PADDING = 14;
const GRID_GUTTER = 10;

export default function RecentlyViewedScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.floor((width - GRID_PADDING * 2 - GRID_GUTTER) / 2);
  const [items, setItems] = useState([]);
  const lazyScroll = useLazyScroll();
  const [userCoords, setUserCoords] = useState({ lat: null, lng: null });

  useFocusEffect(
    useCallback(() => {
      loadRecentlyViewed().then((list) => setItems([...list]));
    }, [])
  );

  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then(({ status }) => (status === 'granted' ? Location.getLastKnownPositionAsync() : null))
      .then((last) => {
        if (last?.coords) setUserCoords({ lat: last.coords.latitude, lng: last.coords.longitude });
      })
      .catch(() => {});
  }, []);

  const cards = useMemo(
    () =>
      items.map((item) => ({
        ...attachDistanceToCard(item, userCoords),
        condition: item.condition || item.listing?.condition || undefined,
        postedAt: item.postedAt || item.listing?.createdAt || undefined,
      })),
    [items, userCoords]
  );

  const confirmClear = () => {
    Alert.alert(t('recentlyViewedScreen.clearTitle'), t('recentlyViewedScreen.clearBody'), [
      { text: t('recentlyViewedScreen.cancel'), style: 'cancel' },
      {
        text: t('recentlyViewedScreen.clear'),
        style: 'destructive',
        onPress: () => setItems([...clearRecentlyViewed()]),
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <ThemeStatusBar variant="header" />
      <LinearGradient
        colors={colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.headerBtn}>
          <Icon name="arrow-back" size={20} color={colors.onGradient} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t('home.recentTitle')}</Text>
          <Text style={styles.headerSubtitle}>
            {t('home.itemCount', { count: cards.length })} · {t('home.recentSubtitle')}
          </Text>
        </View>
        {cards.length > 0 ? (
          <Pressable onPress={confirmClear} hitSlop={8} style={styles.clearBtn}>
            <Icon name="trash-outline" size={14} color={colors.onGradient} />
            <Text style={styles.clearText}>{t('recentlyViewedScreen.clear')}</Text>
          </Pressable>
        ) : null}
      </LinearGradient>

      {cards.length === 0 ? (
        <EmptyState
          icon="time-outline"
          title={t('recentlyViewedScreen.emptyTitle')}
          body={t('recentlyViewedScreen.emptyBody')}
          buttonLabel={t('recentlyViewedScreen.emptyButton')}
          onButtonPress={() => navigateToTab(navigation, TABS.EXPLORE)}
        />
      ) : (
        <LazyScrollProvider value={lazyScroll.value}>
          <ScrollView
            ref={lazyScroll.scrollRef}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + 24 }]}
            scrollEventThrottle={50}
            onScroll={lazyScroll.onScroll}
            onContentSizeChange={lazyScroll.onContentSizeChange}
          >
            <LazyList
              data={cards}
              columns={2}
              gap={GRID_GUTTER}
              estimatedRowHeight={compactCardLayout(cardWidth).height}
              renderItem={(item) => (
                <ProductCard
                  key={item.id}
                  {...item}
                  compact
                  width={cardWidth}
                  sharedId={item.id}
                  onPress={() =>
                    openItemDetail(navigation, { listingId: item.id, item: item.listing || item, sharedId: item.id })
                  }
                  onToggleSave={() => api.toggleWishlist(item.id)}
                />
              )}
            />
          </ScrollView>
        </LazyScrollProvider>
      )}
    </View>
  );
}

const createStyles = (colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 18,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  headerCopy: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: colors.onGradient,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.85)',
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  clearText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.onGradient,
  },
  grid: {
    paddingHorizontal: GRID_PADDING,
    paddingTop: 16,
  },
});
