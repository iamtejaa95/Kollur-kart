import type { ComplexId, OrderStatus, RiderLocation } from '../types/schema';
import { parseBlockNumber, type GeoPoint } from './mapCoords';

export interface TownshipPoint {
  x: number;
  y: number;
}

export interface TownshipRoadSegment {
  d: string;
  tier: 'orr' | 'arterial' | 'lane';
}

export interface TownshipBlockPad {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tone: 'cream' | 'butter' | 'sage' | 'peach';
  rx: number;
}

export interface TownshipMallHub {
  id: ComplexId;
  label: string;
  shortLabel: string;
  subtitle: string;
  x: number;
  y: number;
  geo: GeoPoint;
  accent: 'teal' | 'butter' | 'peach';
}

export interface TownshipParkPatch {
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
}

export interface TownshipTree {
  x: number;
  y: number;
  r: number;
  delay: string;
}

/**
 * Portrait-balanced SVG canvas faithful to the real Kollur Double Bed Room
 * House Township Google Maps footprint (north up, diagonal ORR Service Road
 * along the northeast edge).
 */
export const TOWNSHIP_VIEWBOX = {
  width: 640,
  height: 520,
} as const;

/**
 * Real-world bounding box calibrated to Kollur Double Bedroom Township streets.
 * Maps live rider GPS (lat/lng) directly onto the candy illustrated road grid.
 */
export const TOWNSHIP_GEO_BOUNDS = {
  latMin: 17.4302,
  latMax: 17.4368,
  lngMin: 78.2538,
  lngMax: 78.2606,
} as const;

/** Safe inner canvas frame for projected GPS coordinates (never clips off-map). */
const TOWNSHIP_GRID_RECT = {
  left: 56,
  right: 524,
  top: 42,
  bottom: 454,
} as const;

/**
 * Exact mall-type market hub placements confirmed on the original Google Maps screenshot:
 * - Complex 1: lower-left Dropped pin (teal bookmark)
 * - Complex 2: center bus stop area along main vertical spine road
 * - Complex 3: lower-right Home blue dot
 */
export const TOWNSHIP_COMPLEX_HUBS: readonly TownshipMallHub[] = [
  {
    id: 1,
    label: 'Complex 1',
    shortLabel: 'C1',
    subtitle: 'West Market',
    x: 122,
    y: 372,
    geo: { lat: 17.4315, lng: 78.2548 },
    accent: 'teal',
  },
  {
    id: 2,
    label: 'Complex 2',
    shortLabel: 'C2',
    subtitle: 'Center Hub',
    x: 296,
    y: 250,
    geo: { lat: 17.4335, lng: 78.2572 },
    accent: 'butter',
  },
  {
    id: 3,
    label: 'Complex 3',
    shortLabel: 'C3',
    subtitle: 'East Market',
    x: 406,
    y: 378,
    geo: { lat: 17.4314, lng: 78.2588 },
    accent: 'peach',
  },
] as const;

export function getTownshipHub(complexId: ComplexId): TownshipMallHub {
  return TOWNSHIP_COMPLEX_HUBS.find((h) => h.id === complexId) ?? TOWNSHIP_COMPLEX_HUBS[0];
}

/**
 * Diagonal ORR Service Road polygon clipping the northeast corner of the grid
 * just like the real Google Maps screenshot.
 */
export const TOWNSHIP_OUTLINE_PATH =
  'M 42 36 Q 44 20 62 20 L 382 20 Q 402 20 416 36 L 560 228 Q 572 246 572 268 L 570 434 Q 568 452 548 456 L 68 470 Q 44 470 42 448 Z';

/**
 * Real township street hierarchy matching the screenshot's spines, cross-roads,
 * rounded internal loops, and the diagonal ORR Service Road along the top-right.
 */
