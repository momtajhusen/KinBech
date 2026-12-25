import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Location from 'expo-location';
import { WebView } from 'react-native-webview';
import Icon from '../components/Icon';
import { AlertModal, showErrorAlert } from '../components/AlertModal';
import { api } from '../services/api';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { getHomePlace } from '../utils/homeListingsCache';
import { SPOT_TYPE_ICONS, formatKm, openDirections, scoreTone, shareSpot } from '../utils/meetupSpots';

const FALLBACK_COORDS = { lat: 27.7172, lng: 85.324 };
const RADII = [3, 10, 25];
const NEAR = '__near__';

function buildMapHtml(isDark) {
  const tileUrl = isDark
    ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
    : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%;background:${isDark ? '#0B0F17' : '#E5E7EB'};}
  .kb-dot{width:16px;height:16px;border-radius:50%;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);}
  .kb-sel{background:#F59E0B;color:#111;font:700 12px/1 system-ui,-apple-system,sans-serif;padding:6px 9px;border-radius:14px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);white-space:nowrap;}
  .kb-me{width:14px;height:14px;border-radius:50%;background:#2563EB;border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,.25);}
  .leaflet-control-attribution{font-size:9px!important;opacity:.7;}
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', { zoomControl: false }).setView([${FALLBACK_COORDS.lat}, ${FALLBACK_COORDS.lng}], 12);
  L.tileLayer('${tileUrl}', { maxZoom: 19, attribution: '&copy; OSM' }).addTo(map);
  var pins = L.layerGroup().addTo(map);
  var me = null;
  function post(msg) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  window.updateMap = function(p) {
    pins.clearLayers();
    var bounds = [];
    (p.spots || []).forEach(function(s) {
      var sel = s.id === p.selectedId;
      var icon = sel
        ? L.divIcon({ className: '', html: '<div class="kb-sel">' + esc(s.name) + '</div>', iconSize: null, iconAnchor: [20, 14] })
        : L.divIcon({ className: '', html: '<div class="kb-dot" style="background:' + s.color + '"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
      var m = L.marker([s.lat, s.lng], { icon: icon, zIndexOffset: sel ? 1000 : 0 }).addTo(pins);
      m.on('click', function() { post({ type: 'select', id: s.id }); });
      bounds.push([s.lat, s.lng]);
    });
    if (p.me) {
      if (!me) me = L.marker([p.me.lat, p.me.lng], { icon: L.divIcon({ className: '', html: '<div class="kb-me"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }), interactive: false }).addTo(map);
      else me.setLatLng([p.me.lat, p.me.lng]);
    }
    var sel = (p.spots || []).filter(function(s) { return s.id === p.selectedId; })[0];
    if (sel) map.setView([sel.lat, sel.lng], 16, { animate: true });
    else if (p.fit && bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
  };
  post({ type: 'ready' });
</script>
</body>
</html>`;
}

/**
 * Safe public meetup places, by area or nearest first. From a chat (`chatId`) a spot can be sent as a card;
 * `focusSpotId` opens straight on one spot (from a chat card).
 */
export default function SafeMeetupSpotsScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { chatId = null, focusSpotId = null, origin = null } = route.params || {};
  const webRef = useRef(null);
  const readyRef = useRef(false);

  const [me, setMe] = useState(origin || getHomePlace()?.coords || null);
  const [areas, setAreas] = useState([]);
  const [area, setArea] = useState(NEAR);
  const [radiusKm, setRadiusKm] = useState(10);
  const [query, setQuery] = useState('');
  const [spots, setSpots] = useState([]);
  const [focusSpot, setFocusSpot] = useState(null);
  const [selectedId, setSelectedId] = useState(focusSpotId);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const html = useMemo(() => buildMapHtml(isDark), [isDark]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return;
        const pos = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 }))
          || (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        if (alive && pos?.coords) setMe({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      } catch {
        /* home place or Kathmandu centre */
      }
    })();
    api.getMeetupSpotAreas().then(({ data }) => alive && setAreas(data?.areas || [])).catch(() => {});
    if (focusSpotId) {
      api.getMeetupSpot(focusSpotId).then(({ data }) => alive && data?.spot && setFocusSpot(data.spot)).catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [focusSpotId]);

  useEffect(() => {
    let alive = true;
    const point = me || FALLBACK_COORDS;
    const q = query.trim();
    const params = area === NEAR
      ? { lat: point.lat, lng: point.lng, radiusKm, q: q || undefined }
      : { area, lat: point.lat, lng: point.lng, q: q || undefined };
    setLoading(true);
    const timer = setTimeout(async () => {
      const { data } = await api.getMeetupSpots(params);
      if (!alive) return;
      setSpots(data?.spots || []);
      setLoading(false);
    }, q ? 300 : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [me, area, radiusKm, query]);

  const shown = useMemo(() => {
    if (!focusSpot || spots.some((s) => s.id === focusSpot.id)) return spots;
    return [focusSpot, ...spots];
  }, [spots, focusSpot]);
  const selected = shown.find((s) => s.id === selectedId) || null;

  const pushToMap = useCallback((fit = false) => {
    if (!readyRef.current || !webRef.current) return;
    const payload = {
      me,
      selectedId,
      fit,
      spots: shown.filter((s) => s.lat != null).map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, color: scoreTone(s, colors) })),
    };
    webRef.current.injectJavaScript(`window.updateMap && window.updateMap(${JSON.stringify(payload)}); true;`);
  }, [me, selectedId, shown, colors]);

  useEffect(() => {
    pushToMap(!selectedId);
  }, [shown, selectedId, pushToMap]);

  const onWebMessage = (event) => {
    let msg = null;
    try {
      msg = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (msg?.type === 'ready') {
      readyRef.current = true;
      pushToMap(true);
    } else if (msg?.type === 'select') {
      setSelectedId(msg.id);
    }
  };

  const sendInChat = async (spot) => {
    if (!chatId || sending) return;
    setSending(true);
    const { error, data } = await api.shareMeetupSpot(chatId, spot.id);
    setSending(false);
    if (error) {
      setAlertConfig(showErrorAlert({
        title: t('safeSpots.sendFailed'),
        message: (typeof data?.message === 'string' && data.message) || t('safeSpots.tryAgain'),
        onConfirm: () => setAlertConfig(null),
      }));
      return;
    }
    navigation.goBack();
  };

  const renderSpot = ({ item: spot }) => {
    const active = spot.id === selectedId;
    const tone = scoreTone(spot, colors);
    return (
      <Pressable style={[styles.card, active && styles.cardActive]} onPress={() => setSelectedId(active ? null : spot.id)}>
        <View style={styles.cardRow}>
          <View style={styles.typeIcon}>
            <Icon name={SPOT_TYPE_ICONS[spot.type] || 'location'} size={20} color={colors.primary} />
          </View>
          <View style={styles.cardBody}>
            <Text style={styles.cardTitle} numberOfLines={1}>{spot.name}</Text>
            <Text style={styles.cardSub} numberOfLines={1}>
              {[spot.area, formatKm(spot.distanceKm), t(`safeSpots.types.${spot.type}`)].filter(Boolean).join(' · ')}
            </Text>
            <Text style={styles.cardSub} numberOfLines={1}>
              {spot.open24h ? t('safeSpots.open24h') : spot.hours ? t('safeSpots.hours', { hours: spot.hours }) : t('safeSpots.hoursUnknown')}
            </Text>
          </View>
          <View style={[styles.scorePill, { borderColor: tone }]}>
            <Icon name="shield-checkmark" size={12} color={tone} />
            <Text style={[styles.scoreText, { color: tone }]}>{spot.safetyScore}</Text>
          </View>
        </View>
        {spot.flagged ? (
          <View style={styles.flagRow}>
            <Icon name="warning" size={14} color={colors.error} />
            <Text style={styles.flagText}>{t('safeSpots.flagged', { reason: spot.flagReason || '' })}</Text>
          </View>
        ) : null}
        {active ? (
          <View style={styles.actions}>
            {spot.address ? <Text style={styles.address}>{spot.address}</Text> : null}
            <View style={styles.actionRow}>
              <Pressable style={styles.actionBtn} onPress={() => openDirections(spot)}>
                <Icon name="navigate" size={16} color={colors.primary} />
                <Text style={styles.actionText}>{t('safeSpots.directions')}</Text>
              </Pressable>
              <Pressable style={styles.actionBtn} onPress={() => shareSpot(spot)}>
                <Icon name="share-social" size={16} color={colors.primary} />
                <Text style={styles.actionText}>{t('safeSpots.shareLink')}</Text>
              </Pressable>
            </View>
            {chatId && !spot.flagged ? (
              <Pressable style={[styles.sendBtn, sending && { opacity: 0.6 }]} disabled={sending} onPress={() => sendInChat(spot)}>
                {sending ? <ActivityIndicator color={colors.onPrimary} /> : (
                  <>
                    <Icon name="chatbubble" size={16} color={colors.onPrimary} />
                    <Text style={styles.sendText}>{t('safeSpots.sendInChat')}</Text>
                  </>
                )}
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <ThemeStatusBar style="light" />
      <LinearGradient
        colors={[colors.gradientStart, colors.gradientEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <Pressable onPress={() => navigation.goBack()} hitSlop={12}>
          <Icon name="chevron-back" size={26} color={colors.onGradient} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t('safeSpots.title')}</Text>
          <Text style={styles.headerSub}>{chatId ? t('safeSpots.subtitleChat') : t('safeSpots.subtitle')}</Text>
        </View>
      </LinearGradient>

      <View style={styles.mapWrap}>
        <WebView
          ref={webRef}
          originWhitelist={['*']}
          source={{ html }}
          onMessage={onWebMessage}
          style={styles.map}
          javaScriptEnabled
          scrollEnabled={false}
        />
      </View>

      <View style={styles.searchRow}>
        <Icon name="search" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder={t('safeSpots.searchPlaceholder')}
          placeholderTextColor={colors.textTertiary}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10}>
            <Icon name="close" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chips}>
        <Pressable
          style={[styles.chip, area === NEAR && styles.chipOn]}
          onPress={() => {
            if (area === NEAR) setRadiusKm(RADII[(RADII.indexOf(radiusKm) + 1) % RADII.length]);
            else setArea(NEAR);
          }}
        >
          <Icon name="locate" size={14} color={area === NEAR ? colors.onPrimary : colors.text} />
          <Text style={[styles.chipText, area === NEAR && styles.chipTextOn]}>{t('safeSpots.nearMe', { km: radiusKm })}</Text>
        </Pressable>
        {areas.map((a) => (
          <Pressable key={a.area} style={[styles.chip, area === a.area && styles.chipOn]} onPress={() => setArea(a.area)}>
            <Text style={[styles.chipText, area === a.area && styles.chipTextOn]}>{a.area} · {a.count}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <FlatList
        data={shown}
        keyExtractor={(s) => s.id}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={9}
        removeClippedSubviews
        renderItem={renderSpot}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.tip}>
            <Icon name="shield-checkmark" size={16} color={colors.success} />
            <Text style={styles.tipText}>{t('safeSpots.tip')}</Text>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 24 }} color={colors.primary} />
          ) : (
            <View style={styles.empty}>
              <Icon name="location" size={36} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>{t('safeSpots.emptyTitle')}</Text>
              <Text style={styles.emptyBody}>{area === NEAR ? t('safeSpots.emptyNear') : t('safeSpots.emptyArea')}</Text>
            </View>
          )
        }
      />

      <AlertModal visible={!!alertConfig} onClose={() => setAlertConfig(null)} {...(alertConfig || {})} />
    </View>
  );
}

const createStyles = (colors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 14 },
  headerCopy: { flex: 1 },
  headerTitle: { fontSize: 20, fontWeight: '800', color: colors.onGradient },
  headerSub: { fontSize: 13, color: colors.onGradient, opacity: 0.85, marginTop: 2 },
  mapWrap: { height: 220, backgroundColor: colors.surfaceMuted },
  map: { flex: 1, backgroundColor: 'transparent' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 15, color: colors.text },
  chipScroll: { flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.text },
  chipTextOn: { color: colors.onPrimary },
  list: { paddingHorizontal: 16, gap: 10 },
  tip: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginBottom: 4 },
  tipText: { flex: 1, fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  card: { padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  cardActive: { borderColor: colors.primary },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  typeIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSelected },
  cardBody: { flex: 1, gap: 2 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  cardSub: { fontSize: 12, color: colors.textMuted },
  scorePill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, borderWidth: 1 },
  scoreText: { fontSize: 13, fontWeight: '800' },
  flagRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: 8 },
  flagText: { flex: 1, fontSize: 12, color: colors.error },
  actions: { marginTop: 10, gap: 10 },
  address: { fontSize: 13, color: colors.textSecondary },
  actionRow: { flexDirection: 'row', gap: 10 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  actionText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.primary,
    minHeight: 46,
  },
  sendText: { fontSize: 15, fontWeight: '800', color: colors.onPrimary },
  empty: { alignItems: 'center', paddingVertical: 32, gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  emptyBody: { fontSize: 13, color: colors.textMuted, textAlign: 'center' },
});
