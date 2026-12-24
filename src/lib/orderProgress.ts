import type { Order, OrderStatus } from '../types/schema';

export const CONFIRMED_ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = [
  'accepted',
  'packing',
  'ready_for_pickup',
  'out_for_delivery',
];

export interface OrderProgressMeta {
  stepIndex: number; // 1..4
  totalSteps: number; // 4
  progressPct: number; // 25 | 50 | 75 | 100
  label: string;
  shortHint: string;
  ctaLabel: string;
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
        ctaLabel: 'Live Map',
      };
    case 'out_for_delivery':
      return {
        stepIndex: 4,
        totalSteps: 4,
        progressPct: 95,
        label: 'Out for Delivery',
        shortHint: 'Rider is on the way',
        ctaLabel: 'Live Map',
      };
    default:
      return null;
  }
}