export const TOWNSHIP_ROADS: readonly TownshipRoadSegment[] = [
  // ORR Service Road running NW -> SE along northeast edge
  { d: 'M 380 -16 L 656 264', tier: 'orr' },
  { d: 'M 408 -16 L 656 232', tier: 'orr' },

  // Major North-South Arterials
  { d: 'M 68 38 L 62 456', tier: 'arterial' },
  { d: 'M 148 30 L 146 458', tier: 'arterial' },
  { d: 'M 296 28 L 296 454', tier: 'arterial' },
  { d: 'M 398 58 L 404 446', tier: 'arterial' },
  { d: 'M 484 186 L 488 442', tier: 'arterial' },

  // Major East-West Boulevards
  { d: 'M 52 36 L 388 34', tier: 'arterial' },
  { d: 'M 50 132 L 456 128', tier: 'arterial' },
  { d: 'M 48 214 L 510 212', tier: 'arterial' },
  { d: 'M 46 292 L 542 290', tier: 'arterial' },
  { d: 'M 46 372 L 552 364', tier: 'arterial' },
  { d: 'M 54 458 L 548 440', tier: 'arterial' },

  // Secondary internal township lanes matching the rounded rectangular grid
  { d: 'M 66 84 L 424 82', tier: 'lane' },
  { d: 'M 108 36 L 106 214', tier: 'lane' },
  { d: 'M 196 34 L 196 214', tier: 'lane' },
  { d: 'M 246 34 L 246 292', tier: 'lane' },
  { d: 'M 346 32 L 348 292', tier: 'lane' },
  { d: 'M 442 96 L 444 366', tier: 'lane' },

  { d: 'M 148 172 L 472 170', tier: 'lane' },
  { d: 'M 64 252 L 296 250', tier: 'lane' },
  { d: 'M 296 250 L 536 248', tier: 'lane' },

  { d: 'M 194 292 L 194 454', tier: 'lane' },
  { d: 'M 244 292 L 244 452', tier: 'lane' },
  { d: 'M 346 290 L 348 446', tier: 'lane' },
  { d: 'M 526 248 L 532 438', tier: 'lane' },

  { d: 'M 60 332 L 486 328', tier: 'lane' },
  { d: 'M 58 416 L 548 402', tier: 'lane' },

  // Subtle loop exits at bottom-west & mid-east
  { d: 'M 122 372 L 122 458', tier: 'lane' },
  { d: 'M 404 364 L 486 364', tier: 'lane' },
] as const;

/** Soft pocket-park green patches tucked inside real open corners of the grid. */
export const TOWNSHIP_PARKS: readonly TownshipParkPatch[] = [
  { x: 256, y: 140, w: 32, h: 24, rx: 8 },
  { x: 158, y: 224, w: 46, h: 20, rx: 8 },
  { x: 408, y: 222, w: 28, h: 20, rx: 7 },
  { x: 74, y: 302, w: 62, h: 22, rx: 9 },
  { x: 308, y: 300, w: 30, h: 22, rx: 8 },
  { x: 454, y: 300, w: 24, h: 20, rx: 7 },
  { x: 204, y: 382, w: 32, h: 24, rx: 8 },
  { x: 496, y: 374, w: 26, h: 20, rx: 7 },
] as const;

/**
 * Rounded pastel residential apartment pads spanning the continuous township
 * (NOT grouped into 3 gated complex sectors).
 */
