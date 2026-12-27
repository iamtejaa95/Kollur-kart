import type { AppStatePayload, HomeOfferProductLink } from '../types/schema';

export interface WeeklyExportSummary {
  week_ending_iso: string;
  generated_at: string;
  period_start_iso: string;
  total_orders: number;
  delivered_orders: number;
  cancelled_orders: number;
  active_orders: number;
  gross_revenue_inr: number;
  delivery_fees_inr: number;
  shop_payout_inr: number;
  total_shops: number;
  total_products: number;
  low_stock_products: number;
  out_of_stock_products: number;
}

export interface WeeklyExportArchive {
  filename_base: string;
  summary: WeeklyExportSummary;
  csv: string;
  json: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Computes the next Monday at 03:00 AM IST (UTC+05:30 -> Sunday 21:30 UTC),
 * returning a UTC Date strictly after `fromDate`.
 */
export function getNextMonday3AMIST(fromDate: Date = new Date()): Date {
  const istNowMs = fromDate.getTime() + IST_OFFSET_MS;
  const istNow = new Date(istNowMs);

  const dayOfWeek = istNow.getUTCDay(); // 0=Sun, 1=Mon ... 6=Sat
  const daysUntilMonday = (8 - dayOfWeek) % 7;

  const targetIst = new Date(
    Date.UTC(
      istNow.getUTCFullYear(),
      istNow.getUTCMonth(),
      istNow.getUTCDate() + daysUntilMonday,
      3,
      0,
      0,
      0
    )
  );

  // If today is Monday at or past 03:00 IST, jump to next Monday 03:00 IST
  if (targetIst.getTime() <= istNowMs) {
    targetIst.setUTCDate(targetIst.getUTCDate() + 7);
  }

  return new Date(targetIst.getTime() - IST_OFFSET_MS);
}

/**
 * Formats a Date into a readable IST schedule label, e.g. "Mon, 29 Dec · 03:00 AM IST".
 */
export function formatIstScheduleLabel(date: Date): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `${formatted} IST`;
  } catch {
    return `${date.toISOString()} (IST 03:00 AM)`;
  }
}

/**
 * Validates that an archive download filename is strictly safe (no path traversal).
 */
export function isSafeWeeklyExportFilename(filename: string): boolean {
  return /^kollur-weekly-\d{4}-\d{2}-\d{2}\.(json|csv)$/.test(filename);
}

/**
 * Builds a compact read-only weekly snapshot (past 7 days) safe to run at 03:00 AM IST
 * without locking or modifying live customer tables.
 */
export function buildWeeklyExportSnapshot(
  state: AppStatePayload,
  now: Date = new Date()
): WeeklyExportArchive {
  const periodStartMs = now.getTime() - WEEK_MS;
  const istDate = new Date(now.getTime() + IST_OFFSET_MS);
  const yyyy = istDate.getUTCFullYear();
  const mm = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(istDate.getUTCDate()).padStart(2, '0');
  const filenameBase = `kollur-weekly-${yyyy}-${mm}-${dd}`;

  const weekOrders = (state.orders || []).filter((o) => {
    const createdMs = Date.parse(o.created_at || '');
    return Number.isFinite(createdMs) ? createdMs >= periodStartMs : false;
  });

  let deliveredOrders = 0;
  let cancelledOrders = 0;
  let activeOrders = 0;
  let grossRevenue = 0;
  let deliveryFees = 0;
  let shopPayout = 0;

  for (const order of weekOrders) {
    if (order.status === 'delivered') {
      deliveredOrders += 1;
      grossRevenue += Number(order.total_inr) || 0;
      deliveryFees += Number(order.delivery_fee_inr) || 0;
      shopPayout += Number(order.subtotal_inr) || 0;
    } else if (order.status === 'cancelled') {
      cancelledOrders += 1;
    } else {
      activeOrders += 1;
    }
  }

  let lowStockProducts = 0;
  let outOfStockProducts = 0;
  for (const prod of state.products || []) {
    if (!prod.in_stock) outOfStockProducts += 1;
    else if (prod.low_stock || (typeof prod.stock_qty === 'number' && prod.stock_qty <= 5)) {
      lowStockProducts += 1;
    }
  }

  const summary: WeeklyExportSummary = {
    week_ending_iso: now.toISOString(),
    generated_at: now.toISOString(),
    period_start_iso: new Date(periodStartMs).toISOString(),
    total_orders: weekOrders.length,
    delivered_orders: deliveredOrders,
    cancelled_orders: cancelledOrders,
    active_orders: activeOrders,
    gross_revenue_inr: Math.round(grossRevenue),
    delivery_fees_inr: Math.round(deliveryFees),
    shop_payout_inr: Math.round(shopPayout),
    total_shops: (state.shops || []).length,
    total_products: (state.products || []).length,
    low_stock_products: lowStockProducts,
    out_of_stock_products: outOfStockProducts,
  };

  const headers = [
    'Order ID',
    'Created At',
    'Status',
    'Complex',
    'Block',
    'Flat',
    'Payment Mode',
    'Subtotal INR',
    'Delivery Fee INR',
    'Total INR',
  ];
  const rows = weekOrders.map((o) =>
    [
      csvCell(o.id),
      csvCell(o.created_at),
      csvCell(o.status),
      csvCell(o.complex_id),
      csvCell(o.block_tower),
      csvCell(o.flat_no),
      csvCell(o.door_pay_mode),
      csvCell(o.subtotal_inr),
      csvCell(o.delivery_fee_inr),
      csvCell(o.total_inr),
    ].join(',')
  );

  const csv = [headers.map(csvCell).join(','), ...rows].join('\n');
  const json = JSON.stringify(
    {
      summary,
      orders: weekOrders.map((o) => ({
        id: o.id,
        created_at: o.created_at,
        status: o.status,
        complex_id: o.complex_id,
        block_tower: o.block_tower,
        flat_no: o.flat_no,
        door_pay_mode: o.door_pay_mode,
        subtotal_inr: o.subtotal_inr,
        delivery_fee_inr: o.delivery_fee_inr,
        total_inr: o.total_inr,
      })),
    },
    null,
    2
  );

  return {
    filename_base: filenameBase,
    summary,
    csv,
    json,
  };
}

/**
 * Resolves clickable invisible poster hotspots (zero visible buttons on poster image).
 * - 1 linked product -> whole image opens that product.
 * - 2-3 linked products -> left/right side assignment splits the poster smoothly into equal tap bands.
 */
export function buildClickablePosterZones(
  links: HomeOfferProductLink[] | undefined
): { product_id: string; side: 'left' | 'right'; widthPercent: number }[] {
  const safe = (links || []).filter((l) => l && l.product_id).slice(0, 3);
  if (safe.length === 0) return [];
  if (safe.length === 1) {
    return [{ product_id: safe[0].product_id, side: safe[0].side, widthPercent: 100 }];
  }
  const ordered = [
    ...safe.filter((l) => l.side === 'left'),
    ...safe.filter((l) => l.side === 'right'),
  ];
  const widthPercent = 100 / ordered.length;
  return ordered.map((l) => ({
    product_id: l.product_id,
    side: l.side,
    widthPercent,
  }));
}

export function isHeroProductLink(productId?: string): boolean {
  return Boolean(productId && productId.trim().length > 0);
}
