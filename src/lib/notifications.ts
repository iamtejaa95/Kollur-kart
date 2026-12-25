import type { Order, OrderStatus, PortalRole } from '../types/schema';

export interface PushNotice {
  id: string;
  title: string;
  body: string;
  tag: string;
  created_at: string;
}

const PUSH_PREF_KEY = 'kk_push_enabled_v1';
let swRegistration: ServiceWorkerRegistration | null = null;
const shownNoticeIds = new Set<string>();

export function isPushSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function isPushEnabledPref(): boolean {
  try {
    return localStorage.getItem(PUSH_PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setPushEnabledPref(enabled: boolean): void {
  try {
    localStorage.setItem(PUSH_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage error
  }
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') return null;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (swRegistration) return swRegistration;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    swRegistration = reg;
    return reg;
  } catch {
    return null;
  }
}

export async function requestPushPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isPushSupported()) return 'unsupported';
  await registerNotificationServiceWorker();
  try {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setPushEnabledPref(true);
    }
    return perm;
  } catch {
    return Notification.permission;
  }
}

export async function showSystemPushNotification(notice: {
  id?: string;
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  if (!isPushSupported() || !isPushEnabledPref()) return false;
  if (Notification.permission !== 'granted') return false;
  if (notice.id) {
    if (shownNoticeIds.has(notice.id)) return false;
    shownNoticeIds.add(notice.id);
    if (shownNoticeIds.size > 200) {
      const first = shownNoticeIds.values().next().value;
      if (first) shownNoticeIds.delete(first);
    }
  }

  const options: NotificationOptions & { renotify?: boolean } = {
    body: notice.body,
    icon: './pwa-192x192.png',
    badge: './notification-icon.png',
    tag: notice.tag || notice.id || 'kollur-kart-update',
    renotify: true,
  };

  try {
    const reg = swRegistration || (await registerNotificationServiceWorker());
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(notice.title, options);
      return true;
    }
  } catch {
    // Fall back to Window Notification API below
  }

  try {
    new Notification(notice.title, options);
    return true;
  } catch {
    return false;
  }
}

const STATUS_MESSAGES: Record<OrderStatus, string> = {
  placed: 'Order received and waiting for shop acceptance.',
  accepted: 'Your order has been accepted and is being prepared.',
  packing: 'Your order is being packed right now.',
  ready_for_pickup: 'Your order is packed and ready for rider pickup.',
  out_for_delivery: 'Your rider is on the way! Keep your 4-digit PIN ready.',
  delivered: 'Order delivered! Tap to view your saved receipt and rate.',
  auto_rejected: 'The shop did not accept in time. You can reorder from another shop.',
  rejected: 'The shop could not accept this order. You can try another shop.',
  cancelled: 'This order was cancelled.',
};

export function diffOrderPushAlerts(
  prevOrders: Order[],
  nextOrders: Order[],
  role: PortalRole,
  options: {
    myOrderIds: string[];
    customerPhone?: string | null;
    shopId?: string | null;
    riderId?: string | null;
  }
): PushNotice[] {
  const prevById = new Map(prevOrders.map((o) => [o.id, o]));
  const alerts: PushNotice[] = [];

  for (const order of nextOrders) {
    const prev = prevById.get(order.id);
    const isNew = !prev;
    const statusChanged = prev && prev.status !== order.status;

    if (!isNew && !statusChanged) continue;

    if (role === 'shop' && order.shop_id === options.shopId && isNew && order.status === 'placed') {
      alerts.push({
        id: `shop-new-${order.id}`,
        title: `New Order ${order.order_code} · ₹${order.total_inr}`,
        body: `C${order.complex_id} ${order.block_tower} ${order.flat_no} — accept within 3 minutes.`,
        tag: `order-${order.id}`,
        created_at: new Date().toISOString(),
      });
    } else if (
      role === 'delivery' &&
      order.rider_id === options.riderId &&
      ((isNew && order.status === 'ready_for_pickup') ||
        (statusChanged && order.status === 'ready_for_pickup'))
    ) {
      alerts.push({
        id: `rider-ready-${order.id}`,
        title: `Ready for Pickup · ${order.order_code}`,
        body: `Deliver to C${order.complex_id} ${order.block_tower} ${order.flat_no} · Collect ₹${order.total_inr}.`,
        tag: `order-${order.id}`,
        created_at: new Date().toISOString(),
      });
    } else if (role === 'admin' && isNew) {
      alerts.push({
        id: `admin-new-${order.id}`,
        title: `New Order ${order.order_code} (₹${order.total_inr})`,
        body: `Placed at C${order.complex_id} ${order.block_tower} ${order.flat_no}.`,
        tag: `order-${order.id}`,
        created_at: new Date().toISOString(),
      });
    } else if (role === 'customer') {
      const isMine =
        options.myOrderIds.includes(order.id) ||
        Boolean(options.customerPhone && order.customer_phone === options.customerPhone);
      if (isMine && statusChanged) {
        alerts.push({
          id: `cust-${order.id}-${order.status}`,
          title: `Order ${order.order_code}: ${order.status.replace(/_/g, ' ')}`,
          body:
            order.status === 'out_for_delivery' && order.delivery_pin
              ? `Rider is on the way! Handover PIN: ${order.delivery_pin}.`
              : STATUS_MESSAGES[order.status],
          tag: `order-${order.id}`,
          created_at: new Date().toISOString(),
        });
      }
    }
  }

  return alerts;
}