export const TOWNSHIP_BLOCK_PADS: readonly TownshipBlockPad[] = [
  // Row 1 (y: 44..76)
  { id: 'r1c1', x: 76, y: 44, w: 24, h: 32, tone: 'butter', rx: 6 },
  { id: 'r1c2', x: 116, y: 44, w: 24, h: 32, tone: 'cream', rx: 6 },
  { id: 'r1c3', x: 158, y: 44, w: 30, h: 30, tone: 'peach', rx: 6 },
  { id: 'r1c4', x: 206, y: 44, w: 32, h: 30, tone: 'cream', rx: 6 },
  { id: 'r1c5', x: 256, y: 44, w: 32, h: 30, tone: 'butter', rx: 6 },
  { id: 'r1c6', x: 306, y: 42, w: 32, h: 30, tone: 'sage', rx: 6 },
  { id: 'r1c7', x: 356, y: 44, w: 32, h: 28, tone: 'cream', rx: 6 },

  // Row 2 (y: 92..124)
  { id: 'r2c1', x: 74, y: 92, w: 26, h: 30, tone: 'cream', rx: 6 },
  { id: 'r2c2', x: 114, y: 92, w: 26, h: 30, tone: 'sage', rx: 6 },
  { id: 'r2c3', x: 158, y: 92, w: 30, h: 30, tone: 'butter', rx: 6 },
  { id: 'r2c4', x: 206, y: 92, w: 32, h: 30, tone: 'cream', rx: 6 },
  { id: 'r2c5', x: 256, y: 92, w: 32, h: 30, tone: 'peach', rx: 6 },
  { id: 'r2c6', x: 306, y: 92, w: 32, h: 30, tone: 'cream', rx: 6 },
  { id: 'r2c7', x: 358, y: 90, w: 30, h: 30, tone: 'butter', rx: 6 },
  { id: 'r2c8', x: 406, y: 96, w: 28, h: 24, tone: 'peach', rx: 6 },

  // Row 3 (y: 140..164)
  { id: 'r3c1', x: 74, y: 142, w: 26, h: 62, tone: 'peach', rx: 7 },
  { id: 'r3c2', x: 114, y: 142, w: 26, h: 62, tone: 'cream', rx: 7 },
  { id: 'r3c3', x: 158, y: 140, w: 30, h: 24, tone: 'sage', rx: 6 },
  { id: 'r3c4', x: 206, y: 140, w: 32, h: 24, tone: 'butter', rx: 6 },
  { id: 'r3c5', x: 306, y: 138, w: 32, h: 24, tone: 'peach', rx: 6 },
  { id: 'r3c6', x: 358, y: 138, w: 32, h: 24, tone: 'cream', rx: 6 },
  { id: 'r3c7', x: 406, y: 138, w: 28, h: 24, tone: 'sage', rx: 6 },

  // Row 4 (y: 180..204)
  { id: 'r4c3', x: 158, y: 180, w: 30, h: 24, tone: 'cream', rx: 6 },
  { id: 'r4c4', x: 206, y: 180, w: 32, h: 24, tone: 'peach', rx: 6 },
  { id: 'r4c5', x: 256, y: 180, w: 32, h: 24, tone: 'cream', rx: 6 },
  { id: 'r4c6', x: 306, y: 178, w: 32, h: 24, tone: 'butter', rx: 6 },
  { id: 'r4c7', x: 358, y: 178, w: 32, h: 24, tone: 'sage', rx: 6 },
  { id: 'r4c8', x: 406, y: 178, w: 28, h: 24, tone: 'cream', rx: 6 },
  { id: 'r4c9', x: 452, y: 182, w: 24, h: 22, tone: 'butter', rx: 6 },

  // Row 5 (y: 222..280) — around central Complex 2 bus stop hub
  { id: 'r5c1', x: 74, y: 224, w: 62, h: 18, tone: 'butter', rx: 6 },
  { id: 'r5c2', x: 74, y: 260, w: 62, h: 22, tone: 'cream', rx: 6 },
  { id: 'r5c3', x: 156, y: 260, w: 80, h: 22, tone: 'sage', rx: 6 },
  { id: 'r5c4', x: 212, y: 224, w: 26, h: 18, tone: 'peach', rx: 5 },
  { id: 'r5c5', x: 358, y: 222, w: 32, h: 20, tone: 'cream', rx: 6 },
  { id: 'r5c6', x: 358, y: 258, w: 32, h: 22, tone: 'peach', rx: 6 },
  { id: 'r5c7', x: 408, y: 258, w: 26, h: 22, tone: 'butter', rx: 6 },
  { id: 'r5c8', x: 452, y: 222, w: 24, h: 20, tone: 'cream', rx: 6 },
  { id: 'r5c9', x: 452, y: 258, w: 24, h: 22, tone: 'sage', rx: 6 },
  { id: 'r5c10', x: 494, y: 222, w: 26, h: 58, tone: 'cream', rx: 6 },

  // Row 6 (y: 300..356)
  { id: 'r6c2', x: 156, y: 300, w: 30, h: 22, tone: 'peach', rx: 6 },
  { id: 'r6c3', x: 204, y: 300, w: 32, h: 22, tone: 'butter', rx: 6 },
  { id: 'r6c4', x: 254, y: 300, w: 34, h: 22, tone: 'cream', rx: 6 },
  { id: 'r6c5', x: 358, y: 300, w: 32, h: 22, tone: 'butter', rx: 6 },
  { id: 'r6c6', x: 408, y: 300, w: 26, h: 20, tone: 'cream', rx: 6 },
  { id: 'r6c7', x: 494, y: 298, w: 26, h: 22, tone: 'peach', rx: 6 },

  { id: 'r6b1', x: 74, y: 340, w: 62, h: 20, tone: 'cream', rx: 6 },
  { id: 'r6b2', x: 156, y: 340, w: 30, h: 22, tone: 'butter', rx: 6 },
  { id: 'r6b3', x: 204, y: 340, w: 32, h: 22, tone: 'cream', rx: 6 },
  { id: 'r6b4', x: 254, y: 340, w: 34, h: 22, tone: 'sage', rx: 6 },
  { id: 'r6b5', x: 306, y: 340, w: 32, h: 22, tone: 'peach', rx: 6 },
  { id: 'r6b6', x: 358, y: 338, w: 32, h: 22, tone: 'cream', rx: 6 },
  { id: 'r6b7', x: 454, y: 336, w: 24, h: 20, tone: 'butter', rx: 6 },
  { id: 'r6b8', x: 496, y: 336, w: 26, h: 20, tone: 'cream', rx: 6 },

  // Row 7 (y: 382..448) — around Complex 1 (west) & Complex 3 (east)
  { id: 'r7c1', x: 72, y: 382, w: 40, h: 24, tone: 'sage', rx: 6 },
  { id: 'r7c2', x: 156, y: 382, w: 30, h: 24, tone: 'cream', rx: 6 },
  { id: 'r7c3', x: 254, y: 382, w: 34, h: 24, tone: 'butter', rx: 6 },
  { id: 'r7c4', x: 306, y: 380, w: 32, h: 24, tone: 'cream', rx: 6 },
  { id: 'r7c5', x: 358, y: 378, w: 32, h: 24, tone: 'sage', rx: 6 },
  { id: 'r7c6', x: 454, y: 374, w: 26, h: 22, tone: 'cream', rx: 6 },

  { id: 'r8c1', x: 72, y: 424, w: 40, h: 26, tone: 'peach', rx: 6 },
  { id: 'r8c2', x: 156, y: 424, w: 30, h: 26, tone: 'butter', rx: 6 },
  { id: 'r8c3', x: 204, y: 424, w: 32, h: 24, tone: 'peach', rx: 6 },
  { id: 'r8c4', x: 254, y: 424, w: 34, h: 22, tone: 'cream', rx: 6 },
  { id: 'r8c5', x: 306, y: 420, w: 32, h: 22, tone: 'butter', rx: 6 },
  { id: 'r8c6', x: 358, y: 416, w: 32, h: 22, tone: 'cream', rx: 6 },
  { id: 'r8c7', x: 416, y: 412, w: 22, h: 22, tone: 'sage', rx: 6 },
  { id: 'r8c8', x: 454, y: 410, w: 26, h: 22, tone: 'peach', rx: 6 },
  { id: 'r8c9', x: 496, y: 408, w: 26, h: 22, tone: 'butter', rx: 6 },
] as const;

