import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import Icon from '../components/Icon';
import {
  ActivityIndicator,
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  FlatList,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import EmptyState from '../components/EmptyState';
import { AlertModal, showErrorAlert, showWarningAlert } from '../components/AlertModal';
import { openItemDetail, ROUTES } from '../navigation/helpers';
import { openDirections, shareSpot } from '../utils/meetupSpots';
import { api } from '../services/api';
import { onRealtime, watchLive } from '../services/realtime';
import { cachedThenFresh } from '../services/swrCache';
import { playNewMessageSound, setActiveChatId } from '../services/sounds';
import { dismissChatAlerts } from '../services/pushAlerts';
import { requireCallSetup } from '../services/callReadiness';
import { formatPrice, resolveMediaUrl } from '../utils/listing';
import { uploadMediaUri } from '../utils/mediaUpload';
import VoiceCapture, { VoiceBubble } from '../components/VoiceMessage';
import ChatBlockSheet from '../components/ChatBlockSheet';
import DealRoomPanel from '../components/DealRoomPanel';
import { useKeyboardOverlap } from '../components/FormScroll';
import {
  EXTERNAL_LINK_WARNING,
  getChatSafetyBanner,
  isTrustedChatUrl,
  messageHasExternalUrl,
  splitTextWithUrls,
} from '../utils/chatSafety';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { usePullRefresh, refreshControl } from '../hooks/usePullRefresh';
import { dateLocale } from '../i18n';

const MESSAGE_PAGE = 40;
const NO_BLOCK = { messages: false, calls: false };

function sameBlock(prev, next) {
  const messages = Boolean(next?.messages);
  const calls = Boolean(next?.calls);
  return prev.messages === messages && prev.calls === calls ? prev : { messages, calls };
}

const QUICK_REPLIES = {
  buyer: [
    'chatScreen.quick.buyerAvailable',
    'chatScreen.quick.buyerFinalPrice',
    'chatScreen.quick.buyerMorePhotos',
    'chatScreen.quick.buyerWhereMeet',
    'chatScreen.quick.buyerWhenFree',
  ],
  seller: [
    'chatScreen.quick.sellerAvailable',
    'chatScreen.quick.sellerNegotiable',
    'chatScreen.quick.sellerWhenCome',
    'chatScreen.quick.sellerPublicPlace',
    'chatScreen.quick.sellerSold',
  ],
  scheduled: [
    'chatScreen.quick.onMyWay',
    'chatScreen.quick.reached',
    'chatScreen.quick.runningLate',
    'chatScreen.quick.changeTime',
  ],
  completed: ['chatScreen.quick.thankYou', 'chatScreen.quick.greatDealing'],
};

function quickRepliesFor(role, deal) {
  if (deal?.state === 'scheduled') return QUICK_REPLIES.scheduled;
  if (deal?.state === 'completed') return QUICK_REPLIES.completed;
  return QUICK_REPLIES[role] || QUICK_REPLIES.buyer;
}

const DEAL_SOURCES = {
  chat_signal: 'chatScreen.deal.source.chatSignal',
  auto_signals: 'chatScreen.deal.source.autoSignals',
  buyer_confirmed: 'chatScreen.deal.source.buyerConfirmed',
  seller_confirmed: 'chatScreen.deal.source.sellerConfirmed',
  seller_sold: 'chatScreen.deal.source.sellerSold',
};

/** Banner copy and buttons for the chat deal state; buttons are only a fallback to auto-detection. */
function dealBannerContent(deal, t) {
  if (!deal) return null;
  const isBuyer = deal.role === 'buyer';
  if (deal.state === 'scheduled') {
    return isBuyer
      ? {
          icon: 'calendar-outline',
          title: t('chatScreen.deal.meetupConfirmed'),
          text: t('chatScreen.deal.buyerScheduledText'),
          actions: [
            { key: 'completed', label: t('chatScreen.deal.yesGotIt'), primary: true },
            { key: 'no_show', label: t('chatScreen.deal.didntHappen') },
          ],
        }
      : {
          icon: 'calendar-outline',
          title: t('chatScreen.deal.meetupConfirmed'),
          text: t('chatScreen.deal.sellerScheduledText'),
          actions: [
            { key: 'completed', label: t('chatScreen.deal.dealDone'), primary: true },
            { key: 'no_show', label: t('chatScreen.deal.buyerNoShow') },
          ],
        };
  }
  if (deal.state === 'completed') {
    return {
      icon: 'checkmark-done-outline',
      title: t('chatScreen.deal.completed'),
      text: DEAL_SOURCES[deal.source] ? t(DEAL_SOURCES[deal.source]) : t('chatScreen.deal.completeText'),
      actions: isBuyer && !deal.reviewed ? [{ key: 'review', label: t('chatScreen.deal.rateSeller'), primary: true }] : [],
    };
  }
  if (deal.state === 'no_show') {
    const againstMe = deal.noShowBy === deal.role;
    return {
      icon: 'alert-circle-outline',
      title: t('chatScreen.deal.noShowTitle'),
      text: againstMe ? t('chatScreen.deal.noShowAgainstMe') : t('chatScreen.deal.noShowByMe'),
      actions: [],
    };
  }
  return null;
}

function formatTime(dateValue) {
  if (!dateValue) return '';
  return new Date(dateValue)
    .toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    .replace(/^0/, '');
}

function dayKey(dateValue) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDayLabel(dateValue, t) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  const start = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((start(new Date()) - start(date)) / 86400000);
  if (diffDays === 0) return t('chatScreen.today');
  if (diffDays === 1) return t('chatScreen.yesterday');
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString(dateLocale(), { weekday: 'long' });
  }
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(dateLocale(), {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  });
}

function buildChatRows(messages, t) {
  const rows = [];
  let lastDay = '';
  messages.forEach((message) => {
    const key = dayKey(message.createdAt);
    if (key && key !== lastDay) {
      rows.push({
        type: 'date',
        id: `day-${key}`,
        label: formatDayLabel(message.createdAt, t),
      });
      lastDay = key;
    }
    rows.push({ type: 'message', id: String(message.id), message });
  });
  return rows.reverse();
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function callLogCopy(message, t) {
  const status = message.callStatus;
  const isMe = message.sender === 'me';
  const missed = status === 'missed' || (status === 'cancelled' && !isMe);
  const declined = status === 'rejected';
  if (missed) {
    return { title: t('chatScreen.callLog.missed'), detail: t('chatScreen.callLog.noAnswer'), tone: 'missed' };
  }
  if (declined) {
    return {
      title: t('chatScreen.callLog.voiceCall'),
      detail: isMe ? t('chatScreen.callLog.declined') : t('chatScreen.callLog.youDeclined'),
      tone: 'declined',
    };
  }
  if (status === 'cancelled') {
    return { title: t('chatScreen.callLog.voiceCall'), detail: t('chatScreen.callLog.cancelled'), tone: 'cancelled' };
  }
  return { title: t('chatScreen.callLog.voiceCall'), detail: message.durationLabel || '0:00', tone: 'answered' };
}

const VIEW_WINDOW_MS = 5000;

function mapMessage(message) {
  return {
    id: message.id,
    sender: message.mine ? 'me' : 'them',
    text: message.text,
    time: formatTime(message.createdAt),
    createdAt: message.createdAt,
    read: Boolean(message.viewedAt),
    viewedAt: message.viewedAt || null,
    edited: Boolean(message.editedAt),
    deleted: Boolean(message.deleted),
    safetyFlag: message.safetyFlag || '',
    kind: message.kind || 'text',
    callStatus: message.call?.status || '',
    offer: message.offer || null,
    spot: message.spot?.id ? message.spot : null,
    durationLabel: formatDuration(message.call?.durationSec || message.audio?.durationSec),
    audioUrl: message.audio?.url ? resolveMediaUrl(message.audio.url) : '',
    reply: message.reply
      ? {
          id: message.reply.id,
          text: message.reply.text || '',
          mine: Boolean(message.reply.mine),
          deleted: Boolean(message.reply.deleted),
        }
      : null,
  };
}

const OFFER_COPY = {
  offer: ['dealRoom.msg.youOffered', 'dealRoom.msg.theyOffered'],
  counter: ['dealRoom.msg.youCountered', 'dealRoom.msg.theyCountered'],
  accept: ['dealRoom.msg.youAccepted', 'dealRoom.msg.theyAccepted'],
  reject: ['dealRoom.msg.youDeclined', 'dealRoom.msg.theyDeclined'],
};

function offerChipText(message, t) {
  const keys = OFFER_COPY[message.offer?.action] || OFFER_COPY.offer;
  return t(keys[message.sender === 'me' ? 0 : 1], { price: formatPrice(message.offer?.amount) });
}

function seenWindowOpen(message, now) {
  if (!message?.viewedAt) return true;
  return now - new Date(message.viewedAt).getTime() <= VIEW_WINDOW_MS;
}

function messagePowers(message, now) {
  if (!message || message.deleted) {
    return { copy: false, reply: false, edit: false, deleteMe: false, deleteAll: false };
  }
  const mine = message.sender === 'me';
  const open = seenWindowOpen(message, now);
  return {
    copy: message.kind === 'text',
    reply: message.kind !== 'call',
    edit: mine && open && message.kind === 'text',
    deleteAll: mine && !message.viewedAt && message.kind !== 'call',
    deleteMe: mine ? open : true,
  };
}

function SwipeReply({ enabled, onReply, mine, children }) {
  const drag = useRef(new Animated.Value(0)).current;
  const enabledRef = useRef(enabled);
  const replyRef = useRef(onReply);
  enabledRef.current = enabled;
  replyRef.current = onReply;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        enabledRef.current && gesture.dx > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
      onPanResponderMove: (_, gesture) => {
        drag.setValue(Math.max(0, Math.min(68, gesture.dx)));
      },
      onPanResponderRelease: (_, gesture) => {
        if (enabledRef.current && gesture.dx > 52) replyRef.current?.();
        Animated.spring(drag, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 0 }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(drag, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 0 }).start();
      },
    })
  ).current;

  return (
    <View style={[stylesSwipe.wrap, mine ? stylesSwipe.mine : stylesSwipe.theirs]}>
      <Animated.View
        style={[
          stylesSwipe.icon,
          {
            opacity: drag.interpolate({ inputRange: [0, 48], outputRange: [0, 1], extrapolate: 'clamp' }),
          },
        ]}
      >
        <Icon name="arrow-undo" size={18} color="#8696A0" />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: drag }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const stylesSwipe = {
  wrap: {
    maxWidth: '82%',
    position: 'relative',
    flexDirection: 'row',
  },
  theirs: { alignSelf: 'flex-start' },
  mine: { alignSelf: 'flex-end' },
  icon: {
    position: 'absolute',
    left: 4,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
};

function Avatar({ size = 40, styles, imageUrl, name }) {
  const [failed, setFailed] = useState(false);
  const letter = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const showImage = Boolean(imageUrl) && !failed;
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      {showImage ? (
        <Image
          source={{ uri: imageUrl }}
          style={styles.avatarImage}
          onError={() => setFailed(true)}
        />
      ) : (
        <Text style={[styles.avatarLetter, { fontSize: Math.round(size * 0.42) }]}>{letter}</Text>
      )}
    </View>
  );
}

