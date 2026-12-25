import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import * as Location from 'expo-location';
import { WebView } from 'react-native-webview';
import AreaPickerSheet from '../components/AreaPickerSheet';
import Icon from '../components/Icon';
import { openItemDetail } from '../navigation/helpers';
import { api, getAuthToken } from '../services/api';
import {
  addSavedArea,
  DEFAULT_RADIUS_KM,
  loadPreferredRadius,
  loadSavedAreas,
  RADIUS_OPTIONS,
  removeSavedArea,
  savePreferredRadius,
  syncSavedAreas,
  toggleSavedAreaAlerts,
} from '../services/savedAreas';
import { useTheme, ThemeStatusBar } from '../theme';
import { getHomePlace } from '../utils/homeListingsCache';
import { formatPrice, thumbUrl } from '../utils/listing';

/** Whole-Nepal view shown until we know where to look; never used as the user's location. */
const NEPAL_VIEW = { lat: 28.3949, lng: 84.124, zoom: 7 };

/** Resolves to `{ coords }`, or `{ reason }` ('denied' | 'off' | 'unavailable') when GPS can't help. */
async function locateDevice({ ask = true } = {}) {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && ask && perm.canAskAgain !== false) perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return { reason: 'denied' };
    if (!(await Location.hasServicesEnabledAsync().catch(() => true))) return { reason: 'off' };
    let position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 12000)),
    ]);
    if (!position?.coords) position = await Location.getLastKnownPositionAsync().catch(() => null);
    if (!position?.coords) return { reason: 'unavailable' };
    return { coords: { lat: position.coords.latitude, lng: position.coords.longitude } };
  } catch {
    return { reason: 'unavailable' };
  }
}

