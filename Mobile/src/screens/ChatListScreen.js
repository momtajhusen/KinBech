import { useCallback, useMemo, useState, useRef } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import EmptyState from '../components/EmptyState';
import CallMinutesPill from '../components/CallMinutesPill';
import { ChatItemSkeleton } from '../components/SkeletonLoader';
import { PressableScale, enterUp } from '../components/Motion';
import LazyList, { LazyScrollProvider, useLazyScroll } from '../components/LazyList';
import { ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { watchLive } from '../services/realtime';
import { withCached } from '../services/swrCache';
import { requireCallSetup } from '../services/callReadiness';
import { formatPrice, resolveMediaUrl, thumbUrl } from '../utils/listing';
import { useDisplayCurrency } from '../utils/currency';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';
import { dateLocale } from '../i18n';

function formatChatTime(dateValue, t) {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }).replace(/^0/, '');
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) return t('chatList.yesterday');

  return date.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
}

const OFFER_PREVIEW = {
  offer: ['dealRoom.msg.youOffered', 'dealRoom.msg.theyOffered'],
  counter: ['dealRoom.msg.youCountered', 'dealRoom.msg.theyCountered'],
  accept: ['dealRoom.msg.youAccepted', 'dealRoom.msg.theyAccepted'],
  reject: ['dealRoom.msg.youDeclined', 'dealRoom.msg.theyDeclined'],
};

function previewMeta(chat, colors, t) {
  const kind = chat.lastMessageKind || 'text';
  const text = String(chat.lastMessage || '').trim();
  if (!text) return { icon: null, color: null, text: t('chatList.noMessagesYet') };
  if (kind === 'call') {
    const status = chat.lastCallStatus;
    const missed = status === 'missed' || (status === 'cancelled' && !chat.lastMessageMine) || !status;
    return { icon: 'call', color: missed ? colors.error : colors.textMuted, text: text || t('chatList.voiceCall') };
  }
  if (kind === 'voice') return { icon: 'mic-outline', color: null, text: t('chatList.voiceMessage') };
  if (kind === 'offer' && chat.lastOffer?.action) {
    const keys = OFFER_PREVIEW[chat.lastOffer.action] || OFFER_PREVIEW.offer;
    const price = formatPrice(chat.lastOffer.amount);
    return { icon: 'pricetag-outline', color: null, text: t(keys[chat.lastMessageMine ? 0 : 1], { price }) };
  }
  if (chat.lastMessageMine) return { icon: 'checkmark-done', color: null, text };
  return { icon: null, color: null, text };
}

function needsReplyFrom(chat) {
  return Boolean(chat && String(chat.lastMessage || '').trim() && !chat.lastMessageMine);
}

function peopleFromChats(chats) {
  const byConversation = new Map();
  chats.forEach((chat) => {
    const userId = String(chat.otherUser?.id || chat.otherUser?._id || chat.id);
    const listingId = String(chat.listing?.id || chat.listing?._id || '');
    const key = `${userId}:${listingId || 'general'}`;
    const unread = Number(chat.unreadCount) || 0;
    const existing = byConversation.get(key);
    if (!existing) {
      byConversation.set(key, { ...chat, chatIds: [chat.id], unreadCount: unread });
      return;
    }
    existing.chatIds.push(chat.id);
    existing.unreadCount += unread;
  });
  return [...byConversation.values()].sort(
    (a, b) => new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0)
  );
}

function chatKey(chat) {
  return `${chat.otherUser?.id || chat.id}:${chat.listing?.id || chat.listing?._id || chat.id}`;
}

const FILTERS = [
  { id: 'all', label: 'chatList.filters.all', test: () => true },
  { id: 'unread', label: 'chatList.filters.unread', test: (chat) => chat.unreadCount > 0 },
  { id: 'reply', label: 'chatList.filters.reply', test: needsReplyFrom },
  { id: 'buying', label: 'chatList.filters.buying', test: (chat) => chat.myRole === 'buyer', optional: true },
  { id: 'selling', label: 'chatList.filters.selling', test: (chat) => chat.myRole === 'seller', optional: true },
  { id: 'shops', label: 'chatList.filters.shops', test: (chat) => Boolean(chat.otherUser?.shop), optional: true },
  { id: 'blocked', label: 'chatList.filters.blocked', test: (chat) => Boolean(blockLabel(chat)), optional: true },
];

