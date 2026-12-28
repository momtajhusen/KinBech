import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import { useFocusEffect } from '@react-navigation/native';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigateToTab, openItemDetail, TABS } from '../navigation/helpers';
import { api } from '../services/api';
import { cachedThenFresh } from '../services/swrCache';
import { Skeleton } from '../components/SkeletonLoader';
import LazyList, { LazyScrollProvider, useLazyScroll } from '../components/LazyList';
import { formatPrice, thumbUrl } from '../utils/listing';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';
import { dateLocale } from '../i18n';

export default function MyPurchasesScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const lazyScroll = useLazyScroll();

  const load = useCallback(async () => {
    await cachedThenFresh([() => api.getMyPurchases()], ([{ data }]) => {
      setItems(
        (data?.listings || []).map((listing) => ({
          ...listing,
          id: listing.id || listing._id,
        }))
      );
      setLoaded(true);
    });
  }, []);

  const { refreshing, onRefresh } = usePullRefresh(load);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const total = items.reduce((sum, item) => sum + (Number(item.purchase?.amount ?? item.price) || 0), 0);

  return (
    <View style={styles.root}>
      <ThemeStatusBar variant="header" />
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.backBtn}>
          <Icon name="chevron-back" size={22} color={colors.white} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t('myPurchases.title')}</Text>
          <Text style={styles.headerSubtitle}>
            {t('myPurchases.itemCount', { count: items.length })}
            {items.length ? ` · ${formatPrice(total)}` : ''}
          </Text>
        </View>
      </View>

      <LazyScrollProvider value={lazyScroll.value}>
      <ScrollView
        ref={lazyScroll.scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl(colors, refreshing, onRefresh)}
        scrollEventThrottle={50}
        onScroll={lazyScroll.onScroll}
        onContentSizeChange={lazyScroll.onContentSizeChange}
      >
        {!loaded && items.length === 0 ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} width="100%" height={84} borderRadius={14} marginBottom={10} />)
        ) : loaded && items.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <Icon name="cart-outline" size={22} color={colors.icon} />
            </View>
            <Text style={styles.emptyTitle}>{t('myPurchases.emptyTitle')}</Text>
            <Text style={styles.emptySubtitle}>
              {t('myPurchases.emptyBody')}
            </Text>
            <Pressable style={styles.emptyCta} onPress={() => navigateToTab(navigation, TABS.HOME)}>
              <Text style={styles.emptyCtaText}>{t('myPurchases.browse')}</Text>
            </Pressable>
          </View>
        ) : (
          <LazyList data={items} keyExtractor={(item) => String(item.purchase?.chatId || item.id)} gap={10} estimatedRowHeight={84} minRows={20} renderItem={(item) => {
            const sellerName = item.shopId?.name || item.seller?.name;
            return (
              <Pressable
                key={item.purchase?.chatId || item.id}
                style={styles.row}
                onPress={() => openItemDetail(navigation, { listingId: item.id, item })}
              >
                <View style={styles.thumb}>
                  {item.photos?.[0] ? (
                    <Image
                      source={{ uri: thumbUrl(item.photos[0], 200) }}
                      resizeMethod="resize"
                      style={styles.thumbImage}
                      resizeMode="cover"
                    />
                  ) : (
                    <Icon name="cube-outline" size={20} color={colors.textMuted} />
                  )}
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.rowPrice}>{formatPrice(item.purchase?.amount ?? item.price)}</Text>
                  <View style={styles.rowMeta}>
                    {sellerName ? (
                      <Text style={styles.rowMetaText} numberOfLines={1}>
                        {sellerName}
                      </Text>
                    ) : null}
                    {item.purchase?.at || item.createdAt ? (
                      <Text style={styles.rowMetaText}>
                        {new Date(item.purchase?.at || item.createdAt).toLocaleDateString(dateLocale(), {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <View
                  style={[
                    styles.status,
                    { backgroundColor: item.purchase || item.status === 'sold' ? colors.statusSold : colors.statusActive },
                  ]}
                >
                  <Text style={styles.statusText}>{item.purchase || item.status === 'sold' ? t('myPurchases.bought') : t('myPurchases.meetup')}</Text>
                </View>
              </Pressable>
            );
          }} />
        )}
      </ScrollView>
      </LazyScrollProvider>
    </View>
  );
}

const createStyles = (colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 14,
    backgroundColor: colors.gradientStart,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  headerCopy: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.white,
  },
  headerSubtitle: {
    marginTop: 1,
    fontSize: 12,
    color: 'rgba(255,255,255,0.85)',
  },
  content: {
    padding: 16,
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  thumb: {
    width: 60,
    height: 60,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBackground,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.text,
  },
  rowPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.price,
  },
  rowMeta: {
    flexDirection: 'row',
    gap: 8,
  },
  rowMetaText: {
    flexShrink: 1,
    fontSize: 11,
    color: colors.textMuted,
  },
  status: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.white,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.iconBackground,
  },
  emptyTitle: {
    marginTop: 10,
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  emptySubtitle: {
    marginTop: 3,
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
  },
  emptyCta: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  emptyCtaText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.onPrimary,
  },
});
