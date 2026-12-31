import type { AppTheme } from '../types/trading';

export type ThemeSceneId =
  | 'auto'
  | 'nairobi'
  | 'morning-desk'
  | 'london'
  | 'evening-study'
  | 'none';

export interface ThemeScene {
  id: Exclude<ThemeSceneId, 'auto' | 'none'>;
  label: string;
  location: string;
  caption: string;
  src: string;
  fallbackGradient: string;
}

export interface GeoCoords {
  lat: number;
  lon: number;
  updatedAt: number;
}

export const LS_SCENE_KEY = 'aitken_trade_scene_v1';
export const LS_GEO_KEY = 'aitken_trade_geo_v1';

export const REAL_SCENES: ThemeScene[] = [
  {
    id: 'nairobi',
    label: 'Nairobi Sunrise',
    location: 'Nairobi, Kenya',
    caption: 'Golden morning light over jacarandas and the skyline',
    src: '/src/assets/images/unlock_nairobi_skyline_1798724806481.jpg',
    fallbackGradient: 'linear-gradient(135deg, #1b3124 0%, #3d4a30 48%, #9b6d34 100%)',
  },
  {
    id: 'morning-desk',
    label: 'Morning Study',
    location: 'Sunlit Desk',
    caption: 'Warm walnut desk, fresh coffee, and garden light',
    src: '/src/assets/images/desk_morning_coffee_1798724806896.jpg',
    fallbackGradient: 'linear-gradient(135deg, #2d261d 0%, #5b4c34 50%, #7d8f66 100%)',
  },
  {
    id: 'london',
    label: 'London Thames',
    location: 'City of London',
    caption: 'Late afternoon sun across the Thames financial district',
    src: '/src/assets/images/london_financial_golden_1798724807710.jpg',
    fallbackGradient: 'linear-gradient(135deg, #263132 0%, #53605b 52%, #b08f63 100%)',
  },
  {
    id: 'evening-study',
    label: 'Evening Study',
    location: 'Dusk Overlook',
    caption: 'Brass lamp warmth overlooking quiet twilight lights',
    src: '/src/assets/images/evening_city_study_1798724807782.jpg',
    fallbackGradient: 'linear-gradient(135deg, #101919 0%, #24231e 55%, #5c3f1f 100%)',
  },
];

function getSceneById(id: Exclude<ThemeSceneId, 'auto' | 'none'>): ThemeScene {
  return REAL_SCENES.find((s) => s.id === id) ?? REAL_SCENES[0];
}

function getDayOfYear(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  return Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start) / 86_400_000);
}

/**
 * Computes approximate astronomical sunrise and sunset in UTC hours (0..24)
 * for any latitude/longitude on a given date using the solar declination formula.
 * Returns null only in polar day/night extremes.
 */
function calcSolarWindowUtc(
  date: Date,
  lat: number,
  lon: number,
): { sunriseUtc: number; sunsetUtc: number } | null {
  const rad = Math.PI / 180;
  const doy = getDayOfYear(date);
  const gamma = ((2 * Math.PI) / 365) * (doy - 1);

  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latRad = lat * rad;
  const cosHa =
    Math.cos(90.833 * rad) / (Math.cos(latRad) * Math.cos(decl)) -
    Math.tan(latRad) * Math.tan(decl);

  if (cosHa > 1 || cosHa < -1) return null;

  const haDeg = Math.acos(cosHa) / rad;
  const sunriseMin = 720 - 4 * (lon + haDeg) - eqTime;
  const sunsetMin = 720 - 4 * (lon - haDeg) - eqTime;
  return {
    sunriseUtc: sunriseMin / 60,
    sunsetUtc: sunsetMin / 60,
  };
}

function normalizeHour(h: number): number {
  return ((h % 24) + 24) % 24;
}

function isInUtcWindow(nowUtc: number, startUtc: number, endUtc: number): boolean {
  const n = normalizeHour(nowUtc);
  const s = normalizeHour(startUtc);
  const e = normalizeHour(endUtc);
  return s <= e ? n >= s && n < e : n >= s || n < e;
}