export const TOWNSHIP_TREES: readonly TownshipTree[] = [
  { x: 268, y: 150, r: 6.5, delay: '0s' },
  { x: 170, y: 233, r: 5.5, delay: '-1.3s' },
  { x: 192, y: 235, r: 6.0, delay: '-2.7s' },
  { x: 420, y: 231, r: 5.8, delay: '-0.6s' },
  { x: 88, y: 312, r: 6.2, delay: '-2.1s' },
  { x: 118, y: 313, r: 5.5, delay: '-3.4s' },
  { x: 322, y: 310, r: 6.0, delay: '-1.8s' },
  { x: 218, y: 392, r: 6.4, delay: '-0.9s' },
  { x: 508, y: 384, r: 5.5, delay: '-2.5s' },
  { x: 548, y: 332, r: 6.8, delay: '-1.1s' },
  { x: 546, y: 274, r: 6.2, delay: '-3.1s' },
  { x: 28, y: 184, r: 7.2, delay: '-0.4s' },
  { x: 26, y: 282, r: 6.8, delay: '-1.9s' },
  { x: 26, y: 402, r: 7.5, delay: '-2.9s' },
  { x: 396, y: 486, r: 6.5, delay: '-1.5s' },
  { x: 132, y: 490, r: 7.0, delay: '-0.2s' },
] as const;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function isValidTownshipGeo(point?: { lat?: number | null; lng?: number | null } | null): point is GeoPoint {
  return Boolean(
    point &&
      typeof point.lat === 'number' &&
      typeof point.lng === 'number' &&
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lng) &&
      Math.abs(point.lat) > 0.1 &&
      Math.abs(point.lng) > 0.1
  );
}

/**
 * Checks whether a live rider GPS ping is near Kollur Double Bedroom Township
 * (~1.5km tolerance) so obviously wrong mock/IP coordinates gracefully fall back.
 */
