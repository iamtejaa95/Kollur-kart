import {
  estimateEtaMinutes,
  getBlockCoordinates,
  haversineMeters,
  type GeoPoint,
} from './mapCoords';
import type { Order, OrderStatus, RiderLocation, Shop } from '../types/schema';

export const CONFIRMED_ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = [
  'accepted',
  'packing',
  'ready_for_pickup',
  'out_for_delivery',
];

export type MorphStage = 'confirmed' | 'packing' | 'ready_bike' | 'riding' | 'delivered';

export interface OrderProgressMeta {
  stepIndex: number; // 1..4
  totalSteps: number; // 4
  progressPct: number; // 28 | 54 | 78 | 95
  label: string;
  shortHint: string;
  ctaLabel: string;
}

export interface ProgressCheckpoint {
  id: MorphStage;
  label: string;
  pct: number;
  reached: boolean;
}

export interface ContinuousOrderProgress {
  progressPct: number; // 0..100 continuous value
  morphStage: MorphStage;
  stageLabel: string;
  shortHint: string;
  arrivalTimeLabel: string;
  hasLiveGps: boolean;
  distanceMeters: number | null;
  etaMinutes: number | null;
  checkpoints: ProgressCheckpoint[];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function isValidGeoPoint(pt?: { lat?: number | null; lng?: number | null } | null): pt is GeoPoint {
  return Boolean(
    pt &&
      typeof pt.lat === 'number' &&
      typeof pt.lng === 'number' &&
      Number.isFinite(pt.lat) &&
      Number.isFinite(pt.lng)
  );
}

/** Formats a timestamp as a concise 12-hour clock label (e.g. "4:25 PM"). */
export function formatArrivalClock(timestampMs: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
      .format(new Date(timestampMs))
      .toUpperCase();
  } catch {
    const d = new Date(timestampMs);
    const hrs = d.getHours();
    const mins = String(d.getMinutes()).padStart(2, '0');
    const period = hrs >= 12 ? 'PM' : 'AM';
    return `${hrs % 12 || 12}:${mins} ${period}`;
  }
}

/** Formats a delivered timestamp nicely (clock time if today, else short date + time). */
export function formatDeliveredTimestamp(iso?: string | null, nowMs = Date.now()): string {
  if (!iso) return 'Delivered';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return 'Delivered';
  const d = new Date(parsed);
  const now = new Date(nowMs);
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const time = formatArrivalClock(parsed);
  if (sameDay) return time;
  try {
    const dayStr = new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
    }).format(d);
    return `${dayStr}, ${time}`;
  } catch {
    return time;
  }
}

export function isConfirmedActiveOrder(order?: Pick<Order, 'status'> | null): boolean {
  if (!order) return false;
  return CONFIRMED_ACTIVE_ORDER_STATUSES.includes(order.status);
}

/**
 * Picks the highest-priority confirmed active order for the customer
 * (prefers out_for_delivery, then ready_for_pickup, packing, accepted).
 */
export function selectPrimaryConfirmedOrder(orders: Order[]): Order | null {
  const priority: Record<string, number> = {
    out_for_delivery: 4,
    ready_for_pickup: 3,
    packing: 2,
    accepted: 1,
  };
  let best: Order | null = null;
  let bestRank = 0;
  for (const order of orders) {
    const rank = priority[order.status] ?? 0;
    if (rank > bestRank) {
      bestRank = rank;
      best = order;
    }
  }
  return best;
}

export function getOrderProgressMeta(status: OrderStatus): OrderProgressMeta | null {
  switch (status) {
    case 'accepted':
      return {
        stepIndex: 1,
        totalSteps: 4,
        progressPct: 28,
        label: 'Order Confirmed',
        shortHint: 'Preparing your order',
        ctaLabel: 'Track',
      };
    case 'packing':
      return {
        stepIndex: 2,
        totalSteps: 4,
        progressPct: 54,
        label: 'Packing Items',
        shortHint: 'Getting your basket ready',
        ctaLabel: 'Track',
      };
    case 'ready_for_pickup':
      return {
        stepIndex: 3,
        totalSteps: 4,
        progressPct: 78,
        label: 'Ready for Pickup',
        shortHint: 'Rider picking up shortly',
        ctaLabel: 'Track',
      };
    case 'out_for_delivery':
      return {
        stepIndex: 4,
        totalSteps: 4,
        progressPct: 95,
        label: 'Out for Delivery',
        shortHint: 'On the way',
        ctaLabel: 'Track',
      };
    default:
      return null;
  }
}

/**
 * Computes continuous 0..100 progress and a calm clock arrival-time label
 * (e.g., "Arrives 4:25 PM") without cluttering UI with "Live GPS" or meter strings.
 */
