import type { ComplexId } from '../types/schema';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ComplexZoneMeta {
  id: ComplexId;
  label: string;
  blocksRangeLabel: string;
  minBlock: number;
  maxBlock: number;
  center: GeoPoint;
  radiusMeters: number;
}

/** Real-world OpenStreetMap coordinates centered on Kollur 2BHK Double Bedroom Housing Colony, Hyderabad */
export const KOLLUR_MAP_CENTER: GeoPoint = {
  lat: 17.4335,
  lng: 78.2572,
};

export const COMPLEX_ZONES: ComplexZoneMeta[] = [
  {
    id: 1,
    label: 'Complex 1',
    blocksRangeLabel: 'Blocks 1–40',
    minBlock: 1,
    maxBlock: 40,
    center: { lat: 17.4315, lng: 78.2565 },
    radiusMeters: 170,
  },
  {
    id: 2,
    label: 'Complex 2',
    blocksRangeLabel: 'Blocks 41–80',
    minBlock: 41,
    maxBlock: 80,
    center: { lat: 17.4335, lng: 78.2576 },
    radiusMeters: 175,
  },
  {
    id: 3,
    label: 'Complex 3',
    blocksRangeLabel: 'Blocks 81–118',
    minBlock: 81,
    maxBlock: 118,
    center: { lat: 17.4356, lng: 78.2572 },
    radiusMeters: 170,
  },
];

export function getComplexZone(complexId: ComplexId): ComplexZoneMeta {
  return COMPLEX_ZONES.find((z) => z.id === complexId) ?? COMPLEX_ZONES[0];
}

/**
 * Ensures any shop coordinate sits strictly INSIDE its assigned Complex zone boundary.
 */
export function ensurePointInsideComplex(
  complexId: ComplexId,
  candidate?: { lat?: number; lng?: number } | null,
  slotIndex = 0
): GeoPoint {
  const zone = getComplexZone(complexId);
  if (
    candidate &&
    typeof candidate.lat === 'number' &&
    typeof candidate.lng === 'number' &&
    Number.isFinite(candidate.lat) &&
    Number.isFinite(candidate.lng)
  ) {
    const dist = haversineMeters(candidate as GeoPoint, zone.center);
    if (dist <= Math.max(40, zone.radiusMeters - 25)) {
      return {
        lat: Number(candidate.lat.toFixed(6)),
        lng: Number(candidate.lng.toFixed(6)),
      };
    }
  }
  const angle = ((slotIndex % 6) * Math.PI) / 3;
  const radiusScale = 0.00045;
  return {
    lat: Number((zone.center.lat + Math.sin(angle) * radiusScale).toFixed(6)),
    lng: Number((zone.center.lng + Math.cos(angle) * radiusScale).toFixed(6)),
  };
}

export function parseBlockNumber(blockTower: string): number | null {
  const m = String(blockTower || '').match(/(\d{1,3})/);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num < 1 || num > 118) return null;
  return num;
}

export function inferComplexFromBlock(blockNum: number | null, fallbackComplex: ComplexId = 1): ComplexId {
  if (blockNum === null) return fallbackComplex;
  if (blockNum <= 40) return 1;
  if (blockNum <= 80) return 2;
  return 3;
}

/**
 * Computes deterministic block coordinates arranged inside each real Kollur 2BHK complex zone,
 * aligned with OpenStreetMap streets (zero paid Geocoding APIs).
 */
export function getBlockCoordinates(complexId: ComplexId, blockTower: string): GeoPoint {
  const parsedBlock = parseBlockNumber(blockTower);
  const effectiveComplex = parsedBlock ? inferComplexFromBlock(parsedBlock, complexId) : complexId;
  const zone = COMPLEX_ZONES.find((z) => z.id === effectiveComplex) ?? COMPLEX_ZONES[0];

  if (!parsedBlock) {
    return { ...zone.center };
  }

  const localIdx = Math.max(0, parsedBlock - zone.minBlock);
  const cols = 8;
  const col = localIdx % cols;
  const row = Math.floor(localIdx / cols);

  const latOffset = (row - 2) * 0.00038;
  const lngOffset = (col - 3.5) * 0.00036;

  return {
    lat: Number((zone.center.lat + latOffset).toFixed(6)),
    lng: Number((zone.center.lng + lngOffset).toFixed(6)),
  };
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthR = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return Math.round(2 * earthR * Math.asin(Math.min(1, Math.sqrt(h))));
}

/**
 * Estimates neighborhood delivery ETA in minutes based on scooter/walking speed inside complex.
 */
export function estimateEtaMinutes(from: GeoPoint, to: GeoPoint): number {
  const distM = haversineMeters(from, to);
  return Math.max(1, Math.min(25, Math.ceil(distM / 180) + 1));
}

const roadRouteCache = new Map<string, { coords: [number, number][]; distanceMeters: number; durationSeconds: number }>();

/**
 * Fetches real street-following route polyline from free OpenStreetMap OSRM router,
 * falling back smoothly to direct waypoint segments if offline or unavailable.
 */
export async function fetchRoadRoute(
  waypoints: GeoPoint[],
  signal?: AbortSignal
): Promise<{ coords: [number, number][]; distanceMeters: number; durationSeconds: number; viaRoad: boolean }> {
  const clean = waypoints.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const fallbackCoords: [number, number][] = clean.map((p) => [p.lat, p.lng]);
  const fallbackDist = clean.reduce(
    (sum, pt, idx) => (idx === 0 ? 0 : sum + haversineMeters(clean[idx - 1], pt)),
    0
  );
  if (clean.length < 2) {
    return { coords: fallbackCoords, distanceMeters: fallbackDist, durationSeconds: 60, viaRoad: false };
  }

  const key = clean.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(';');
  const cached = roadRouteCache.get(key);
  if (cached) {
    return { ...cached, viaRoad: true };
  }

  try {
    const osrmPath = clean.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${osrmPath}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error('OSRM unavailable');
    const data = (await res.json()) as {
      code?: string;
      routes?: {
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
      }[];
    };
    const route = data.routes?.[0];
    const rawCoords = route?.geometry?.coordinates;
    if (data.code === 'Ok' && Array.isArray(rawCoords) && rawCoords.length >= 2) {
      const coords: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);
      const result = {
        coords,
        distanceMeters: Math.round(route?.distance ?? fallbackDist),
        durationSeconds: Math.round(route?.duration ?? Math.max(60, Math.round(fallbackDist / 3))),
      };
      roadRouteCache.set(key, result);
      return { ...result, viaRoad: true };
    }
  } catch {
    // Smooth fallback when offline or rate-limited
  }

  return {
    coords: fallbackCoords,
    distanceMeters: fallbackDist,
    durationSeconds: Math.max(60, Math.round(fallbackDist / 3)),
    viaRoad: false,
  };
}
