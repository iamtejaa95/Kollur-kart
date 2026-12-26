import type { ComplexId, Order, OrderStatus } from '../types/schema';

const ACTIVE_TRIP_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'placed',
  'accepted',
  'packing',
  'ready_for_pickup',
  'out_for_delivery',
]);

const PRE_PICKUP_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'placed',
  'accepted',
  'packing',
  'ready_for_pickup',
]);

function normalizePhoneKey(phone: string | undefined | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

/** Deterministic 3-digit pickup number (100–999) shared identically across portals. */
function hashToThreeDigitCode(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = 100 + ((hash >>> 0) % 900);
  return String(num);
}

/**
 * Computes a shared 3-digit pickup number for orders belonging to the same
 * customer within the same complex when ordered across 2 or more distinct shops.
 *
 * The code is returned ONLY for pre-pickup orders (`placed`, `accepted`,
 * `packing`, `ready_for_pickup`) and automatically disappears once the rider
 * marks an order `out_for_delivery` or once it finishes/cancels.
 */
export function computeMultiShopBatchCodes(
  orders: readonly Pick<Order, 'id' | 'customer_phone' | 'complex_id' | 'shop_id' | 'status' | 'created_at'>[]
): Map<string, string> {
  const result = new Map<string, string>();
  const groups = new Map<
    string,
    Pick<Order, 'id' | 'customer_phone' | 'complex_id' | 'shop_id' | 'status' | 'created_at'>[]
  >();

  for (const order of orders) {
    if (!ACTIVE_TRIP_STATUSES.has(order.status)) continue;
    const phoneKey = normalizePhoneKey(order.customer_phone);
    if (!phoneKey) continue;
    const complexId: ComplexId = order.complex_id;
    const groupKey = `${phoneKey}|${complexId}`;
    const list = groups.get(groupKey);
    if (list) {
      list.push(order);
    } else {
      groups.set(groupKey, [order]);
    }
  }

  for (const [groupKey, groupOrders] of groups.entries()) {
    const distinctShops = new Set(groupOrders.map((o) => o.shop_id));
    if (distinctShops.size < 2) continue;

    // Anchor seed on the earliest active order ID in the group so the shared
    // 3-digit number remains stable while each shop packs and hands over.
    const sorted = [...groupOrders].sort((a, b) => {
      const timeCmp = (a.created_at || '').localeCompare(b.created_at || '');
      return timeCmp !== 0 ? timeCmp : a.id.localeCompare(b.id);
    });
    const code = hashToThreeDigitCode(`${groupKey}|${sorted[0].id}`);

    for (const order of groupOrders) {
      if (PRE_PICKUP_STATUSES.has(order.status)) {
        result.set(order.id, code);
      }
    }
  }

  return result;
}
