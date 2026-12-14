import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { AppText } from '../components/AppText';
import { useT } from '../i18n';
import { useTheme } from '../theme/ThemeProvider';
import {
  DEFAULT_SRI_LANKA_LOCATION,
  SRI_LANKA_PRESET_LOCATIONS,
  fetchCurrentGpsLocation,
  reverseGeocodeCoords,
  type GeoLocation,
} from '../utils/location';
import { haptics } from './haptics';
import { radius, spacing } from './tokens';

// react-native-webview 14 exposes a function-component declaration even though
// the native component still supports an imperative ref at runtime.
const MapWebView = WebView as any;

export interface LocationMapPickerProps {
  visible: boolean;
  initialLocation?: GeoLocation | null;
  title?: string;
  subtitle?: string;
  /**
   * Set true when already rendered inside an open React Native <Modal>
   * so it layers inside the same modal instead of opening a sibling <Modal>.
   */
  inModal?: boolean;
  onClose: () => void;
  onConfirm: (location: GeoLocation) => void;
}

function buildLeafletHtml(options: {
  lat: number;
  lng: number;
  primaryColor: string;
  pinBorderColor: string;
  shadowColor: string;
  bgColor: string;
  textColor: string;
}): string {
  const { lat, lng, primaryColor, pinBorderColor, shadowColor, bgColor, textColor } = options;
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: ${bgColor};
      color: ${textColor};
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .pin-dot {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: ${primaryColor};
      border: 3px solid ${pinBorderColor};
      box-shadow: 0 3px 10px ${shadowColor};
    }
    .leaflet-control-attribution {
      font-size: 9px !important;
      opacity: 0.75;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    (function() {
      var initLat = ${lat};
      var initLng = ${lng};
      var map = L.map('map', { zoomControl: true }).setView([initLat, initLng], 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap'
      }).addTo(map);

      var pinIcon = L.divIcon({
        className: 'custom-pin',
        html: '<div class="pin-dot"></div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });

      var marker = L.marker([initLat, initLng], { draggable: true, icon: pinIcon }).addTo(map);

      function postCoords(lat, lng) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ lat: lat, lng: lng }));
        }
      }

      map.on('click', function(e) {
        marker.setLatLng(e.latlng);
        postCoords(e.latlng.lat, e.latlng.lng);
      });

      marker.on('dragend', function() {
        var p = marker.getLatLng();
        postCoords(p.lat, p.lng);
      });

      window.__movePin = function(lat, lng, zoom) {
        marker.setLatLng([lat, lng]);
        map.setView([lat, lng], zoom || 15, { animate: true });
      };
    })();
  </script>
