import * as Location from 'expo-location';

export interface GeoLocation {
  lat: number;
  lng: number;
  label: string;
}

export interface PresetLocation extends GeoLocation {
  id: string;
  shortName: string;
}

export const DEFAULT_SRI_LANKA_LOCATION: GeoLocation = {
  lat: 6.9062,
  lng: 79.8528,
  label: 'Colombo 03, Western Province',
};

export const SRI_LANKA_PRESET_LOCATIONS: readonly PresetLocation[] = [
  {
    id: 'colombo-03',
    shortName: 'Colombo 03',
    label: 'Colombo 03 (Kollupitiya)',
    lat: 6.9062,
    lng: 79.8528,
  },
  {
    id: 'dehiwala',
    shortName: 'Dehiwala',
    label: 'Dehiwala, Colombo',
    lat: 6.8511,
    lng: 79.8659,
  },
  {
    id: 'nugegoda',
    shortName: 'Nugegoda',
    label: 'Nugegoda, Colombo',
    lat: 6.8649,
    lng: 79.8997,
  },
  {
    id: 'kandy',
    shortName: 'Kandy',
    label: 'Peradeniya Rd, Kandy',
    lat: 7.2833,
    lng: 80.6272,
  },
  {
    id: 'negombo',
    shortName: 'Negombo',
    label: 'Lewis Place, Negombo',
    lat: 7.2328,
    lng: 79.8414,
  },
  {
    id: 'galle',
    shortName: 'Galle',
    label: 'Galle Fort, Southern Province',
    lat: 6.0329,
    lng: 80.2168,
  },
] as const;

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Calculates great-circle distance in kilometers using the Haversine formula. */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/** Formats distance cleanly (e.g. "450 m", "1.4 km", "14 km"). */
export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '—';
  if (km < 1) {
    const meters = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return `${meters} m`;
  }
  if (km < 10) {
    return `${km.toFixed(1)} km`;
  }
  return `${Math.round(km)} km`;
}

/** Finds nearest curated Sri Lanka landmark label if reverse-geocoding is unavailable. */
export function fallbackLabelForCoords(lat: number, lng: number): string {
  let nearest: PresetLocation = SRI_LANKA_PRESET_LOCATIONS[0]!;
  let minKm = Infinity;
  for (const preset of SRI_LANKA_PRESET_LOCATIONS) {
    const km = haversineDistanceKm(lat, lng, preset.lat, preset.lng);
    if (km < minKm) {
      minKm = km;
      nearest = preset;
    }
  }
  if (minKm <= 12) {
    return nearest.label;
  }
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

/** Converts coordinates into a readable neighborhood/city label via Expo Location. */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<string> {
  try {
    const results = await Location.reverseGeocodeAsync({
      latitude: lat,
      longitude: lng,
    });
    const first = results[0];
    if (first) {
      const parts = [
        first.street || first.name,
        first.district || first.subregion || first.city,
        first.city && first.city !== first.district ? first.city : null,
      ].filter((p): p is string => Boolean(p && p.trim().length > 0));

      const unique = Array.from(new Set(parts));
      if (unique.length > 0) {
        return unique.slice(0, 2).join(', ');
      }
    }
  } catch {
    // Fall back gracefully when offline or on simulators without geocoder
  }
  return fallbackLabelForCoords(lat, lng);
}

/** Requests foreground location permission and returns current GPS position + label. */
export async function fetchCurrentGpsLocation(): Promise<{
  ok: boolean;
  location?: GeoLocation;
  permissionDenied?: boolean;
}> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      return { ok: false, permissionDenied: true };
    }

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const label = await reverseGeocodeCoords(lat, lng);
    return {
      ok: true,
      location: { lat, lng, label },
    };
  } catch {
    return { ok: false };
  }
}

/**
 * Watches live GPS coordinates while the app is open (if permission is already granted
 * or granted on prompt), calling `onUpdate` whenever the user moves ~100m+.
 */
export async function startLiveGpsWatch(
  onUpdate: (loc: GeoLocation) => void,
  promptIfUndetermined = false,
): Promise<(() => void) | null> {
  try {
    const existing = await Location.getForegroundPermissionsAsync();
    let granted = existing.status === 'granted';
    if (!granted && promptIfUndetermined && existing.canAskAgain) {
      const requested = await Location.requestForegroundPermissionsAsync();
      granted = requested.status === 'granted';
    }
    if (!granted) return null;

    const sub = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        distanceInterval: 100,
        timeInterval: 30000,
      },
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const label = await reverseGeocodeCoords(lat, lng);
        onUpdate({ lat, lng, label });
      },
    );

    return () => {
      sub.remove();
    };
  } catch {
    return null;
  }
}