function blockLabel(chat) {
  const block = chat.block;
  if (block?.messages && block?.calls) return 'chatList.block.all';
  if (block?.messages) return 'chatList.block.messages';
  if (block?.calls) return 'chatList.block.calls';
  return '';
}

const EMPTY_FILTER_TEXT = {
  unread: 'chatList.emptyFilter.unread',
  reply: 'chatList.emptyFilter.reply',
  buying: 'chatList.emptyFilter.buying',
  selling: 'chatList.emptyFilter.selling',
  shops: 'chatList.emptyFilter.shops',
  blocked: 'chatList.emptyFilter.blocked',
};

function ChatAvatar({ uri, name, thumb, styles }) {
  const initial = String(name || 'S').trim().charAt(0).toUpperCase() || 'S';
  return (
    <View style={styles.avatarWrap}>
      {uri ? (
        <Image source={{ uri: thumbUrl(uri, 200) }} resizeMethod="resize" style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.avatarFallback]}>
          <Text style={styles.avatarInitial}>{initial}</Text>
        </View>
      )}
      {thumb && thumb !== uri ? <Image source={{ uri: thumbUrl(thumb, 200) }} resizeMethod="resize" style={styles.avatarThumb} /> : null}
    </View>
  );
}

function ChatRow({ chat, index, animate = true, styles, colors, onPress }) {
  const { t } = useTranslation();
  const peerShop = chat.otherUser?.shop;
  const name = peerShop?.name || chat.otherUser?.name || t('chatList.defaultName');
  const listingTitle = chat.listing?.title;
  const listingPrice = chat.listing?.price != null ? formatPrice(chat.listing.price) : '';
  const avatarUri = resolveMediaUrl(peerShop?.logo || chat.otherUser?.avatarUrl || '');
  const listingThumb = resolveMediaUrl(chat.listing?.photos?.[0] || '');
  const timeLabel = formatChatTime(chat.lastMessageAt, t);
  const preview = previewMeta(chat, colors, t);
  const unread = Number(chat.unreadCount) || 0;
  const needsReply = needsReplyFrom(chat);
  const blocked = blockLabel(chat);
  const mineText = chat.lastMessageMine && preview.icon !== 'call' && preview.icon !== 'mic-outline';
  const iconColor =
    preview.color ||
    (preview.icon === 'checkmark-done'
      ? chat.lastMessageViewed
        ? colors.chatRead
        : colors.textMuted
      : colors.textMuted);

  return (
    <PressableScale
      scaleTo={0.985}
      entering={animate && index < 12 ? enterUp(index, 30) : undefined}
      contentStyle={styles.row}
      onPress={() => onPress({ chat, name, image: avatarUri || listingThumb })}
    >
      <ChatAvatar uri={avatarUri} name={name} thumb={listingThumb} styles={styles} />

      <View style={styles.body}>
        <View style={styles.line}>
          <View style={styles.nameWrap}>
            <Text style={[styles.name, unread > 0 && styles.nameUnread]} numberOfLines={1}>
              {name}
            </Text>
            {peerShop ? <Icon name="storefront-outline" size={13} color={colors.textMuted} /> : null}
          </View>
          {timeLabel ? <Text style={[styles.time, unread > 0 && styles.timeUnread]}>{timeLabel}</Text> : null}
        </View>

        {listingTitle ? (
          <Text style={styles.listing} numberOfLines={1}>
            {listingTitle}
            {listingPrice ? <Text style={styles.listingPrice}>{`  ·  ${listingPrice}`}</Text> : null}
          </Text>
        ) : null}

        <View style={styles.line}>
          <View style={styles.previewWrap}>
            {preview.icon ? <Icon name={preview.icon} size={15} color={iconColor} /> : null}
            <Text style={[styles.preview, unread > 0 && styles.previewUnread]} numberOfLines={1}>
              {mineText ? t('chatList.youPrefix', { text: preview.text }) : preview.text}
            </Text>
          </View>
          {blocked ? (
            <View style={styles.blockedTag}>
              <Icon name="ban" size={11} color={colors.error} />
              <Text style={styles.blockedTagText}>{t(blocked)}</Text>
            </View>
          ) : unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
            </View>
          ) : needsReply ? (
            <Text style={styles.replyHint}>{t('chatList.reply')}</Text>
          ) : null}
        </View>
      </View>
    </PressableScale>
  );
}