</body>
</html>`;
}

export function LocationMapPicker({
  visible,
  initialLocation,
  title,
  subtitle,
  inModal = false,
  onClose,
  onConfirm,
}: LocationMapPickerProps) {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<{ injectJavaScript: (script: string) => void } | null>(null);
  const wasVisibleRef = useRef(false);
  const geocodeSeqRef = useRef(0);

  const startLoc = initialLocation ?? DEFAULT_SRI_LANKA_LOCATION;
  const [selected, setSelected] = useState<GeoLocation>(startLoc);
  const [locatingGps, setLocatingGps] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);

  // Capture initial center once per open so WebView doesn't reload on parent re-renders
  const [initialCenter, setInitialCenter] = useState<{ lat: number; lng: number }>({
    lat: startLoc.lat,
    lng: startLoc.lng,
  });

  useEffect(() => {
    const opening = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (opening) {
      geocodeSeqRef.current++;
      const loc = initialLocation ?? DEFAULT_SRI_LANKA_LOCATION;
      setSelected(loc);
      setInitialCenter({ lat: loc.lat, lng: loc.lng });
      setGpsError(null);
      setMapFailed(false);
      setResolvingAddress(false);
    }
  }, [visible, initialLocation]);

  const mapHtml = useMemo(
    () =>
      buildLeafletHtml({
        lat: initialCenter.lat,
        lng: initialCenter.lng,
        primaryColor: colors.primary,
        pinBorderColor: colors.onPrimary,
        shadowColor: colors.overlay,
        bgColor: colors.surfaceMuted,
        textColor: colors.text,
      }),
    [
      initialCenter.lat,
      initialCenter.lng,
      colors.primary,
      colors.onPrimary,
      colors.overlay,
      colors.surfaceMuted,
      colors.text,
    ],
  );

  if (!visible) return null;

  const moveMapTo = (lat: number, lng: number, zoom = 15) => {
    webViewRef.current?.injectJavaScript(
      `window.__movePin && window.__movePin(${lat}, ${lng}, ${zoom}); true;`,
    );
  };

  const handleWebViewMessage = async (event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as {
        lat?: number;
        lng?: number;
      };
      if (typeof payload.lat === 'number' && typeof payload.lng === 'number') {
        const requestId = ++geocodeSeqRef.current;
        haptics.selection();
        setGpsError(null);
        setSelected((prev) => ({
          ...prev,
          lat: payload.lat!,
          lng: payload.lng!,
        }));
        setResolvingAddress(true);
        const label = await reverseGeocodeCoords(payload.lat, payload.lng);
        if (requestId !== geocodeSeqRef.current) return;
        setSelected({ lat: payload.lat, lng: payload.lng, label });
        setResolvingAddress(false);
      }
    } catch {
      setResolvingAddress(false);
    }
  };

  const handleUseCurrentGps = async () => {
    haptics.light();
    setLocatingGps(true);
    setGpsError(null);
    const res = await fetchCurrentGpsLocation();
    setLocatingGps(false);
    if (res.ok && res.location) {
      geocodeSeqRef.current++;
      setResolvingAddress(false);
      setSelected(res.location);
      moveMapTo(res.location.lat, res.location.lng, 16);
    } else {
      setGpsError(
        res.permissionDenied
          ? t('ui.location.permissionDenied')
          : t('ui.location.gpsUnavailable'),
      );
    }
  };

  const content = (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, spacing.md),
        },
      ]}
    >
      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <Pressable
          onPress={() => {
            haptics.light();
            onClose();
          }}
          style={[
            styles.closeBtn,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons name="close" size={18} color={colors.text} />
        </Pressable>
        <View style={styles.flex}>
          <AppText variant="bodyBold" numberOfLines={1}>
            {title ?? t('ui.location.pickOnMapTitle')}
          </AppText>
          <AppText variant="caption" style={{ fontSize: 11 }} numberOfLines={1}>
            {subtitle ?? t('ui.location.pickOnMapSub')}
          </AppText>
        </View>
        <Pressable
          onPress={handleUseCurrentGps}
          disabled={locatingGps}
          style={[
            styles.gpsHeaderBtn,
            {
              backgroundColor: colors.primaryLight,
              borderColor: colors.primaryBorder,
            },
          ]}
        >
          {locatingGps ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="locate" size={16} color={colors.primary} />
          )}
          <AppText
            variant="label"
            style={{ color: colors.primary, fontSize: 11 }}
          >
            {t('ui.location.useGpsShort')}
          </AppText>
        </Pressable>
      </View>

      {/* Quick Sri Lanka City Presets */}
      <View
        style={[
          styles.presetStrip,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.presetScroll}
        >
          {SRI_LANKA_PRESET_LOCATIONS.map((preset) => {
            const isClose =
              Math.abs(selected.lat - preset.lat) < 0.005 &&
              Math.abs(selected.lng - preset.lng) < 0.005;
            return (
              <Pressable
                key={preset.id}
                onPress={() => {
                  geocodeSeqRef.current++;
                  setResolvingAddress(false);
                  haptics.selection();
                  setGpsError(null);
                  setSelected({
                    lat: preset.lat,
                    lng: preset.lng,
                    label: preset.label,
                  });
                  moveMapTo(preset.lat, preset.lng, 14);
                }}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: isClose
                      ? colors.primary
                      : colors.inputBackground,
                    borderColor: isClose ? colors.primary : colors.border,
                  },
                ]}
              >
                <AppText
                  variant="label"
                  style={{
                    color: isClose ? colors.onPrimary : colors.textSecondary,
                    fontSize: 11,
                  }}
                >
                  {preset.shortName}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Interactive OpenStreetMap WebView */}
      <View style={styles.mapContainer}>
        {mapFailed ? (
          <View
            style={[
              styles.offlineFallback,
              { backgroundColor: colors.surfaceMuted },
            ]}
          >
            <Ionicons name="map-outline" size={32} color={colors.textMuted} />
            <AppText
              variant="bodyBold"
              style={{ textAlign: 'center', marginTop: spacing.sm }}
            >
              {t('ui.location.mapOfflineTitle')}
            </AppText>
            <AppText
              variant="caption"
              style={{ textAlign: 'center', maxWidth: 260 }}
            >
              {t('ui.location.mapOfflineSub')}
            </AppText>
          </View>
        ) : (
          <MapWebView
            ref={webViewRef}
            source={{ html: mapHtml }}
            style={styles.webView}
            onMessage={handleWebViewMessage}
            onError={() => setMapFailed(true)}
            onShouldStartLoadWithRequest={(req: { url: string }) =>
              req.url === 'about:blank' || req.url.startsWith('data:')
            }
            javaScriptEnabled
            domStorageEnabled
            originWhitelist={['*']}
          />
        )}

        {/* Map Instruction Hint Overlay */}
        <View
          pointerEvents="none"
          style={[
            styles.mapHintPill,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons name="hand-left-outline" size={13} color={colors.primary} />
          <AppText variant="caption" style={{ color: colors.text, fontSize: 11 }}>
            {t('ui.location.tapMapHint')}
          </AppText>
        </View>
      </View>

      {/* Bottom Selected Location Summary + Confirm CTA */}
      <View
        style={[
          styles.bottomCard,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
          },
        ]}
      >
        {gpsError ? (
          <View
            style={[
              styles.errorRow,
              {
                backgroundColor: colors.warningLight,
                borderColor: colors.warningBorder,
              },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={15} color={colors.warning} />
            <AppText
              variant="caption"
              style={{ color: colors.warning, flex: 1, fontSize: 11 }}
            >
              {gpsError}
            </AppText>
          </View>
        ) : null}

        <View style={styles.selectedInfoRow}>
          <View
            style={[
              styles.pinBadge,
              { backgroundColor: colors.primaryLight },
            ]}
          >
            <Ionicons name="location" size={18} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <AppText variant="bodyBold" style={{ fontSize: 13 }} numberOfLines={1}>
              {resolvingAddress ? t('ui.location.resolving') : selected.label}
            </AppText>
            <AppText variant="caption" style={{ fontSize: 11 }}>
              {`${selected.lat.toFixed(5)}, ${selected.lng.toFixed(5)}`}
            </AppText>
          </View>
        </View>

        <Pressable
          onPress={() => {
            haptics.success();
            onConfirm(selected);
          }}
          style={[styles.confirmBtn, { backgroundColor: colors.primary }]}
        >
          <Ionicons name="checkmark-circle-outline" size={17} color={colors.onPrimary} />
          <AppText
            variant="bodyBold"
            style={{ color: colors.onPrimary, fontSize: 13 }}
          >
            {t('ui.location.confirmLocationBtn')}
          </AppText>
        </Pressable>
      </View>
    </View>
  );

  if (inModal) {
    return <View style={styles.inlineOverlay}>{content}</View>;
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      {content}
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1 },
  inlineOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 40,
  },
  topBar: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gpsHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  presetStrip: {
    borderBottomWidth: 1,
    paddingVertical: spacing.sm,
  },
  presetScroll: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  mapContainer: {
    flex: 1,
    position: 'relative',
  },
  webView: {
    flex: 1,
  },
  offlineFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: 6,
  },
  mapHintPill: {
    position: 'absolute',
    top: spacing.md,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  bottomCard: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.md,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  selectedInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  pinBadge: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
});