export function isPointNearTownship(point?: { lat?: number | null; lng?: number | null } | null): boolean {
  if (!isValidTownshipGeo(point)) return false;
  const latPad = 0.015;
  const lngPad = 0.015;
  return (
    point.lat >= TOWNSHIP_GEO_BOUNDS.latMin - latPad &&
    point.lat <= TOWNSHIP_GEO_BOUNDS.latMax + latPad &&
    point.lng >= TOWNSHIP_GEO_BOUNDS.lngMin - lngPad &&
    point.lng <= TOWNSHIP_GEO_BOUNDS.lngMax + lngPad
  );
}

/**
 * Projects a real GPS coordinate (lat, lng) onto the candy-styled Kollur
 * Township road grid canvas, clamped strictly inside the visible township bounds.
 */
export function projectGeoToTownship(point: GeoPoint): TownshipPoint {
  const { latMin, latMax, lngMin, lngMax } = TOWNSHIP_GEO_BOUNDS;
  const nx = clamp((point.lng - lngMin) / (lngMax - lngMin), 0, 1);
  const ny = clamp((latMax - point.lat) / (latMax - latMin), 0, 1);
  const x = TOWNSHIP_GRID_RECT.left + nx * (TOWNSHIP_GRID_RECT.right - TOWNSHIP_GRID_RECT.left);
  const y = TOWNSHIP_GRID_RECT.top + ny * (TOWNSHIP_GRID_RECT.bottom - TOWNSHIP_GRID_RECT.top);
  return {
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
  };
}

/**
 * Resolves any customer apartment block ("Block 1" – "Block 118") deterministically
 * onto one of the continuous township apartment pads (NOT separated into 3 sectors).
 */
export function resolveTownshipBlockPoint(
  complexFallback: ComplexId,
  blockTower?: string
): { point: TownshipPoint; blockNumber: number | null } {
  const blockNum = parseBlockNumber(blockTower || '');
  if (blockNum !== null) {
    const pad = TOWNSHIP_BLOCK_PADS[(blockNum - 1) % TOWNSHIP_BLOCK_PADS.length];
    return {
      point: {
        x: Number((pad.x + pad.w / 2).toFixed(1)),
        y: Number((pad.y + pad.h / 2).toFixed(1)),
      },
      blockNumber: blockNum,
    };
  }
  // Fallback gently offset from the customer's chosen complex area
  const hub = getTownshipHub(complexFallback);
  return {
    point: {
      x: Number(clamp(hub.x + 28, TOWNSHIP_GRID_RECT.left + 12, TOWNSHIP_GRID_RECT.right - 12).toFixed(1)),
      y: Number(clamp(hub.y - 42, TOWNSHIP_GRID_RECT.top + 12, TOWNSHIP_GRID_RECT.bottom - 12).toFixed(1)),
    },
    blockNumber: null,
  };
}

const MAJOR_X_ROADS = [66, 148, 296, 400, 486] as const;
const MAJOR_Y_ROADS = [36, 132, 214, 292, 370, 452] as const;