function CallLogBubble({ message, styles, onPress }) {
  const { t } = useTranslation();
  const copy = callLogCopy(message, t);
  const missed = copy.tone === 'missed';
  const iconColor = missed ? '#EF4444' : copy.tone === 'answered' ? '#22C55E' : '#F59E0B';
  return (
    <Pressable onPress={onPress} style={styles.callLog}>
      <View style={[styles.callLogIcon, { backgroundColor: iconColor }]}>
        <Icon
          name="call"
          size={16}
          color="#FFFFFF"
          style={copy.tone === 'answered' ? undefined : styles.callLogIconHangup}
        />
      </View>
      <View style={styles.callLogText}>
        <Text style={styles.callLogTitle}>{copy.title}</Text>
        <Text style={styles.callLogDetail}>{copy.detail}</Text>
      </View>
    </Pressable>
  );
}

function presenceLabel(presence, t) {
  if (!presence) return '';
  if (presence.typing) return t('chatScreen.typing');
  if (presence.online) return t('chatScreen.online');
  if (!presence.lastSeenAt) return '';
  const date = new Date(presence.lastSeenAt);
  if (Number.isNaN(date.getTime())) return '';
  const time = formatTime(date);
  const start = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((start(new Date()) - start(date)) / 86400000);
  if (diffDays === 0) return time;
  if (diffDays === 1) return t('chatScreen.lastSeenYesterday', { time });
  return date.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
}

function MessageBody({ text, isMe, styles, onLinkPress, time, read, edited }) {
  const { t } = useTranslation();
  const parts = splitTextWithUrls(text);
  return (
    <View>
      <View style={styles.textWrap}>
      <Text style={isMe ? styles.bubbleTextMe : styles.bubbleTextThem}>
        {parts.map((part, index) => {
          if (part.type !== 'url') {
            return <Text key={`t-${index}`}>{part.value}</Text>;
          }
          return (
            <Text
              key={`u-${index}`}
              style={isMe ? styles.linkMe : styles.linkThem}
              onPress={() => onLinkPress?.(part.href, isTrustedChatUrl(part.href))}
            >
              {part.value}
            </Text>
          );
        })}
      </Text>
      </View>
      <View style={styles.timeRow}>
        {edited ? <Text style={styles.editedLabel}>{t('chatScreen.edited')}</Text> : null}
        <Text style={styles.timeLabel}>{time}</Text>
        {isMe ? (
          <Icon
            name="checkmark-done"
            size={15}
            color={read ? '#53BDEB' : 'rgba(233,237,239,0.7)'}
          />
        ) : null}
      </View>
    </View>
  );
}