function shortPrice(price) {
  const n = Number(price) || 0;
  if (n >= 100000) return `Rs ${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (n >= 1000) return `Rs ${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `Rs ${n}`;
}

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
  .kb-pin{background:#047857;color:#fff;font:700 11px/1 system-ui,-apple-system,sans-serif;padding:5px 8px;border-radius:14px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3);white-space:nowrap;}
  .kb-pin.active{background:#F59E0B;color:#111;transform:scale(1.08);}
  .kb-me{width:16px;height:16px;border-radius:50%;background:#2563EB;border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,.25);}
  .leaflet-control-attribution{font-size:9px!important;opacity:.7;}
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', { zoomControl: false }).setView([${NEPAL_VIEW.lat}, ${NEPAL_VIEW.lng}], ${NEPAL_VIEW.zoom});
  L.tileLayer('${tileUrl}', { maxZoom: 19, attribution: '&copy; OSM' }).addTo(map);
  var userMarker = null;
  var radiusCircle = null;
  var pinLayer = L.layerGroup().addTo(map);
  var pinEls = {};

  function post(msg) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }

  map.on('click', function() { post({ type: 'clear' }); });
  map.on('moveend', function() {
    var c = map.getCenter();
    post({ type: 'center', lat: c.lat, lng: c.lng });
  });

  window.updateMap = function(payload) {
    var c = payload.center;
    var u = payload.user;
    var rKm = payload.radiusKm || 15;
    if (c && payload.recenter) {
      var zoom = rKm <= 5 ? 13 : rKm <= 15 ? 12 : rKm <= 25 ? 11 : 10;
      map.setView([c.lat, c.lng], zoom, { animate: true });
    }
    if (u) {
      if (!userMarker) {
        userMarker = L.marker([u.lat, u.lng], {
          icon: L.divIcon({ className: '', html: '<div class="kb-me"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }),
          interactive: false,
        }).addTo(map);
      } else {
        userMarker.setLatLng([u.lat, u.lng]);
      }
    }
    if (c) {
      if (!radiusCircle) {
        radiusCircle = L.circle([c.lat, c.lng], {
          radius: rKm * 1000,
          color: '#047857',
          weight: 1.5,
          fillColor: '#047857',
          fillOpacity: 0.08,
        }).addTo(map);
      } else {
        radiusCircle.setLatLng([c.lat, c.lng]);
        radiusCircle.setRadius(rKm * 1000);
      }
    }
    pinLayer.clearLayers();
    pinEls = {};
    (payload.markers || []).forEach(function(m) {
      var isSel = payload.selectedId === m.id;
      var icon = L.divIcon({
        className: '',
        html: '<div class="kb-pin' + (isSel ? ' active' : '') + '">' + m.label + '</div>',
        iconSize: null,
        iconAnchor: [24, 12],
      });
      var mk = L.marker([m.lat, m.lng], { icon: icon }).addTo(pinLayer);
      mk.on('click', function(e) {
        L.DomEvent.stopPropagation(e);
        post({ type: 'select', id: m.id });
      });
      pinEls[m.id] = mk;
    });
  };
  post({ type: 'ready' });
</script>
</body>
</html>`;
}

export default function DealAreaMapScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const webRef = useRef(null);
  const mapReadyRef = useRef(false);

  const initialPlace = getHomePlace();
  const homeCoords = initialPlace?.coords?.lat != null ? initialPlace.coords : null;
  const [userCoords, setUserCoords] = useState(null);
  const [centerCoords, setCenterCoords] = useState(null);
  const [areaPicker, setAreaPicker] = useState({ open: false, reason: null });
  const [gpsNotice, setGpsNotice] = useState(null);
  const [radiusKm, setRadiusKm] = useState(DEFAULT_RADIUS_KM);
  const [markers, setMarkers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savedAreas, setSavedAreas] = useState([]);
  const [activeAreaId, setActiveAreaId] = useState(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [areaName, setAreaName] = useState('');
  const [areaAlerts, setAreaAlerts] = useState(true);
  const mapCenterRef = useRef(centerCoords);

  const html = useMemo(() => buildMapHtml(isDark), [isDark]);

  const pushToMap = useCallback((opts = {}) => {
    if (!mapReadyRef.current || !webRef.current) return;
    const payload = {
      center: opts.center || centerCoords,
      user: opts.user || userCoords,
      radiusKm: opts.radiusKm || radiusKm,
      selectedId: opts.selectedId !== undefined ? opts.selectedId : selected?.id || null,
      recenter: Boolean(opts.recenter),
      markers: (opts.markers || markers).map((m) => ({
        id: m.id,
        lat: m.lat,
        lng: m.lng,
        label: shortPrice(m.price),
      })),
    };
    webRef.current.injectJavaScript(`window.updateMap && window.updateMap(${JSON.stringify(payload)}); true;`);
  }, [centerCoords, userCoords, radiusKm, selected, markers]);

  const loadNearby = useCallback(async (coords, km, { recenter = false } = {}) => {
    setLoading(true);
    const { data, error } = await api.getMapNearby({
      lat: coords.lat,
      lng: coords.lng,
      radiusKm: km,
      type: 'products',
      limit: 80,
    });
    setLoading(false);
    if (error || !data) return;
    const list = (data.markers || []).filter((m) => m.markerType === 'product');
    setMarkers(list);
    pushToMap({ center: coords, radiusKm: km, markers: list, recenter });
  }, [pushToMap]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [areas, prefKm] = await Promise.all([loadSavedAreas(), loadPreferredRadius()]);
      if (!alive) return;
      setSavedAreas(areas);
      setRadiusKm(prefKm);
      syncSavedAreas().then((synced) => {
        if (alive) setSavedAreas(synced);
      });

      const { coords, reason } = await locateDevice();
      if (!alive) return;
      if (coords) {
        setUserCoords(coords);
        showArea(coords, prefKm);
      } else if (homeCoords) {
        setGpsNotice(initialPlace?.location || t('dealAreaMap.yourArea'));
        showArea(homeCoords, prefKm);
      } else {
        setLoading(false);
        setAreaPicker({ open: true, reason });
      }
    })();
    return () => { alive = false; };
  }, []);

  function showArea(coords, km) {
    setCenterCoords(coords);
    mapCenterRef.current = coords;
    loadNearby(coords, km, { recenter: true });
  }

  const handleRadius = async (km) => {
    setRadiusKm(km);
    await savePreferredRadius(km);
    if (!centerCoords) return;
    loadNearby(centerCoords, km, { recenter: true });
    if (getAuthToken()) {
      api.getListings({ lat: centerCoords.lat, lng: centerCoords.lng, radiusKm: km, page: 1, limit: 1 }).catch(() => {});
    }
  };

  /** Used by the picker's "Use my current location"; null means it worked. */
  const locateMe = async () => {
    const { coords, reason } = await locateDevice();
    if (!coords) return reason;
    setUserCoords(coords);
    setActiveAreaId(null);
    setGpsNotice(null);
    showArea(coords, radiusKm);
    return null;
  };

  const handleRecenter = async () => {
    if (!userCoords) {
      const reason = await locateMe();
      if (reason) setAreaPicker({ open: true, reason });
      return;
    }
    setActiveAreaId(null);
    showArea(userCoords, radiusKm);
  };

  const pickArea = (place) => {
    setAreaPicker({ open: false, reason: null });
    setActiveAreaId(null);
    setSelected(null);
    setGpsNotice(null);
    showArea({ lat: place.lat, lng: place.lng }, radiusKm);
  };

  const openSaveAreaModal = async () => {
    const target = mapCenterRef.current || centerCoords;
    if (!target) {
      setAreaPicker({ open: true, reason: null });
      return;
    }
    let suggested = '';
    try {
      const [place] = await Location.reverseGeocodeAsync({ latitude: target.lat, longitude: target.lng });
      suggested = [place?.district || place?.subregion || place?.name, place?.city].filter(Boolean).join(', ');
    } catch {
      /* user can type a name */
    }
    setAreaName(suggested);
    setAreaAlerts(true);
    setSaveModalOpen(true);
  };

  const handleSaveArea = async () => {
    const target = mapCenterRef.current || centerCoords;
    const { item, list } = await addSavedArea({
      name: areaName.trim() || t('dealAreaMap.defaultName'),
      lat: target.lat,
      lng: target.lng,
      radiusKm,
      alertsEnabled: areaAlerts,
    });
    setSavedAreas(list);
    setActiveAreaId(item.id);
    setSaveModalOpen(false);
    if (areaAlerts && getAuthToken()) {
      api.getListings({ lat: target.lat, lng: target.lng, radiusKm, page: 1, limit: 1 }).catch(() => {});
    }
  };

  const selectSavedArea = (area) => {
    const coords = { lat: area.lat, lng: area.lng };
    setActiveAreaId(area.id);
    setRadiusKm(area.radiusKm || DEFAULT_RADIUS_KM);
    setSelected(null);
    setGpsNotice(null);
    showArea(coords, area.radiusKm || DEFAULT_RADIUS_KM);
  };

  const handleToggleAlert = async (area) => {
    const list = await toggleSavedAreaAlerts(area.id);
    setSavedAreas(list);
    const updated = list.find((a) => a.id === area.id);
    if (updated?.alertsEnabled && getAuthToken()) {
      api.getListings({ lat: area.lat, lng: area.lng, radiusKm: area.radiusKm || radiusKm, page: 1, limit: 1 }).catch(() => {});
    }
  };

  const handleRemoveArea = async (id) => {
    const list = await removeSavedArea(id);
    setSavedAreas(list);
    if (activeAreaId === id) setActiveAreaId(null);
  };

  const onWebMessage = (event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'ready') {
        mapReadyRef.current = true;
        pushToMap({ recenter: true });
      } else if (msg.type === 'select') {
        const hit = markers.find((m) => m.id === msg.id) || null;
        setSelected(hit);
        pushToMap({ selectedId: hit?.id || null });
      } else if (msg.type === 'clear') {
        setSelected(null);
        pushToMap({ selectedId: null });
      } else if (msg.type === 'center') {
        mapCenterRef.current = { lat: msg.lat, lng: msg.lng };
      }
    } catch {
      /* ignore malformed messages */
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ThemeStatusBar variant="header" />

      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} style={styles.iconBtn}>
          <Icon name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>{t('dealAreaMap.title')}</Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
            {loading
              ? t('dealAreaMap.finding')
              : centerCoords
                ? t('dealAreaMap.count', { count: markers.length, km: radiusKm })
                : t('dealAreaMap.noAreaSub')}
          </Text>
        </View>
        <Pressable onPress={openSaveAreaModal} hitSlop={8} style={[styles.saveBtn, { backgroundColor: colors.primary }]}>
          <Icon name="bookmark-outline" size={16} color="#fff" />
          <Text style={styles.saveBtnText}>{t('dealAreaMap.saveArea')}</Text>
        </Pressable>
      </View>

      <View style={[styles.toolbar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {RADIUS_OPTIONS.map((km) => {
            const active = radiusKm === km;
            return (
              <Pressable
                key={km}
                onPress={() => handleRadius(km)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : colors.iconBackground,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>{t('dealAreaMap.km', { km })}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {savedAreas.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.areaRow}>
            {savedAreas.map((area) => {
              const active = activeAreaId === area.id;
              return (
                <View
                  key={area.id}
                  style={[
                    styles.areaChip,
                    {
                      backgroundColor: active ? `${colors.primary}22` : colors.background,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Pressable onPress={() => selectSavedArea(area)} style={styles.areaNameBtn}>
                    <Icon name="location" size={13} color={colors.icon} />
                    <Text style={[styles.areaName, { color: colors.text }]} numberOfLines={1}>{area.name}</Text>
                  </Pressable>
                  <Pressable onPress={() => handleToggleAlert(area)} hitSlop={6} style={styles.areaAction}>
                    <Icon
                      name={area.alertsEnabled ? 'notifications' : 'notifications-off-outline'}
                      size={14}
                      color={area.alertsEnabled ? colors.warning : colors.textMuted}
                    />
                  </Pressable>
                  <Pressable onPress={() => handleRemoveArea(area.id)} hitSlop={6} style={styles.areaAction}>
                    <Icon name="close" size={13} color={colors.textMuted} />
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      <View style={styles.mapWrap}>
        <WebView
          ref={webRef}
          source={{ html }}
          onMessage={onWebMessage}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          style={styles.webview}
        />

        {gpsNotice ? (
          <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Icon name="navigate-circle-outline" size={18} color={colors.warning} />
            <Text style={[styles.noticeText, { color: colors.text }]} numberOfLines={2}>
              {t('dealAreaMap.showingNear', { place: gpsNotice })}
            </Text>
            <Pressable onPress={() => setAreaPicker({ open: true, reason: null })} hitSlop={8}>
              <Text style={[styles.noticeAction, { color: colors.primary }]}>{t('dealAreaMap.change')}</Text>
            </Pressable>
          </View>
        ) : null}

        {!centerCoords && !loading ? (
          <View style={[styles.noArea, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Icon name="location-outline" size={28} color={colors.textMuted} />
            <Text style={[styles.noAreaTitle, { color: colors.text }]}>{t('dealAreaMap.noLocationTitle')}</Text>
            <Text style={[styles.noAreaBody, { color: colors.textSecondary }]}>{t('dealAreaMap.noLocationBody')}</Text>
            <Pressable
              onPress={() => setAreaPicker({ open: true, reason: null })}
              style={[styles.noAreaBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={styles.saveBtnText}>{t('dealAreaMap.chooseArea')}</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={[styles.loadingBadge, { backgroundColor: colors.surface }]}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : null}

        <Pressable
          onPress={handleRecenter}
          style={[styles.locateBtn, { backgroundColor: colors.surface, borderColor: colors.border, bottom: selected ? 132 : 24 + insets.bottom }]}
        >
          <Icon name="locate" size={20} color={colors.icon} />
        </Pressable>

        {selected ? (
          <Pressable
            onPress={() => openItemDetail(navigation, { listingId: selected.listingId })}
            style={[
              styles.previewCard,
              { backgroundColor: colors.surface, borderColor: colors.border, bottom: 16 + insets.bottom },
            ]}
          >
            {selected.photo ? (
              <Image source={{ uri: thumbUrl(selected.photo, 200) }} resizeMethod="resize" style={styles.previewImg} />
            ) : (
              <View style={[styles.previewImg, styles.previewPlaceholder, { backgroundColor: colors.iconBackground }]}>
                <Icon name="image-outline" size={22} color={colors.textMuted} />
              </View>
            )}
            <View style={styles.previewBody}>
              <Text style={[styles.previewTitle, { color: colors.text }]} numberOfLines={1}>{selected.title}</Text>
              <Text style={[styles.previewPrice, { color: colors.price }]}>{formatPrice(selected.price)}</Text>
              <Text style={[styles.previewMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                {selected.subtitle} · {selected.distanceKm < 1 ? `${Math.round(selected.distanceKm * 1000)} m` : `${selected.distanceKm.toFixed(1)} km`}
              </Text>
            </View>
            <Icon name="chevron-forward" size={20} color={colors.icon} />
          </Pressable>
        ) : null}
      </View>

      <Modal visible={saveModalOpen} transparent animationType="fade" onRequestClose={() => setSaveModalOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setSaveModalOpen(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]} onPress={() => {}}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>{t('dealAreaMap.saveTitle')}</Text>
            <Text style={[styles.modalHint, { color: colors.textSecondary }]}>
              {t('dealAreaMap.saveHint', { km: radiusKm })}
            </Text>
            <TextInput
              value={areaName}
              onChangeText={setAreaName}
              placeholder={t('dealAreaMap.namePlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={[styles.modalInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
              autoFocus
            />
            <Pressable onPress={() => setAreaAlerts((v) => !v)} style={styles.alertToggle}>
              <Icon
                name={areaAlerts ? 'notifications' : 'notifications-off-outline'}
                size={18}
                color={areaAlerts ? colors.warning : colors.textMuted}
              />
              <Text style={[styles.alertToggleText, { color: colors.text }]}>
                {areaAlerts ? t('dealAreaMap.alertsOn') : t('dealAreaMap.alertsOff')}
              </Text>
            </Pressable>
            <View style={styles.modalActions}>
              <Pressable onPress={() => setSaveModalOpen(false)} style={[styles.modalBtn, { borderColor: colors.border, borderWidth: 1 }]}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{t('dealAreaMap.cancel')}</Text>
              </Pressable>
              <Pressable onPress={handleSaveArea} style={[styles.modalBtn, { backgroundColor: colors.primary }]}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>{t('dealAreaMap.saveArea')}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <AreaPickerSheet
        visible={areaPicker.open}
        reason={areaPicker.reason}
        current={gpsNotice || ''}
        coords={centerCoords}
        onPick={pickArea}
        onUseLocation={locateMe}
        onClose={() => setAreaPicker({ open: false, reason: null })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  notice: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  noticeText: { flex: 1, fontSize: 12.5, fontWeight: '600' },
  noticeAction: { fontSize: 13, fontWeight: '800' },
  noArea: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '30%',
    alignItems: 'center',
    gap: 8,
    padding: 20,
    borderRadius: 18,
    borderWidth: 1,
  },
  noAreaTitle: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
  noAreaBody: { fontSize: 13, textAlign: 'center' },
  noAreaBtn: { marginTop: 4, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1 },
  headerTitle: { fontSize: 16, fontWeight: '800' },
  headerSub: { fontSize: 12, marginTop: 1 },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  saveBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  toolbar: { paddingVertical: 8, gap: 6, borderBottomWidth: 1 },
  chipRow: { paddingHorizontal: 12, gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: '700' },
  areaRow: { paddingHorizontal: 12, gap: 8, paddingTop: 2 },
  areaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    maxWidth: 210,
  },
  areaNameBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  areaName: { fontSize: 12, fontWeight: '700' },
  areaAction: { padding: 2 },
  mapWrap: { flex: 1, position: 'relative' },
  webview: { flex: 1 },
  loadingBadge: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    padding: 8,
    borderRadius: 20,
    elevation: 4,
  },
  locateBtn: {
    position: 'absolute',
    right: 14,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  previewCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    elevation: 6,
  },
  previewImg: { width: 64, height: 64, borderRadius: 10 },
  previewPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  previewBody: { flex: 1, gap: 2 },
  previewTitle: { fontSize: 14, fontWeight: '800' },
  previewPrice: { fontSize: 14, fontWeight: '900' },
  previewMeta: { fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { borderRadius: 18, borderWidth: 1, padding: 18, gap: 12 },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  modalHint: { fontSize: 12.5, lineHeight: 18 },
  modalInput: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  alertToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  alertToggleText: { fontSize: 13, fontWeight: '600' },
  modalActions: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end', marginTop: 4 },
  modalBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
});