function nearestValue(target: number, options: readonly number[]): number {
  let best = options[0];
  let bestDist = Math.abs(target - best);
  for (const val of options) {
    const d = Math.abs(target - val);
    if (d < bestDist) {
      best = val;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Builds a clean street-following polyline along Kollur Township's real spines
 * and cross-boulevards connecting the shop's mall hub to the customer's block.
 */
export function buildTownshipStreetRoute(from: TownshipPoint, to: TownshipPoint): {
  points: TownshipPoint[];
  svgPath: string;
} {
  const startYRoad = nearestValue(from.y, MAJOR_Y_ROADS);
  const endXRoad = nearestValue(to.x, MAJOR_X_ROADS);
  const endYRoad = nearestValue(to.y, MAJOR_Y_ROADS);

  const raw: TownshipPoint[] = [
    from,
    { x: from.x, y: startYRoad },
    { x: endXRoad, y: startYRoad },
    { x: endXRoad, y: endYRoad },
    { x: to.x, y: endYRoad },
    to,
  ];

  // Deduplicate adjacent identical points
  const points: TownshipPoint[] = [];
  for (const pt of raw) {
    const prev = points[points.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 2) {
      points.push({ x: Number(pt.x.toFixed(1)), y: Number(pt.y.toFixed(1)) });
    }
  }

  // Build rounded street-corner SVG path using gentle quadratic curves
  if (points.length <= 2) {
    const p0 = points[0] ?? from;
    const p1 = points[1] ?? to;
    return {
      points: [p0, p1],
      svgPath: `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y}`,
    };
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y);
    const radius = Math.min(12, d1 * 0.35, d2 * 0.35);
    const inX = curr.x - ((curr.x - prev.x) / Math.max(1, d1)) * radius;
    const inY = curr.y - ((curr.y - prev.y) / Math.max(1, d1)) * radius;
    const outX = curr.x + ((next.x - curr.x) / Math.max(1, d2)) * radius;
    const outY = curr.y + ((next.y - curr.y) / Math.max(1, d2)) * radius;
    d += ` L ${inX.toFixed(1)} ${inY.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${outX.toFixed(1)} ${outY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;

  return { points, svgPath: d };
}

/**
 * Evaluates position and facing direction along a multi-segment street polyline
 * for parameter t in [0, 1].
 */
export function sampleTownshipPolyline(
  points: readonly TownshipPoint[],
  tInput: number
): { x: number; y: number; angleDeg: number; facingLeft: boolean } {
  if (points.length === 0) {
    return { x: 296, y: 250, angleDeg: 0, facingLeft: false };
  }
  if (points.length === 1) {
    return { x: points[0].x, y: points[0].y, angleDeg: 0, facingLeft: false };
  }

  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    segLengths.push(len);
    total += len;
  }

  if (total <= 0.1) {
    return { x: points[0].x, y: points[0].y, angleDeg: 0, facingLeft: false };
  }

  const t = clamp(tInput, 0, 1);
  let target = t * total;
  for (let i = 0; i < segLengths.length; i += 1) {
    const segLen = segLengths[i];
    if (target <= segLen || i === segLengths.length - 1) {
      const localT = segLen > 0 ? clamp(target / segLen, 0, 1) : 0;
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      return {
        x: Number((a.x + dx * localT).toFixed(1)),
        y: Number((a.y + dy * localT).toFixed(1)),
        angleDeg: Number(((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1)),
        facingLeft: dx < -0.5,
      };
    }
    target -= segLen;
  }

  const last = points[points.length - 1];
  return { x: last.x, y: last.y, angleDeg: 0, facingLeft: false };
}

/**
 * Resolves the rider scooter position on the candy Kollur Township map:
 * prefers real live rider GPS coordinates when streaming during delivery,
 * otherwise glides smoothly along the street route according to order status.
 */
export function resolveRiderTownshipPosition(params: {
  status: OrderStatus;
  routePoints: readonly TownshipPoint[];
  riderLocation?: RiderLocation | GeoPoint | null;
  progressPct?: number;
}): { x: number; y: number; headingDeg: number; facingLeft: boolean; source: 'live_gps' | 'route_stage' } {
  const { status, routePoints, riderLocation, progressPct = 0 } = params;

  if (status === 'out_for_delivery' && isPointNearTownship(riderLocation)) {
    const projected = projectGeoToTownship(riderLocation as GeoPoint);
    const dest = routePoints[routePoints.length - 1];
    const explicitHeading =
      riderLocation && 'heading' in riderLocation && typeof riderLocation.heading === 'number' && Number.isFinite(riderLocation.heading)
        ? riderLocation.heading
        : null;
    const vectorDeg = dest
      ? Number((((Math.atan2(dest.y - projected.y, dest.x - projected.x) * 180) / Math.PI) + 90).toFixed(1))
      : 90;
    return {
      x: projected.x,
      y: projected.y,
      headingDeg: explicitHeading ?? vectorDeg,
      facingLeft: dest ? dest.x < projected.x - 1 : false,
      source: 'live_gps',
    };
  }

  let routeT = 0;
  if (status === 'delivered') {
    routeT = 1;
  } else if (status === 'out_for_delivery') {
    // Map continuous progressPct [62..96] -> [0.22..0.92] along road route
    routeT = clamp(0.22 + ((progressPct - 62) / 34) * 0.7, 0.2, 0.92);
  } else if (status === 'ready_for_pickup') {
    routeT = 0.08;
  } else {
    routeT = 0;
  }

  const sample = sampleTownshipPolyline(routePoints, routeT);
  return {
    x: sample.x,
    y: sample.y,
    headingDeg: Number((sample.angleDeg + 90).toFixed(1)),
    facingLeft: sample.facingLeft,
    source: 'route_stage',
  };
}