export default function ChatScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const keyboardOverlap = useKeyboardOverlap();
  const contactName = route?.params?.name || t('chatScreen.defaultName');
  const chatId = route?.params?.chatId;
  const historyKey = (Array.isArray(route?.params?.chatIds) && route.params.chatIds.length
    ? route.params.chatIds
    : [chatId]
  )
    .filter(Boolean)
    .join(',');
  const listing = route?.params?.listing;
  const otherUserId = route?.params?.otherUserId;
  const contactImage = route?.params?.image;
  const listingId = listing?.id || listing?._id;
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [linkAlert, setLinkAlert] = useState(null);
  const [sendAlert, setSendAlert] = useState(null);
  const [alertConfig, setAlertConfig] = useState(null);
  const [presence, setPresence] = useState(null);
  const [recording, setRecording] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [menuMessage, setMenuMessage] = useState(null);
  const [menuMode, setMenuMode] = useState('actions');
  const [now, setNow] = useState(Date.now());
  const [recordMs, setRecordMs] = useState(0);
  const [sendingVoice, setSendingVoice] = useState(false);
  const captureRef = useRef(null);
  const [peer, setPeer] = useState(null);
  const [chatListing, setChatListing] = useState(null);
  const [deal, setDeal] = useState(null);
  const [dealBusy, setDealBusy] = useState(false);
  const [offer, setOffer] = useState(null);
  const [meetup, setMeetup] = useState(null);
  const [spotBusy, setSpotBusy] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [myRole, setMyRole] = useState('');
  const [block, setBlock] = useState(NO_BLOCK);
  const [blockedBy, setBlockedBy] = useState(NO_BLOCK);
  const [blockSheet, setBlockSheet] = useState(null);
  const [blockBusy, setBlockBusy] = useState(false);
  const typingSentAtRef = useRef(0);
  const typingStopRef = useRef(null);
  const seenMessageIdsRef = useRef(new Set());
  const messagesReadyRef = useRef(false);
  const messagesSigRef = useRef('');
  const storesRef = useRef(new Map());
  const pagingRef = useRef(new Map());
  const pollsInFlightRef = useRef(0);
  const loadingOlderRef = useRef(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const chatRows = useMemo(() => buildChatRows(messages, t), [messages, t]);
  const listRef = useRef(null);
  const lastMessageIdRef = useRef('');
  const stickToBottomRef = useRef(true);

  const scrollToLatest = useCallback((animated = true) => {
    requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated });
    });
  }, []);

  const publishMessages = useCallback(() => {
    const raw = [];
    const seen = new Set();
    storesRef.current.forEach((store) => {
      store.forEach((message) => {
        const id = String(message.id);
        if (seen.has(id)) return;
        seen.add(id);
        raw.push(message);
      });
    });
    raw.sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    const next = raw.map(mapMessage);
    const freshText = next.filter(
      (message) =>
        message.sender === 'them' &&
        message.kind !== 'call' &&
        !seenMessageIdsRef.current.has(String(message.id))
    );
    next.forEach((message) => seenMessageIdsRef.current.add(String(message.id)));
    if (messagesReadyRef.current && freshText.length > 0) {
      const newest = freshText[freshText.length - 1];
      playNewMessageSound(chatId, newest.createdAt);
    }
    messagesReadyRef.current = true;
    const signature = next
      .map((message) => `${message.id}:${message.text}:${message.read}:${message.edited}:${message.deleted}:${message.kind}`)
      .join('|');
    if (signature !== messagesSigRef.current) {
      messagesSigRef.current = signature;
      setMessages(next);
    }
  }, [chatId]);

  const applyMessagePages = useCallback((ids, results) => {
    setLoaded(true);
    let data = null;
    results.forEach((result, index) => {
      if (result.error || !result.data) return;
      if (!data) data = result.data;
      const id = ids[index];
      const page = result.data.messages || [];
      const store = storesRef.current.get(id) || new Map();
      // Anything inside the latest window that the server no longer returns was deleted for me.
      const windowStart = result.data.hasMore && page.length
        ? new Date(page[0].createdAt || 0).getTime()
        : -Infinity;
      const pageIds = new Set(page.map((message) => String(message.id)));
      store.forEach((message, key) => {
        if (!pageIds.has(key) && new Date(message.createdAt || 0).getTime() >= windowStart) store.delete(key);
      });
      page.forEach((message) => store.set(String(message.id), message));
      storesRef.current.set(id, store);
      if (!pagingRef.current.get(id)?.olderLoaded) {
        pagingRef.current.set(id, { hasMore: Boolean(result.data.hasMore), olderLoaded: false });
      }
    });
    if (!data) return;
    publishMessages();
    if (data.presence) setPresence(data.presence);
    if (data.peer) setPeer(data.peer);
    if (data.listing) setChatListing(data.listing);
    if (data.myRole) setMyRole(data.myRole);
    if (data.block) setBlock((prev) => sameBlock(prev, data.block));
    if (data.blockedBy) setBlockedBy((prev) => sameBlock(prev, data.blockedBy));
    const nextDeal = data.deal || null;
    setDeal((prev) => (JSON.stringify(prev) === JSON.stringify(nextDeal) ? prev : nextDeal));
    const nextOffer = data.offer || null;
    setOffer((prev) => (JSON.stringify(prev) === JSON.stringify(nextOffer) ? prev : nextOffer));
    const nextMeetup = data.meetup || null;
    setMeetup((prev) => (JSON.stringify(prev) === JSON.stringify(nextMeetup) ? prev : nextMeetup));
  }, [publishMessages]);

  const shownCachedRef = useRef(false);

  const loadMessages = useCallback(async () => {
    const ids = historyKey.split(',').filter(Boolean);
    if (!ids.length) return;
    const calls = ids.map((id) => () => api.getMessages(id, { limit: MESSAGE_PAGE }));
    pollsInFlightRef.current += 1;
    if (shownCachedRef.current) {
      applyMessagePages(ids, await Promise.all(calls.map((call) => call())));
    } else {
      // First open only: paint the last copy from this session at once, then the fresh page.
      shownCachedRef.current = true;
      await cachedThenFresh(calls, (results) => applyMessagePages(ids, results));
    }
    pollsInFlightRef.current -= 1;
  }, [historyKey, applyMessagePages]);

  const loadOlderMessages = useCallback(async () => {
    if (loadingOlderRef.current) return;
    const targets = [...pagingRef.current.entries()].filter(([, paging]) => paging.hasMore);
    if (!targets.length) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const results = await Promise.all(
      targets.map(([id]) => {
        let oldest = null;
        storesRef.current.get(id)?.forEach((message) => {
          if (!oldest || new Date(message.createdAt || 0) < new Date(oldest.createdAt || 0)) oldest = message;
        });
        return oldest
          ? api.getMessages(id, { limit: MESSAGE_PAGE, before: oldest.id })
          : Promise.resolve({ data: { messages: [], hasMore: false } });
      })
    );
    results.forEach((result, index) => {
      if (result.error || !result.data) return;
      const [id] = targets[index];
      const store = storesRef.current.get(id) || new Map();
      (result.data.messages || []).forEach((message) => {
        seenMessageIdsRef.current.add(String(message.id));
        store.set(String(message.id), message);
      });
      storesRef.current.set(id, store);
      pagingRef.current.set(id, { hasMore: Boolean(result.data.hasMore), olderLoaded: true });
    });
    publishMessages();
    loadingOlderRef.current = false;
    setLoadingOlder(false);
  }, [publishMessages]);

  const rememberMessage = useCallback((message) => {
    if (!chatId || !message?.id) return;
    const store = storesRef.current.get(chatId) || new Map();
    store.set(String(message.id), message);
    storesRef.current.set(chatId, store);
  }, [chatId]);

  const forgetMessage = useCallback((messageId) => {
    storesRef.current.forEach((store) => store.delete(String(messageId)));
  }, []);

  const { refreshing, onRefresh } = usePullRefresh(loadMessages);

  useEffect(() => {
    seenMessageIdsRef.current = new Set();
    messagesReadyRef.current = false;
    messagesSigRef.current = '';
    storesRef.current = new Map();
    pagingRef.current = new Map();
    setLoaded(false);
    lastMessageIdRef.current = '';
    if (!historyKey) return undefined;
    loadMessages();
    return undefined;
  }, [historyKey, loadMessages]);

  useFocusEffect(
    useCallback(() => {
      if (!historyKey) return undefined;
      const ids = new Set(historyKey.split(',').filter(Boolean));
      let queued = false;
      let running = false;
      let active = true;
      const refresh = async () => {
        if (!active) return;
        queued = true;
        if (running) return;
        running = true;
        while (queued && active) {
          // Wait out a load that started before this update arrived.
          while (pollsInFlightRef.current > 0 && active) {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          if (!active) break;
          queued = false;
          await loadMessages();
        }
        running = false;
      };
      if (messagesReadyRef.current) refresh();
      const stopLive = watchLive({
        events: ['chat:update'],
        match: (payload) => ids.has(String(payload.chatId)),
        refresh,
        liveMs: 45000,
        fallbackMs: 6000,
      });
      let typingTimer = null;
      const offTyping = onRealtime('chat:typing', (payload) => {
        if (!ids.has(String(payload.chatId))) return;
        clearTimeout(typingTimer);
        setPresence((prev) => ({ ...(prev || {}), typing: Boolean(payload.typing) }));
        if (payload.typing) {
          typingTimer = setTimeout(() => setPresence((prev) => (prev ? { ...prev, typing: false } : prev)), 4000);
        }
      });
      return () => {
        active = false;
        stopLive();
        offTyping();
        clearTimeout(typingTimer);
      };
    }, [historyKey, loadMessages])
  );

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last) return;
    const id = String(last.id);
    if (id === lastMessageIdRef.current) return;
    const isFirst = lastMessageIdRef.current === '';
    const mine = last.sender === 'me';
    lastMessageIdRef.current = id;
    if (isFirst || mine || stickToBottomRef.current) {
      stickToBottomRef.current = true;
      scrollToLatest(!isFirst);
    }
  }, [messages, scrollToLatest]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const showSub = Keyboard.addListener(showEvent, () => {
      if (stickToBottomRef.current) scrollToLatest(true);
    });
    return () => showSub.remove();
  }, [scrollToLatest]);

  useFocusEffect(
    useCallback(() => {
      setActiveChatId(chatId);
      dismissChatAlerts(chatId);
      loadMessages();
      requireCallSetup().catch(() => {});
      return () => setActiveChatId('');
    }, [chatId, loadMessages])
  );

  const applyBlock = async (flags) => {
    const targetId = peer?.id || otherUserId;
    if (!targetId) return;
    setBlockBusy(true);
    const { error } = flags
      ? await api.blockUser(targetId, flags)
      : await api.unblockUser(targetId);
    setBlockBusy(false);
    if (error) {
      setBlockSheet(null);
      setAlertConfig(
        showErrorAlert({
          title: flags ? t('chatScreen.alerts.couldNotBlock') : t('chatScreen.alerts.couldNotUnblock'),
          message: typeof error === 'string' ? error : t('chatScreen.alerts.tryAgain'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    setBlock(flags ? { messages: Boolean(flags.messages), calls: Boolean(flags.calls) } : NO_BLOCK);
    setBlockSheet(null);
    loadMessages();
  };

  const startCall = () => {
    if (block.calls) {
      setAlertConfig({
        type: 'warning',
        title: t('chatScreen.alerts.callsBlocked'),
        message: t('chatScreen.alerts.callsBlockedMessage', { name: shownName }),
        primaryButton: {
          text: t('chatScreen.alerts.manageBlock'),
          onPress: () => {
            setAlertConfig(null);
            setBlockSheet('block');
          },
        },
        secondaryButton: { text: t('chatScreen.alerts.cancel'), onPress: () => setAlertConfig(null) },
      });
      return;
    }
    if (blockedBy.calls) {
      setAlertConfig(
        showErrorAlert({
          title: t('chatScreen.alerts.youAreBlocked'),
          message: t('chatScreen.alerts.blockedCallsMessage', { name: shownName }),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    if (!chatId) {
      setAlertConfig(
        showErrorAlert({
          title: t('chatScreen.alerts.callUnavailable'),
          message: t('chatScreen.alerts.callUnavailableMessage'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    navigation.navigate(ROUTES.CALL, {
      chatId,
      name: shownName,
      image: shownImage,
      listing: shownListing
        ? {
            id: pinnedId,
            title: pinnedTitle || shownListing.title || '',
            price: shownListing.price,
            photos: shownListing.photos || [],
            location: shownListing.location || '',
            coordinates: shownListing.coordinates || null,
          }
        : undefined,
    });
  };

  const openExternalLink = useCallback(async (url) => {
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (canOpen) {
        await Linking.openURL(url);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleLinkPress = useCallback((url, trusted) => {
    if (trusted) {
      openExternalLink(url);
      return;
    }
    setLinkAlert({
      mode: 'open',
      url,
      title: EXTERNAL_LINK_WARNING.title,
      message: `${EXTERNAL_LINK_WARNING.message}\n\n${url}`,
    });
  }, [openExternalLink]);

  const onDraftChange = (text) => {
    setDraft(text);
    if (!chatId) return;
    const active = Boolean(text.trim());
    const now = Date.now();
    if (active && now - typingSentAtRef.current > 2000) {
      typingSentAtRef.current = now;
      api.setTyping(chatId, true).catch(() => {});
    }
    if (typingStopRef.current) clearTimeout(typingStopRef.current);
    typingStopRef.current = setTimeout(() => {
      api.setTyping(chatId, false).catch(() => {});
    }, active ? 2500 : 0);
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const sendMessage = useCallback(async (value, replyId) => {
    if (!value || !chatId) return;
    setDraft('');
    setReplyingTo(null);
    api.setTyping(chatId, false).catch(() => {});
    const { data, error } = await api.sendMessage(chatId, value, { replyTo: replyId || undefined });
    if (data?.message && typeof data.message === 'object') {
      rememberMessage(data.message);
      setMessages((prev) => [...prev, mapMessage(data.message)]);
      return;
    }
    setDraft(value);
    if (data?.code === 'MESSAGES_BLOCKED') setBlockedBy((prev) => ({ ...prev, messages: true }));
    if (data?.code === 'YOU_BLOCKED_MESSAGES') setBlock((prev) => ({ ...prev, messages: true }));
    const serverMsg =
      (typeof data?.message === 'string' && data.message) ||
      (typeof error === 'string' && error) ||
      t('chatScreen.alerts.sendFailed');
    setAlertConfig(
      showErrorAlert({
        title: data?.code === 'MESSAGES_BLOCKED' ? t('chatScreen.alerts.youAreBlocked') : t('chatScreen.alerts.messageNotSent'),
        message: serverMsg,
        onConfirm: () => setAlertConfig(null),
      })
    );
  }, [chatId, rememberMessage, t]);

  const saveEdit = async (value) => {
    if (!editing || !chatId) return;
    setDraft('');
    const { data, error } = await api.editMessage(chatId, editing.id, value);
    if (data?.message && typeof data.message === 'object') {
      rememberMessage(data.message);
      const next = mapMessage(data.message);
      setMessages((prev) => prev.map((item) => (item.id === next.id ? next : item)));
      setEditing(null);
      return;
    }
    setDraft(value);
    setAlertConfig(
      showErrorAlert({
        title: t('chatScreen.alerts.couldNotEdit'),
        message:
          (typeof data?.message === 'string' && data.message) ||
          (typeof error === 'string' && error) ||
          t('chatScreen.alerts.cannotEditAnymore'),
        onConfirm: () => setAlertConfig(null),
      })
    );
  };

  const send = async (text) => {
    const value = text.trim();
    if (!value || !chatId) return;
    if (editing) {
      await saveEdit(value);
      return;
    }

    if (messageHasExternalUrl(value)) {
      setLinkAlert({
        mode: 'send',
        pendingSend: value,
        title: t('chatScreen.alerts.sendingLinkTitle'),
        message: t('chatScreen.alerts.sendingLinkMessage'),
      });
      return;
    }

    await sendMessage(value, replyingTo?.id);
  };

  const beginReply = (message) => {
    if (!message || message.deleted) return;
    setEditing(null);
    setMenuMessage(null);
    setReplyingTo(message);
  };

  const beginEdit = (message) => {
    setReplyingTo(null);
    setMenuMessage(null);
    setEditing(message);
    setDraft(message.text || '');
  };

  const copyMessage = async (message) => {
    setMenuMessage(null);
    if (!message?.text) return;
    await Clipboard.setStringAsync(message.text);
  };

  const removeMessage = async (message, scope) => {
    setMenuMessage(null);
    if (!chatId || !message) return;
    const { data, error } = await api.deleteMessage(chatId, message.id, scope);
    if (error || (data?.message && typeof data.message === 'string' && !data.id)) {
      setAlertConfig(
        showErrorAlert({
          title: t('chatScreen.alerts.couldNotDelete'),
          message: (typeof data?.message === 'string' && data.message) || error || t('chatScreen.alerts.tryAgainShort'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    if (scope === 'me') {
      forgetMessage(message.id);
      setMessages((prev) => prev.filter((item) => item.id !== message.id));
      return;
    }
    if (data?.message && typeof data.message === 'object') {
      rememberMessage(data.message);
      const next = mapMessage(data.message);
      setMessages((prev) => prev.map((item) => (item.id === next.id ? next : item)));
    }
  };

  const showVoiceError = (message) => {
    setRecording(false);
    setRecordMs(0);
    setSendingVoice(false);
    setAlertConfig(
      showErrorAlert({
        title: t('chatScreen.voiceMessage'),
        message,
        onConfirm: () => setAlertConfig(null),
      })
    );
  };

  const handleMic = () => {
    if (recording || sendingVoice || editing) return;
    setRecordMs(0);
    setRecording(true);
  };

  const cancelRecording = async () => {
    try {
      await captureRef.current?.cancel();
    } catch {
      /* already stopped */
    }
    setRecording(false);
    setRecordMs(0);
  };

  const sendRecording = async () => {
    if (!chatId || !captureRef.current || sendingVoice) return;
    setSendingVoice(true);
    try {
      const result = await captureRef.current.finish();
      setRecording(false);
      if (!result?.uri) {
        showVoiceError(t('chatScreen.alerts.recordingTooShort'));
        return;
      }
      const uploaded = await uploadMediaUri(result.uri, 'voice');
      if (uploaded.error || !uploaded.url) {
        showVoiceError(uploaded.error || t('chatScreen.alerts.voiceUploadFailed'));
        return;
      }
      const { data, error } = await api.sendVoiceMessage(chatId, {
        audioUrl: uploaded.url,
        durationSec: result.durationSec,
        replyTo: replyingTo?.id,
      });
      if (data?.message && typeof data.message === 'object') {
        setReplyingTo(null);
        rememberMessage(data.message);
        setMessages((prev) => [...prev, mapMessage(data.message)]);
        return;
      }
      const serverMsg =
        (typeof data?.message === 'string' && data.message) ||
        (typeof error === 'string' && error) ||
        t('chatScreen.alerts.voiceSendFailed');
      showVoiceError(serverMsg);
    } catch (error) {
      showVoiceError(error?.message || t('chatScreen.alerts.voiceSendFailed'));
    } finally {
      setSendingVoice(false);
      setRecordMs(0);
    }
  };

  const handleDealOutcome = async (outcome, confirmed = false) => {
    if (!deal?.chatId || dealBusy) return;
    if (outcome === 'no_show' && !confirmed) {
      setAlertConfig({
        ...showWarningAlert({
          title: t('chatScreen.alerts.noShowConfirmTitle'),
          message: t('chatScreen.alerts.noShowConfirmMessage'),
          onConfirm: () => {
            setAlertConfig(null);
            handleDealOutcome('no_show', true);
          },
          onCancel: () => setAlertConfig(null),
        }),
      });
      return;
    }
    setDealBusy(true);
    const { error, data } = await api.setDealOutcome(deal.chatId, outcome);
    setDealBusy(false);
    if (error) {
      setAlertConfig(
        showErrorAlert({
          title: t('chatScreen.alerts.dealUpdateFailed'),
          message: (typeof data?.message === 'string' && data.message) || t('chatScreen.alerts.tryAgainMoment'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    loadMessages();
  };

  const openDealReview = () => {
    const item = chatListing || listing || {};
    navigation.navigate(ROUTES.RATE_REVIEW, {
      listing: {
        id: item.id || item._id || listingId,
        title: item.title || '',
        photos: (item.photos || []).slice(0, 1),
        sellerType: deal?.sellerType,
        shopId: deal?.shopId,
      },
      seller: { id: deal?.sellerId },
      chatId: deal?.chatId || chatId,
      meetupSpot: deal?.meetupSpot && !deal.meetupSpot.feedback ? deal.meetupSpot : null,
    });
  };

  const openSafeSpots = (params = {}) =>
    navigation.navigate(ROUTES.SAFE_MEETUP_SPOTS, { chatId, ...params });

  const meetHere = async (spot) => {
    setSpotBusy(`meet:${spot.id}`);
    const { error, data } = await api.confirmMeetup(chatId, { spotId: spot.id });
    setSpotBusy('');
    if (error) {
      setAlertConfig(
        showErrorAlert({
          title: t('chatScreen.spot.confirmFailed'),
          message: (typeof data?.message === 'string' && data.message) || t('chatScreen.alerts.tryAgainMoment'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    loadMessages();
  };

  const rateSpot = async (safe) => {
    const spot = deal?.meetupSpot;
    if (!spot) return;
    setSpotBusy('rate');
    const { error } = await api.rateMeetupSpot(spot.id, { chatId: deal.chatId || chatId, safe });
    setSpotBusy('');
    if (error) {
      setAlertConfig(
        showErrorAlert({
          title: t('chatScreen.spot.rateFailed'),
          message: t('chatScreen.alerts.tryAgainMoment'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    loadMessages();
  };

  const dealBanner = dealBannerContent(deal, t);
  const messagesBlocked = block.messages || blockedBy.messages;
  const shownListing = chatListing || listing;
  const peerShop = peer?.shop;
  const shownName = peerShop?.name || peer?.name || contactName;
  const shownImage = resolveMediaUrl(peerShop?.logo || peer?.avatarUrl || '') || contactImage || '';
  const pinnedTitle = shownListing?.title || '';
  const pinnedPrice = shownListing?.price != null ? formatPrice(shownListing.price) : '';
  const pinnedImage = shownListing?.photos?.[0] ? resolveMediaUrl(shownListing.photos[0]) : '';
  const pinnedId = shownListing?.id || shownListing?._id || listingId;
  const openPinnedItem = () =>
    pinnedId &&
    openItemDetail(navigation, {
      listingId: pinnedId,
      item: shownListing,
      sharedId: pinnedId,
    });
  const showOfferError = (message) =>
    setAlertConfig(
      showErrorAlert({
        title: t('dealRoom.failedTitle'),
        message,
        onConfirm: () => setAlertConfig(null),
      })
    );

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      <ThemeStatusBar variant="header" />
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <View style={styles.headerTop}>
          <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.iconBtn}>
            <Icon name="chevron-back" size={26} color={colors.onGradient} />
          </Pressable>

          <Pressable
            style={styles.contactWrap}
            disabled={!peerShop}
            onPress={() => navigation.navigate(ROUTES.SHOP_PROFILE, { shopId: peerShop.id })}
          >
            <Avatar size={42} styles={styles} imageUrl={shownImage} name={shownName} />
            <View style={styles.contactText}>
              <View style={styles.contactNameRow}>
                <Text style={styles.contactName} numberOfLines={1}>{shownName}</Text>
                {peerShop ? <Icon name="storefront" size={12} color={colors.onGradient} /> : null}
              </View>
              <Text
                style={[
                  styles.contactStatus,
                  (presence?.online || presence?.typing) && styles.contactStatusLive,
                ]}
                numberOfLines={1}
              >
                {presenceLabel(presence, t)}
              </Text>
            </View>
          </Pressable>

          <View style={styles.headerActions}>
            {!messagesBlocked ? (
              <Pressable
                hitSlop={10}
                style={styles.iconBtn}
                onPress={() => openSafeSpots()}
                accessibilityLabel={t('chatScreen.spot.pickA11y')}
              >
                <Icon name="shield-checkmark-outline" size={22} color={colors.onGradient} />
              </Pressable>
            ) : null}
            <Pressable
              hitSlop={10}
              style={styles.iconBtn}
              onPress={startCall}
            >
              <Icon name="call-outline" size={22} color={colors.onGradient} />
            </Pressable>
            <Pressable
              hitSlop={10}
              style={styles.iconBtn}
              onPress={() => setBlockSheet('menu')}
            >
              <Icon name="ellipsis-vertical" size={22} color={colors.onGradient} />
            </Pressable>
          </View>
        </View>

        {pinnedTitle || pinnedImage ? (
          <View style={styles.pinnedStack}>
            <Pressable
              style={styles.pinnedCard}
              onPress={() =>
                pinnedId &&
                openItemDetail(navigation, {
                  listingId: pinnedId,
                  item: shownListing,
                  sharedId: pinnedId,
                })
              }
            >
              <View style={styles.pinnedThumb}>
                {pinnedImage ? (
                  <Image
                    source={{ uri: pinnedImage }}
                    style={styles.pinnedThumbImage}
                  />
                ) : (
                  <Icon name="image-outline" size={22} color="#8696A0" />
                )}
              </View>
              <View style={styles.pinnedInfo}>
                <Text style={styles.pinnedLabel}>{t('chatScreen.pinnedItem')}</Text>
                <Text
                  style={styles.pinnedTitle}
                  numberOfLines={1}
                >
                  {pinnedTitle || t('chatScreen.item')}
                </Text>
                {pinnedPrice ? (
                  <Text
                    style={styles.pinnedPrice}
                  >
                    {pinnedPrice}
                  </Text>
                ) : null}
              </View>
              <Icon name="chevron-forward" size={18} color="#8696A0" />
            </Pressable>
          </View>
        ) : null}
      </View>

      {!messagesBlocked ? (
        <DealRoomPanel
          offer={offer}
          listing={shownListing}
          onChanged={loadMessages}
          onOpenItem={openPinnedItem}
          onError={showOfferError}
        />
      ) : null}

      {dealBanner ? (
        <View style={styles.dealBanner}>
          <View style={styles.dealBannerRow}>
            <Icon name={dealBanner.icon} size={16} color={colors.icon} />
            <View style={styles.dealBannerCopy}>
              <Text style={styles.dealBannerTitle}>{dealBanner.title}</Text>
              <Text style={styles.safetyBannerText}>{dealBanner.text}</Text>
            </View>
          </View>
          {dealBanner.actions.length ? (
            <View style={styles.dealActions}>
              {dealBanner.actions.map((action) => (
                <Pressable
                  key={action.key}
                  disabled={dealBusy}
                  style={({ pressed }) => [
                    styles.dealBtn,
                    action.primary && styles.dealBtnPrimary,
                    (pressed || dealBusy) && { opacity: 0.6 },
                  ]}
                  onPress={() => (action.key === 'review' ? openDealReview() : handleDealOutcome(action.key))}
                >
                  <Text style={[styles.dealBtnText, action.primary && styles.dealBtnTextPrimary]}>
                    {action.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {deal?.meetupSpot ? (
            <View style={styles.spotDealRow}>
              <Icon
                name={deal.meetupSpot.flagged ? 'warning' : 'location'}
                size={14}
                color={deal.meetupSpot.flagged ? colors.error : '#25D366'}
              />
              <Text style={styles.spotDealText} numberOfLines={2}>
                {deal.meetupSpot.flagged
                  ? t('chatScreen.spot.flaggedPlace', { name: deal.meetupSpot.name })
                  : t('chatScreen.spot.meetingAt', { name: deal.meetupSpot.name, area: deal.meetupSpot.area })}
              </Text>
            </View>
          ) : null}
          {deal?.meetupSpot && !deal.meetupSpot.feedback && deal.state !== 'scheduled' ? (
            <View style={styles.spotDealRow}>
              <Text style={styles.spotDealText}>{t('chatScreen.spot.wasItSafe')}</Text>
              <Pressable
                disabled={Boolean(spotBusy)}
                style={[styles.dealBtn, styles.dealBtnPrimary, spotBusy && { opacity: 0.6 }]}
                onPress={() => rateSpot(true)}
              >
                <Text style={[styles.dealBtnText, styles.dealBtnTextPrimary]}>{t('chatScreen.spot.safeYes')}</Text>
              </Pressable>
              <Pressable
                disabled={Boolean(spotBusy)}
                style={[styles.dealBtn, spotBusy && { opacity: 0.6 }]}
                onPress={() => rateSpot(false)}
              >
                <Text style={styles.dealBtnText}>{t('chatScreen.spot.safeNo')}</Text>
              </Pressable>
            </View>
          ) : null}
          {deal?.meetupSpot?.feedback ? (
            <Text style={styles.safetyBannerText}>{t('chatScreen.spot.thanksFeedback')}</Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.safetyBanner}>
          <Icon name="shield-checkmark-outline" size={16} color={colors.icon} />
          <Text style={styles.safetyBannerText}>{getChatSafetyBanner()}</Text>
        </View>
      )}

      <FlatList
        ref={listRef}
        inverted
        data={chatRows}
        keyExtractor={(row) => row.id}
        initialNumToRender={16}
        maxToRenderPerBatch={12}
        windowSize={11}
        style={styles.messagesContainer}
        contentContainerStyle={styles.messages}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl(colors, refreshing, onRefresh)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        scrollEventThrottle={16}
        onScroll={(event) => {
          stickToBottomRef.current = event.nativeEvent.contentOffset.y < 120;
        }}
        onEndReached={loaded ? loadOlderMessages : undefined}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          loadingOlder ? (
            <View style={styles.olderLoading}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : null
        }
        ListEmptyComponent={
          loaded ? (
            // The inverted list flips this cell through its `style`, which EmptyState ignores.
            <View>
              <EmptyState
                compact
                icon="chatbubble-ellipses-outline"
                title={t('chatScreen.empty.title')}
                body={myRole === 'seller'
                  ? t('chatScreen.empty.sellerBody')
                  : t('chatScreen.empty.buyerBody')}
              />
            </View>
          ) : (
            <View style={styles.chatLoading}>
              <ActivityIndicator color={colors.primary} />
            </View>
          )
        }
        ListHeaderComponent={
          presence?.typing ? (
            <View style={[styles.messageRow, styles.messageRowThem]}>
              <View style={[styles.bubble, styles.bubbleThem, styles.typingBubble]}>
                <Text style={styles.typingText}>{t('chatScreen.typing')}</Text>
              </View>
            </View>
          ) : null
        }
        renderItem={({ item: row }) => {
            if (row.type === 'date') {
              return (
                <View key={row.id} style={styles.dateChip}>
                  <Text style={styles.dateChipText}>{row.label}</Text>
                </View>
              );
            }

            const message = row.message;
            if (message.kind === 'offer' && !message.deleted) {
              const agreed = message.offer?.action === 'accept';
              return (
                <Pressable
                  style={[styles.dateChip, styles.offerChip, agreed && styles.offerChipAgreed]}
                  onPress={agreed ? openPinnedItem : undefined}
                  disabled={!agreed}
                >
                  <Icon
                    name={agreed ? 'checkmark-circle' : message.offer?.action === 'reject' ? 'close-circle-outline' : 'pricetag-outline'}
                    size={14}
                    color={agreed ? '#25D366' : colors.icon}
                  />
                  <Text style={[styles.dateChipText, styles.offerChipText]}>{offerChipText(message, t)}</Text>
                  {agreed ? <Icon name="chevron-forward" size={14} color="#25D366" /> : null}
                  <Text style={styles.offerChipTime}>{message.time}</Text>
                </Pressable>
              );
            }
            if (message.kind === 'spot' && message.spot && !message.deleted) {
              const spot = message.spot;
              const mineSpot = message.sender === 'me';
              const settledHere = meetup?.confirmed && meetup?.spot?.id === spot.id;
              return (
                <View style={[styles.messageRow, mineSpot ? styles.messageRowMe : styles.messageRowThem]}>
                  <View style={[styles.bubble, mineSpot ? styles.bubbleMe : styles.bubbleThem, styles.spotCard]}>
                    <Pressable style={styles.spotHead} onPress={() => openSafeSpots({ focusSpotId: spot.id })}>
                      <View style={styles.spotIcon}>
                        <Icon name="shield-checkmark" size={18} color="#25D366" />
                      </View>
                      <View style={styles.spotHeadText}>
                        <Text style={styles.spotLabel}>{t('chatScreen.spot.label')}</Text>
                        <Text style={styles.spotName} numberOfLines={2}>{spot.name}</Text>
                        <Text style={styles.spotArea} numberOfLines={2}>
                          {[spot.area, spot.address].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                    </Pressable>
                    <View style={styles.spotActions}>
                      <Pressable style={styles.spotBtn} onPress={() => openDirections(spot)}>
                        <Icon name="navigate" size={14} color="#53BDEB" />
                        <Text style={styles.spotBtnText}>{t('chatScreen.spot.directions')}</Text>
                      </Pressable>
                      <Pressable style={styles.spotBtn} onPress={() => shareSpot(spot)}>
                        <Icon name="share-social" size={14} color="#53BDEB" />
                        <Text style={styles.spotBtnText}>{t('chatScreen.spot.share')}</Text>
                      </Pressable>
                      <Pressable style={styles.spotBtn} onPress={() => openSafeSpots({ focusSpotId: spot.id })}>
                        <Icon name="map" size={14} color="#53BDEB" />
                        <Text style={styles.spotBtnText}>{t('chatScreen.spot.map')}</Text>
                      </Pressable>
                    </View>
                    {settledHere ? (
                      <View style={styles.spotAgreed}>
                        <Icon name="checkmark-circle" size={14} color="#25D366" />
                        <Text style={styles.spotAgreedText}>{t('chatScreen.spot.agreed')}</Text>
                      </View>
                    ) : !mineSpot && !messagesBlocked ? (
                      <Pressable
                        disabled={Boolean(spotBusy)}
                        style={[styles.dealBtn, styles.dealBtnPrimary, styles.spotConfirm, spotBusy && { opacity: 0.6 }]}
                        onPress={() => meetHere(spot)}
                      >
                        {spotBusy === `meet:${spot.id}` ? (
                          <ActivityIndicator size="small" color={colors.onPrimary} />
                        ) : (
                          <Text style={[styles.dealBtnText, styles.dealBtnTextPrimary]}>{t('chatScreen.spot.meetHere')}</Text>
                        )}
                      </Pressable>
                    ) : null}
                    <View style={styles.timeRow}>
                      <Text style={styles.timeLabel}>{message.time}</Text>
                    </View>
                  </View>
                </View>
              );
            }
            const isMe = message.sender === 'me';
            const isCall = message.kind === 'call';
            const isVoice = message.kind === 'voice';
            const powers = messagePowers(message, now);
            const hasExternal = !message.deleted && !isCall && !isVoice && messageHasExternalUrl(message.text);
            const quote = message.reply ? (
              <View style={styles.quote}>
                <View style={styles.quoteBar} />
                <View style={styles.quoteBody}>
                  <Text style={styles.quoteName}>{message.reply.mine ? t('chatScreen.you') : shownName}</Text>
                  <Text style={styles.quoteText} numberOfLines={2}>{message.reply.text}</Text>
                </View>
              </View>
            ) : null;
            return (
              <View style={[styles.messageRow, isMe ? styles.messageRowMe : styles.messageRowThem]}>
                <SwipeReply enabled={powers.reply} mine={isMe} onReply={() => beginReply(message)}>
                <Pressable
                  onLongPress={() => {
                    if (!powers.copy && !powers.reply && !powers.edit && !powers.deleteMe && !powers.deleteAll) return;
                    setMenuMode('actions');
                    setMenuMessage(message);
                  }}
                  delayLongPress={280}
                >
                <View style={[styles.bubbleCol, isMe ? styles.bubbleColMe : styles.bubbleColThem]}>
                  {message.deleted ? (
                    <View style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubbleThem, styles.deletedBubble]}>
                      <View style={styles.deletedRow}>
                        <Icon name="ban" size={14} color="rgba(233,237,239,0.65)" />
                        <Text style={styles.deletedText}>
                          {isMe ? t('chatScreen.youDeleted') : t('chatScreen.messageDeleted')}
                        </Text>
                      </View>
                      <View style={styles.timeRow}>
                        <Text style={styles.timeLabel}>{message.time}</Text>
                      </View>
                    </View>
                  ) : isCall ? (
                    <View
                      style={[
                        styles.bubble,
                        isMe ? styles.bubbleMe : styles.bubbleThem,
                        styles.callBubble,
                      ]}
                    >
                      {quote}
                      <CallLogBubble message={message} styles={styles} onPress={startCall} />
                      <View style={styles.timeRow}>
                        <Text style={styles.timeLabel}>{message.time}</Text>
                      </View>
                    </View>
                  ) : isVoice ? (
                    <View style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubbleThem]}>
                      {quote}
                      <VoiceBubble
                        uri={message.audioUrl}
                        durationLabel={message.durationLabel}
                        styles={styles}
                      />
                      <View style={styles.timeRow}>
                        <Text style={styles.timeLabel}>{message.time}</Text>
                        {isMe ? (
                          <Icon
                            name="checkmark-done"
                            size={15}
                            color={message.read ? '#53BDEB' : 'rgba(233,237,239,0.7)'}
                          />
                        ) : null}
                      </View>
                    </View>
                  ) : (
                    <View style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubbleThem]}>
                      {quote}
                      <MessageBody
                        text={message.text}
                        isMe={isMe}
                        styles={styles}
                        onLinkPress={handleLinkPress}
                        time={message.time}
                        read={message.read}
                        edited={message.edited}
                      />
                    </View>
                  )}

                  {hasExternal ? (
                    <View
                      style={[
                        styles.linkWarning,
                        isMe ? styles.linkWarningMe : styles.linkWarningThem,
                      ]}
                    >
                      <Icon
                        name="warning-outline"
                        size={12}
                        color={colors.warning || '#D97706'}
                      />
                      <Text style={styles.linkWarningText}>
                        {t('chatSafety.externalLinkInline')}
                      </Text>
                    </View>
                  ) : null}
                  {message.safetyFlag === 'scam_words' && !message.deleted && !isMe ? (
                    <View
                      style={[
                        styles.linkWarning,
                        isMe ? styles.linkWarningMe : styles.linkWarningThem,
                      ]}
                    >
                      <Icon
                        name="shield-outline"
                        size={12}
                        color={colors.warning || '#D97706'}
                      />
                      <Text style={styles.linkWarningText}>
                        {t('chatSafety.scamWarning')}
                      </Text>
                    </View>
                  ) : null}
                </View>
                </Pressable>
                </SwipeReply>
              </View>
            );
        }}
      />

      {editing || replyingTo ? (
        <View style={styles.composeBanner}>
          <View style={styles.composeBannerBar} />
          <View style={styles.composeBannerText}>
            <Text style={styles.composeBannerTitle}>
              {editing
                ? t('chatScreen.editMessage')
                : replyingTo.sender === 'me'
                  ? t('chatScreen.replyingToYourself')
                  : t('chatScreen.replyingTo', { name: shownName })}
            </Text>
            <Text style={styles.composeBannerBody} numberOfLines={1}>
              {editing ? editing.text : replyingTo.text || (replyingTo.kind === 'voice' ? t('chatScreen.voiceMessage') : t('chatScreen.message'))}
            </Text>
          </View>
          <Pressable
            hitSlop={10}
            onPress={() => {
              if (editing) {
                setEditing(null);
                setDraft('');
              } else {
                setReplyingTo(null);
              }
            }}
          >
            <Icon name="close" size={20} color="#8696A0" />
          </Pressable>
        </View>
      ) : null}
      {messagesBlocked ? (
        <View style={[styles.blockedBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <Icon name="ban" size={18} color="#F87171" />
          <Text style={styles.blockedText}>
            {block.messages
              ? t('chatScreen.youBlockedMessages', { name: shownName })
              : t('chatScreen.blockedMessagesFromYou', { name: shownName })}
          </Text>
          {block.messages ? (
            <Pressable hitSlop={8} onPress={() => setBlockSheet('block')}>
              <Text style={styles.blockedAction}>{t('chatScreen.manage')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {!messagesBlocked && loaded && chatId && !recording && !editing && !draft.trim() ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.quickBar}
          contentContainerStyle={styles.quickBarContent}
        >
          {quickRepliesFor(myRole, deal).map((key) => (
            <Pressable
              key={key}
              style={({ pressed }) => [styles.quickChip, pressed && { opacity: 0.6 }]}
              onPress={() => send(t(key))}
            >
              <Text style={styles.quickChipText}>{t(key)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {messagesBlocked ? null : (
        <View
          style={[
            styles.inputBar,
            { paddingBottom: Math.max(insets.bottom, 6) + (Platform.OS === 'android' ? keyboardOverlap : 0) },
          ]}
        >
          <View style={styles.inputPill}>
            {recording ? (
              <>
                <Pressable onPress={cancelRecording} hitSlop={10} disabled={sendingVoice}>
                  <Icon name="trash-outline" size={22} color="#EF4444" />
                </Pressable>
                <View style={styles.recordMeta}>
                  <View style={styles.recordDot} />
                  <Text style={styles.recordTime}>{formatDuration(recordMs / 1000)}</Text>
                  <Text style={styles.recordHint}>{sendingVoice ? t('chatScreen.sending') : t('chatScreen.recording')}</Text>
                </View>
              </>
            ) : (
              <TextInput
                value={draft}
                onChangeText={onDraftChange}
                placeholder={t('chatScreen.inputPlaceholder')}
                placeholderTextColor="#8696A0"
                style={styles.textInput}
                multiline
                enablesReturnKeyAutomatically
              />
            )}
          </View>
          <Pressable
            hitSlop={8}
            style={styles.roundBtn}
            disabled={sendingVoice}
            onPress={recording ? sendRecording : draft.trim() || editing ? () => send(draft) : handleMic}
          >
            {sendingVoice ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Icon name={recording || draft.trim() || editing ? 'send' : 'mic'} size={22} color="#FFFFFF" />
            )}
          </Pressable>
        </View>
      )}
      {recording ? (
        <VoiceCapture
          captureRef={captureRef}
          onTick={setRecordMs}
          onFailed={showVoiceError}
        />
      ) : null}

      <Modal
        visible={Boolean(menuMessage)}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuMessage(null)}
      >
        <Pressable style={styles.menuBackdrop} onPress={() => setMenuMessage(null)}>
          <Pressable style={[styles.menuSheet, { paddingBottom: Math.max(insets.bottom, 16) }]} onPress={() => {}}>
            {menuMessage && menuMode === 'delete' ? (
              <>
                <Text style={styles.menuTitle}>{t('chatScreen.menu.deleteMessage')}</Text>
                {messagePowers(menuMessage, now).deleteAll ? (
                  <Pressable style={styles.menuRow} onPress={() => removeMessage(menuMessage, 'everyone')}>
                    <Icon name="trash" size={20} color="#EF4444" />
                    <Text style={styles.menuDanger}>{t('chatScreen.menu.deleteForEveryone')}</Text>
                  </Pressable>
                ) : null}
                {messagePowers(menuMessage, now).deleteMe ? (
                  <Pressable style={styles.menuRow} onPress={() => removeMessage(menuMessage, 'me')}>
                    <Icon name="trash-outline" size={20} color="#E9EDEF" />
                    <Text style={styles.menuLabel}>{t('chatScreen.menu.deleteForMe')}</Text>
                  </Pressable>
                ) : null}
              </>
            ) : menuMessage ? (
              <>
                {messagePowers(menuMessage, now).reply ? (
                  <Pressable style={styles.menuRow} onPress={() => beginReply(menuMessage)}>
                    <Icon name="arrow-undo" size={20} color="#E9EDEF" />
                    <Text style={styles.menuLabel}>{t('chatScreen.menu.reply')}</Text>
                  </Pressable>
                ) : null}
                {messagePowers(menuMessage, now).copy ? (
                  <Pressable style={styles.menuRow} onPress={() => copyMessage(menuMessage)}>
                    <Icon name="copy-outline" size={20} color="#E9EDEF" />
                    <Text style={styles.menuLabel}>{t('chatScreen.menu.copy')}</Text>
                  </Pressable>
                ) : null}
                {messagePowers(menuMessage, now).edit ? (
                  <Pressable style={styles.menuRow} onPress={() => beginEdit(menuMessage)}>
                    <Icon name="pencil" size={20} color="#E9EDEF" />
                    <Text style={styles.menuLabel}>{t('chatScreen.menu.edit')}</Text>
                  </Pressable>
                ) : null}
                {messagePowers(menuMessage, now).deleteMe || messagePowers(menuMessage, now).deleteAll ? (
                  <Pressable style={styles.menuRow} onPress={() => setMenuMode('delete')}>
                    <Icon name="trash-outline" size={20} color="#EF4444" />
                    <Text style={styles.menuDanger}>{t('chatScreen.menu.delete')}</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <ChatBlockSheet
        visible={Boolean(blockSheet)}
        startMode={blockSheet || 'menu'}
        name={shownName}
        block={block}
        busy={blockBusy}
        bottomInset={insets.bottom}
        onClose={() => setBlockSheet(null)}
        onApply={applyBlock}
        onUnblock={() => applyBlock(null)}
        onReport={() => {
          setBlockSheet(null);
          navigation.navigate(ROUTES.REPORT_BLOCK, {
            userId: peer?.id || otherUserId,
            listingId: listingId ? String(listingId) : undefined,
            listingTitle: listing?.title,
          });
        }}
      />

      <AlertModal
        visible={Boolean(linkAlert)}
        onClose={() => setLinkAlert(null)}
        type="warning"
        title={linkAlert?.title || EXTERNAL_LINK_WARNING.title}
        message={linkAlert?.message || EXTERNAL_LINK_WARNING.message}
        primaryButton={{
          text:
            linkAlert?.mode === 'send'
              ? t('chatScreen.sendAnyway')
              : EXTERNAL_LINK_WARNING.openLabel,
          onPress: () => {
            const pending = linkAlert;
            if (pending?.mode === 'send' && pending.pendingSend) {
              sendMessage(pending.pendingSend);
              return;
            }
            if (pending?.url) {
              openExternalLink(pending.url);
            }
          },
        }}
        secondaryButton={{
          text: EXTERNAL_LINK_WARNING.cancelLabel,
          onPress: () => setLinkAlert(null),
        }}
      />

      <AlertModal
        visible={Boolean(sendAlert)}
        onClose={() => setSendAlert(null)}
        {...(sendAlert || {})}
      />

      <AlertModal
        visible={Boolean(alertConfig)}
        onClose={() => setAlertConfig(null)}
        {...(alertConfig || {})}
      />
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors) => ({
  root: {
    flex: 1,
    backgroundColor: '#0B141A',
  },
  header: {
    paddingHorizontal: 4,
    paddingBottom: 6,
    backgroundColor: '#1F2C34',
  },
  messagesContainer: {
    flex: 1,
    backgroundColor: '#0B141A',
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  avatar: {
    backgroundColor: '#6B7C85',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  avatarLetter: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.chatOnline,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  contactText: {
    flex: 1,
    marginLeft: 8,
  },
  contactNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  contactName: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '600',
    color: '#E9EDEF',
  },
  contactStatus: {
    marginTop: 1,
    fontSize: 12,
    color: '#8696A0',
  },
  contactStatusLive: {
    color: '#25D366',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 4,
  },
  pinnedStack: {
    marginHorizontal: 8,
    marginBottom: 8,
  },
  pinnedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111B21',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  pinnedThumb: {
    width: 52,
    height: 52,
    borderRadius: 10,
    backgroundColor: '#1F2C34',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pinnedThumbImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'contain',
  },
  pinnedInfo: {
    flex: 1,
    marginLeft: 12,
  },
  pinnedLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pinnedLabel: {
    fontSize: 11,
    color: '#8696A0',
  },
  pinnedTitle: {
    marginTop: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#E9EDEF',
  },
  pinnedPrice: {
    marginTop: 1,
    fontSize: 14,
    fontWeight: '700',
    color: '#25D366',
  },
  safetyBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 6,
    marginHorizontal: 10,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#182229',
    borderWidth: 0,
    borderColor: 'transparent',
  },
  safetyBannerText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    color: '#8696A0',
    fontWeight: '600',
  },
  dealBanner: {
    marginTop: 6,
    marginHorizontal: 10,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#182229',
    gap: 8,
  },
  dealBannerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  dealBannerCopy: {
    flex: 1,
    gap: 2,
  },
  dealBannerTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#E9EDEF',
  },
  spotDealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  spotDealText: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
    color: '#E9EDEF',
    fontWeight: '600',
  },
  spotCard: {
    width: 270,
    maxWidth: '86%',
    gap: 8,
    paddingTop: 9,
  },
  spotHead: {
    flexDirection: 'row',
    gap: 10,
  },
  spotIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(37,211,102,0.15)',
  },
  spotHeadText: {
    flex: 1,
    gap: 2,
  },
  spotLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#25D366',
    textTransform: 'uppercase',
  },
  spotName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#E9EDEF',
  },
  spotArea: {
    fontSize: 12,
    color: 'rgba(233,237,239,0.7)',
  },
  spotActions: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: 'rgba(233,237,239,0.2)',
    paddingTop: 6,
  },
  spotBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  spotBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#53BDEB',
  },
  spotAgreed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  spotAgreedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#25D366',
  },
  spotConfirm: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  dealActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  dealBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#2A3942',
  },
  dealBtnPrimary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  dealBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#AEBAC1',
  },
  dealBtnTextPrimary: {
    color: colors.onPrimary || '#FFFFFF',
  },
  messages: {
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 8,
  },
  dateChip: {
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#182229',
  },
  dateChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#8696A0',
  },
  offerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '90%',
  },
  offerChipAgreed: {
    borderWidth: 1,
    borderColor: 'rgba(37,211,102,0.45)',
  },
  offerChipText: {
    flexShrink: 1,
    color: '#E9EDEF',
    fontWeight: '700',
  },
  offerChipTime: {
    fontSize: 10.5,
    color: '#8696A0',
  },
  messageRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: 3,
  },
  messageRowThem: {
    justifyContent: 'flex-start',
  },
  messageRowMe: {
    justifyContent: 'flex-end',
  },
  bubbleCol: {
    maxWidth: '100%',
    flexShrink: 1,
  },
  bubbleColThem: {
    marginLeft: 6,
  },
  bubbleColMe: {},
  bubble: {
    paddingHorizontal: 9,
    paddingTop: 6,
    paddingBottom: 4,
    borderRadius: 8,
  },
  bubbleThem: {
    backgroundColor: '#1F2C34',
    borderBottomLeftRadius: 4,
  },
  bubbleMe: {
    backgroundColor: '#005C4B',
    borderBottomRightRadius: 4,
  },
  textWrap: {
    flexShrink: 1,
  },
  bubbleTextThem: {
    flexShrink: 1,
    fontSize: 16.5,
    color: '#E9EDEF',
    lineHeight: 22,
  },
  bubbleTextMe: {
    flexShrink: 1,
    fontSize: 16.5,
    color: '#E9EDEF',
    lineHeight: 22,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 2,
    gap: 2,
  },
  timeLabel: {
    fontSize: 11,
    lineHeight: 14,
    color: 'rgba(233,237,239,0.65)',
  },
  editedLabel: {
    fontSize: 11,
    lineHeight: 14,
    color: 'rgba(233,237,239,0.55)',
    fontStyle: 'italic',
    marginRight: 4,
  },
  quote: {
    flexDirection: 'row',
    backgroundColor: 'rgba(0,0,0,0.18)',
    borderRadius: 8,
    marginBottom: 4,
    overflow: 'hidden',
    minWidth: 140,
  },
  quoteBar: {
    width: 4,
    backgroundColor: '#06CF9C',
  },
  quoteBody: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  quoteName: {
    color: '#06CF9C',
    fontSize: 13,
    fontWeight: '700',
  },
  quoteText: {
    color: 'rgba(233,237,239,0.8)',
    fontSize: 13,
    marginTop: 1,
  },
  deletedBubble: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(233,237,239,0.18)',
  },
  deletedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  deletedText: {
    color: 'rgba(233,237,239,0.7)',
    fontSize: 14,
    fontStyle: 'italic',
  },
  composeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 8,
    marginBottom: 4,
    paddingRight: 10,
    borderRadius: 10,
    backgroundColor: '#1F2C34',
    overflow: 'hidden',
  },
  composeBannerBar: {
    width: 4,
    alignSelf: 'stretch',
    backgroundColor: '#06CF9C',
  },
  composeBannerText: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  composeBannerTitle: {
    color: '#06CF9C',
    fontSize: 13,
    fontWeight: '700',
  },
  composeBannerBody: {
    color: '#E9EDEF',
    fontSize: 13,
    marginTop: 2,
  },
  blockedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: '#1F2C34',
  },
  blockedText: {
    flex: 1,
    color: '#D1D7DB',
    fontSize: 14,
    lineHeight: 19,
  },
  blockedAction: {
    color: '#00A884',
    fontSize: 14.5,
    fontWeight: '800',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  menuSheet: {
    backgroundColor: '#233138',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 8,
  },
  menuTitle: {
    color: '#8696A0',
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  menuLabel: {
    color: '#E9EDEF',
    fontSize: 16,
  },
  menuDanger: {
    color: '#EF4444',
    fontSize: 16,
  },
  callBubble: {
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 4,
    minWidth: 200,
  },
  typingBubble: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  typingText: {
    color: '#8696A0',
    fontSize: 14,
    fontStyle: 'italic',
  },
  callLog: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
    backgroundColor: 'transparent',
  },
  callLogIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callLogIconHangup: {
    transform: [{ rotate: '135deg' }],
  },
  callLogText: {
    flexShrink: 1,
  },
  callLogTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#E9EDEF',
  },
  callLogDetail: {
    marginTop: 1,
    fontSize: 13,
    color: 'rgba(233,237,239,0.65)',
  },
  callTimeThem: {
    fontSize: 11,
    color: 'rgba(233,237,239,0.6)',
    marginLeft: 6,
    marginBottom: 1,
  },
  callTimeMe: {
    fontSize: 11,
    color: 'rgba(233,237,239,0.7)',
    marginLeft: 6,
    marginBottom: 1,
  },
  linkThem: {
    color: colors.primary,
    textDecorationLine: 'underline',
    fontWeight: '700',
  },
  linkMe: {
    color: colors.onPrimary,
    textDecorationLine: 'underline',
    fontWeight: '700',
  },
  linkWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
    marginTop: 6,
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.pastelOrange || colors.iconBackground || colors.surface,
  },
  linkWarningMe: {
    alignSelf: 'flex-end',
  },
  linkWarningThem: {
    alignSelf: 'flex-start',
  },
  linkWarningText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    color: colors.textSecondary,
  },
  bubbleTimeRow: {
    position: 'absolute',
    right: 6,
    bottom: 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  bubbleTimeThem: {
    fontSize: 11,
    color: 'rgba(233,237,239,0.55)',
  },
  bubbleTimeMe: {
    fontSize: 11,
    color: 'rgba(233,237,239,0.7)',
  },
  quickRepliesWrap: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 10,
  },
  quickReplies: {
    paddingHorizontal: 16,
    gap: 10,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  chatLoading: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  olderLoading: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  quickBar: {
    flexGrow: 0,
    backgroundColor: '#0B141A',
  },
  quickBarContent: {
    paddingHorizontal: 8,
    paddingTop: 8,
    gap: 6,
  },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#2A3942',
    backgroundColor: '#1F2C34',
  },
  quickChipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#E9EDEF',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 6,
    paddingTop: 6,
    gap: 6,
    backgroundColor: '#0B141A',
  },
  inputPill: {
    flex: 1,
    minHeight: 46,
    maxHeight: 120,
    borderRadius: 24,
    backgroundColor: '#1F2C34',
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputIcon: {
    marginBottom: 2,
  },
  textInput: {
    flex: 1,
    fontSize: 16,
    color: '#E9EDEF',
    paddingVertical: 6,
    maxHeight: 96,
  },
  recordMeta: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  recordDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
  },
  recordTime: {
    color: '#E9EDEF',
    fontSize: 16,
    fontWeight: '600',
    minWidth: 42,
  },
  recordHint: {
    color: '#8696A0',
    fontSize: 14,
  },
  voiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 180,
    paddingVertical: 2,
  },
  voicePlay: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceTrack: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 22,
  },
  voiceBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(233,237,239,0.75)',
  },
  voiceDuration: {
    color: 'rgba(233,237,239,0.8)',
    fontSize: 12,
    minWidth: 32,
    textAlign: 'right',
  },
  roundBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#00A884',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  micBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnInner: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