function FilterChip({ label, count, active, onPress, styles }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
      {count > 0 ? (
        <View style={[styles.chipCount, active && styles.chipCountActive]}>
          <Text style={[styles.chipCountText, active && styles.chipCountTextActive]}>
            {count > 99 ? '99+' : count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function ChatListScreen({ navigation }) {
  const { t } = useTranslation();
  const lazyScroll = useLazyScroll();
  useDisplayCurrency();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [chats, setChats] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterId, setFilterId] = useState('all');
  const [callAllowance, setCallAllowance] = useState(null);
  const hasLoadedRef = useRef(false);
  const people = useMemo(() => peopleFromChats(chats), [chats]);

  const filters = useMemo(
    () =>
      FILTERS.map((filter) => ({
        ...filter,
        count: filter.id === 'all' ? 0 : people.filter(filter.test).length,
      })).filter((filter) => !filter.optional || filter.count > 0 || filter.id === filterId),
    [people, filterId]
  );
  const activeFilter = filters.find((filter) => filter.id === filterId) || filters[0];
  const visible = useMemo(() => people.filter(activeFilter.test), [people, activeFilter]);
  const unreadTotal = useMemo(() => people.reduce((sum, chat) => sum + (chat.unreadCount || 0), 0), [people]);

  const loadChats = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    const { data, error } = await withCached(({ data: cached }) => {
      setChats(cached?.chats || []);
      setCallAllowance(cached?.callAllowance || null);
      setLoading(false);
    }, () => api.getChats());
    if (error) {
      console.error('Failed to load chats:', error);
      if (!hasLoadedRef.current) setChats([]);
    } else {
      setChats(data?.chats || []);
      setCallAllowance(data?.callAllowance || null);
      hasLoadedRef.current = true;
    }
    if (!silent) setLoading(false);
  }, []);

  const { refreshing, onRefresh } = usePullRefresh(() => loadChats({ silent: true }));

  useFocusEffect(
    useCallback(() => {
      loadChats({ silent: hasLoadedRef.current });
      requireCallSetup().catch(() => {});
      return watchLive({
        events: ['chat:update'],
        refresh: () => loadChats({ silent: true }),
        liveMs: 120000,
        fallbackMs: 20000,
      });
    }, [loadChats])
  );

  const openChat = ({ chat, name, image }) => {
    navigation.navigate(ROUTES.CHAT, {
      chatId: chat.chatIds[0],
      chatIds: chat.chatIds,
      name,
      listing: chat.listing,
      otherUserId: chat.otherUser?.id,
      image,
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ThemeStatusBar />
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>{t('chatList.title')}</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {people.length === 0
              ? t('chatList.subtitleEmpty')
              : unreadTotal > 0
                ? t('chatList.unreadCount', { count: unreadTotal })
                : t('chatList.conversationCount', { count: people.length })}
          </Text>
        </View>
        <CallMinutesPill allowance={callAllowance} />
      </View>

      {people.length > 0 ? (
        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {filters.map((filter) => (
              <FilterChip
                key={filter.id}
                label={t(filter.label)}
                count={filter.count}
                active={filter.id === activeFilter.id}
                onPress={() => setFilterId(filter.id)}
                styles={styles}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      <LazyScrollProvider value={lazyScroll.value}>
      <ScrollView
        ref={lazyScroll.scrollRef}
        contentContainerStyle={[styles.list, people.length === 0 && styles.listEmpty]}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl(colors, refreshing, onRefresh)}
        scrollEventThrottle={50}
        onScroll={lazyScroll.onScroll}
        onContentSizeChange={lazyScroll.onContentSizeChange}
      >
        {people.length === 0 && loading ? (
          <View>
            {[0, 1, 2, 3, 4, 5].map((i) => <ChatItemSkeleton key={i} />)}
          </View>
        ) : people.length === 0 ? (
          <EmptyState
            compact
            icon="chatbubbles-outline"
            title={t('chatList.empty.title')}
            body={t('chatList.empty.body')}
          />
        ) : visible.length === 0 ? (
          <View style={styles.filterEmpty}>
            <View style={styles.filterEmptyIcon}>
              <Icon name="checkmark-done" size={22} color={colors.icon} />
            </View>
            <Text style={styles.filterEmptyTitle}>{t('chatList.nothingHere')}</Text>
            <Text style={styles.filterEmptyBody}>{EMPTY_FILTER_TEXT[activeFilter.id] ? t(EMPTY_FILTER_TEXT[activeFilter.id]) : ''}</Text>
            <Pressable hitSlop={8} onPress={() => setFilterId('all')}>
              <Text style={styles.filterEmptyLink}>{t('chatList.showAll')}</Text>
            </Pressable>
          </View>
        ) : (
          <LazyList
            data={visible}
            keyExtractor={chatKey}
            estimatedRowHeight={80}
            minRows={20}
            renderItem={(chat, index, revisit) => (
              <ChatRow
                key={chatKey(chat)}
                chat={chat}
                index={index}
                animate={!revisit}
                styles={styles}
                colors={colors}
                onPress={openChat}
              />
            )}
          />
        )}
      </ScrollView>
      </LazyScrollProvider>
    </SafeAreaView>
  );
}

const AVATAR = 54;

const createStyles = (colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 4,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.6,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    color: colors.textMuted,
  },
  chips: {
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.onPrimary,
    fontWeight: '700',
  },
  chipCount: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glow,
  },
  chipCountActive: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  chipCountText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
  },
  chipCountTextActive: {
    color: colors.onPrimary,
  },
  list: {
    paddingBottom: 28,
  },
  listEmpty: {
    flexGrow: 1,
    paddingHorizontal: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingLeft: 16,
  },
  avatarWrap: {
    width: AVATAR,
    height: AVATAR,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    backgroundColor: colors.iconBackground,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glow,
  },
  avatarInitial: {
    fontSize: 21,
    fontWeight: '800',
    color: colors.primary,
  },
  avatarThumb: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.background,
    backgroundColor: colors.iconBackground,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 3,
    paddingVertical: 13,
    paddingRight: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nameWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  name: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  nameUnread: {
    fontWeight: '800',
  },
  time: {
    fontSize: 12,
    color: colors.textMuted,
  },
  timeUnread: {
    color: colors.primary,
    fontWeight: '700',
  },
  listing: {
    fontSize: 12.5,
    color: colors.textMuted,
  },
  listingPrice: {
    fontWeight: '700',
    color: colors.price,
  },
  previewWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  preview: {
    flex: 1,
    fontSize: 14,
    color: colors.textSecondary,
  },
  previewUnread: {
    color: colors.text,
    fontWeight: '600',
  },
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  badgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.onPrimary,
  },
  blockedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: colors.dangerBackground,
  },
  blockedTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.error,
  },
  replyHint: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  filterEmpty: {
    alignItems: 'center',
    paddingTop: 64,
    paddingHorizontal: 40,
    gap: 6,
  },
  filterEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glow,
    marginBottom: 6,
  },
  filterEmptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  filterEmptyBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.textMuted,
  },
  filterEmptyLink: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
});