export function computeContinuousOrderProgress(params: {
  order: Pick<Order, 'status' | 'complex_id' | 'block_tower' | 'rider_location'> & {
    events?: Order['events'];
    created_at?: string;
  };
  shop?: Pick<Shop, 'lat' | 'lng' | 'complex_id'> | null;
  riderLocation?: RiderLocation | GeoPoint | null;
  nowMs?: number;
}): ContinuousOrderProgress | null {
  const { order, shop, nowMs = Date.now() } = params;
  const activeRiderLoc = params.riderLocation ?? order.rider_location ?? null;

  let progressPct: number;
  let morphStage: MorphStage;
  let stageLabel: string;
  let shortHint: string;
  let arrivalTimeLabel: string;
  let hasLiveGps = false;
  let distanceMeters: number | null = null;
  let etaMinutes: number | null = null;

  switch (order.status) {
    case 'placed':
      progressPct = 6;
      morphStage = 'confirmed';
      stageLabel = 'Confirming';
      shortHint = 'Sending order to shop';
      arrivalTimeLabel = 'Confirming';
      break;
    case 'accepted':
      progressPct = 12;
      morphStage = 'confirmed';
      stageLabel = 'Confirmed';
      etaMinutes = 18;
      arrivalTimeLabel = `Arrives ${formatArrivalClock(nowMs + etaMinutes * 60_000)}`;
      shortHint = arrivalTimeLabel;
      break;
    case 'packing':
      progressPct = 34;
      morphStage = 'packing';
      stageLabel = 'Packing';
      etaMinutes = 14;
      arrivalTimeLabel = `Arrives ${formatArrivalClock(nowMs + etaMinutes * 60_000)}`;
      shortHint = arrivalTimeLabel;
      break;
    case 'ready_for_pickup':
      progressPct = 56;
      morphStage = 'ready_bike';
      stageLabel = 'Ready';
      etaMinutes = 10;
      arrivalTimeLabel = `Arrives ${formatArrivalClock(nowMs + etaMinutes * 60_000)}`;
      shortHint = arrivalTimeLabel;
      break;
    case 'out_for_delivery': {
      morphStage = 'riding';
      stageLabel = 'On the way';
      etaMinutes = 8;
      arrivalTimeLabel = `Arrives ${formatArrivalClock(nowMs + etaMinutes * 60_000)}`;
      shortHint = arrivalTimeLabel;
      progressPct = 70;

      const destPoint = getBlockCoordinates(order.complex_id, order.block_tower);
      const shopHasCoords =
        shop != null &&
        typeof shop.lat === 'number' &&
        typeof shop.lng === 'number' &&
        Number.isFinite(shop.lat) &&
        Number.isFinite(shop.lng);
      const shopPoint: GeoPoint = shopHasCoords
        ? { lat: shop.lat, lng: shop.lng }
        : getBlockCoordinates(shop?.complex_id ?? order.complex_id, '');

      if (isValidGeoPoint(activeRiderLoc)) {
        const riderPoint = { lat: activeRiderLoc.lat, lng: activeRiderLoc.lng };
        const totalDist = Math.max(40, haversineMeters(shopPoint, destPoint));
        const remainingDist = haversineMeters(riderPoint, destPoint);
        const ratio = clamp(1 - remainingDist / totalDist, 0, 1);

        hasLiveGps = true;
        distanceMeters = remainingDist;
        etaMinutes = estimateEtaMinutes(riderPoint, destPoint);
        progressPct = Math.round((62 + ratio * 34) * 10) / 10;

        if (remainingDist <= 60) {
          arrivalTimeLabel = 'Arriving now';
          shortHint = 'Arriving now';
        } else {
          arrivalTimeLabel = `Arrives ${formatArrivalClock(nowMs + etaMinutes * 60_000)}`;
          shortHint = arrivalTimeLabel;
        }
      }
      break;
    }
    case 'delivered': {
      progressPct = 100;
      morphStage = 'delivered';
      stageLabel = 'Delivered';
      const deliveredIso =
        order.events?.find((e) => e.status === 'delivered')?.created_at ?? order.created_at;
      const deliveredAt = formatDeliveredTimestamp(deliveredIso, nowMs);
      arrivalTimeLabel = deliveredAt === 'Delivered' ? 'Delivered' : `Delivered ${deliveredAt}`;
      shortHint = arrivalTimeLabel;
      break;
    }
    default:
      return null;
  }

  const checkpoints: ProgressCheckpoint[] = [
    { id: 'confirmed', label: 'Confirmed', pct: 12, reached: progressPct >= 10 },
    { id: 'packing', label: 'Packing', pct: 34, reached: progressPct >= 32 },
    { id: 'ready_bike', label: 'Ready', pct: 56, reached: progressPct >= 54 },
    { id: 'riding', label: 'On way', pct: 76, reached: morphStage === 'riding' || morphStage === 'delivered' },
    { id: 'delivered', label: 'Done', pct: 96, reached: progressPct >= 100 },
  ];

  return {
    progressPct: clamp(progressPct, 0, 100),
    morphStage,
    stageLabel,
    shortHint,
    arrivalTimeLabel,
    hasLiveGps,
    distanceMeters,
    etaMinutes,
    checkpoints,
  };
}