function detectRegionFromCoords(coords: GeoCoords | null): 'africa' | 'europe' | 'other' {
  if (coords) {
    if (coords.lat >= -35 && coords.lat <= 22 && coords.lon >= 12 && coords.lon <= 52) {
      return 'africa';
    }
    if (coords.lat >= 35 && coords.lat <= 68 && coords.lon >= -15 && coords.lon <= 36) {
      return 'europe';
    }
    return 'other';
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.startsWith('Africa/')) return 'africa';
    if (tz.startsWith('Europe/')) return 'europe';
  } catch {
    // ignore Intl errors
  }
  return 'other';
}

/**
 * Silently selects the natural real-world photograph matching the user's
 * local solar time (morning, midday/afternoon, golden hour, evening/night)
 * and location (GPS coordinates when available, device clock/timezone fallback).
 */
export function resolveAutoSceneByLocationAndTime(
  coords: GeoCoords | null,
  now: Date = new Date(),
): ThemeScene {
  const region = detectRegionFromCoords(coords);
  const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;

  let isDaylight = false;
  let localSolarHour = now.getHours() + now.getMinutes() / 60;
  let morningEndHour = 11.25;
  let goldenStartHour = 16.5;

  if (coords) {
    const solar = calcSolarWindowUtc(now, coords.lat, coords.lon);
    if (solar) {
      const startUtc = solar.sunriseUtc - 0.5;
      const endUtc = solar.sunsetUtc + 0.5;
      isDaylight = isInUtcWindow(utcHour, startUtc, endUtc);
      // Convert to local solar clock relative to midnight at the given longitude
      localSolarHour = normalizeHour(utcHour + coords.lon / 15);
      const sunriseSolar = normalizeHour(solar.sunriseUtc + coords.lon / 15);
      const sunsetSolar = normalizeHour(solar.sunsetUtc + coords.lon / 15);
      morningEndHour = Math.min(12, sunriseSolar + 4.75);
      goldenStartHour = Math.max(morningEndHour + 1, sunsetSolar - 1.5);
    } else {
      isDaylight = localSolarHour >= 6 && localSolarHour < 18.75;
    }
  } else {
    isDaylight = localSolarHour >= 6 && localSolarHour < 18.5;
  }

  // Evening / Night
  if (!isDaylight) {
    return getSceneById('evening-study');
  }

  // Morning (sunrise through late morning)
  if (localSolarHour < morningEndHour) {
    return getSceneById(region === 'africa' ? 'nairobi' : 'morning-desk');
  }

  // Golden hour before sunset
  if (localSolarHour >= goldenStartHour) {
    return getSceneById(region === 'africa' ? 'nairobi' : 'london');
  }

  // Midday / afternoon
  if (region === 'europe') return getSceneById('london');
  return getSceneById('morning-desk');
}

export function resolveActiveScene(
  scenePref: ThemeSceneId,
  _theme: AppTheme,
  coords: GeoCoords | null = null,
  now: Date = new Date(),
): ThemeScene | null {
  if (scenePref === 'none') return null;
  if (scenePref === 'auto') return resolveAutoSceneByLocationAndTime(coords, now);
  return getSceneById(scenePref);
}

export function loadSavedScene(): ThemeSceneId {
  try {
    const raw = localStorage.getItem(LS_SCENE_KEY);
    if (
      raw === 'auto' ||
      raw === 'nairobi' ||
      raw === 'morning-desk' ||
      raw === 'london' ||
      raw === 'evening-study' ||
      raw === 'none'
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function loadSavedGeo(): GeoCoords | null {
  try {
    const raw = localStorage.getItem(LS_GEO_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GeoCoords>;
    if (
      typeof parsed.lat === 'number' &&
      Number.isFinite(parsed.lat) &&
      typeof parsed.lon === 'number' &&
      Number.isFinite(parsed.lon)
    ) {
      return {
        lat: parsed.lat,
        lon: parsed.lon,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveGeo(coords: GeoCoords): void {
  try {
    localStorage.setItem(LS_GEO_KEY, JSON.stringify(coords));
  } catch {
    // ignore storage errors
  }
}
