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
  progressPct: number; // 25 | 50 | 75 | 100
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
        shortHint: 'Shop accepted your order',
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
        shortHint: 'Rider arriving at shop',
        ctaLabel: 'Track',
      };
    case 'out_for_delivery':
      return {
        stepIndex: 4,
        totalSteps: 4,
        progressPct: 95,
        label: 'Out for Delivery',
        shortHint: 'Rider is on the way',
        ctaLabel: 'Track',
      };
    default:
      return null;
  }
}

/**
 * Computes continuous 0..100 progress for the animated shape-morphing order bar.
 * During `out_for_delivery`, advances smoothly from 66% to 96% using live rider
 * Haversine GPS distance between the shop and the customer's apartment block.
 */
export function computeContinuousOrderProgress(params: {
  order: Pick<Order, 'status' | 'complex_id' | 'block_tower' | 'rider_location'>;
  shop?: Pick<Shop, 'lat' | 'lng' | 'complex_id'> | null;
  riderLocation?: RiderLocation | GeoPoint | null;
}): ContinuousOrderProgress | null {
  const { order, shop } = params;
  const activeRiderLoc = params.riderLocation ?? order.rider_location ?? null;

  let progressPct: number;
  let morphStage: MorphStage;
  let stageLabel: string;
  let shortHint: string;
  let hasLiveGps = false;
  let distanceMeters: number | null = null;
  let etaMinutes: number | null = null;

  switch (order.status) {
    case 'placed':
      progressPct = 6;
      morphStage = 'confirmed';
      stageLabel = 'Waiting for Shop';
      shortHint = 'Sending order to shop';
      break;
    case 'accepted':
      progressPct = 12;
      morphStage = 'confirmed';
      stageLabel = 'Confirmed';
      shortHint = 'Shop accepted your order';
      break;
    case 'packing':
      progressPct = 34;
      morphStage = 'packing';
      stageLabel = 'Packing';
      shortHint = 'Getting your basket ready';
      break;
    case 'ready_for_pickup':
      progressPct = 56;
      morphStage = 'ready_bike';
      stageLabel = 'Bike Ready';
      shortHint = 'Waiting for rider pickup';
      break;
    case 'out_for_delivery': {
      morphStage = 'riding';
      stageLabel = 'On the Way';
      shortHint = 'Rider heading to your block';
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
        shortHint =
          remainingDist <= 60
            ? 'Rider arriving at your door'
            : `Live GPS · ${remainingDist} m away · ~${etaMinutes} min`;
      }
      break;
    }
    case 'delivered':
      progressPct = 100;
      morphStage = 'delivered';
      stageLabel = 'Delivered';
      shortHint = 'Delivered to your doorstep';
      break;
    default:
      return null;
  }

  const checkpoints: ProgressCheckpoint[] = [
    { id: 'confirmed', label: 'Confirmed', pct: 12, reached: progressPct >= 10 },
    { id: 'packing', label: 'Packing', pct: 34, reached: progressPct >= 32 },
    { id: 'ready_bike', label: 'Bike', pct: 56, reached: progressPct >= 54 },
    { id: 'riding', label: 'Riding', pct: 76, reached: morphStage === 'riding' || morphStage === 'delivered' },
    { id: 'delivered', label: 'Delivered', pct: 96, reached: progressPct >= 100 },
  ];

  return {
    progressPct: clamp(progressPct, 0, 100),
    morphStage,
    stageLabel,
    shortHint,
    hasLiveGps,
    distanceMeters,
    etaMinutes,
    checkpoints,
  };
}

