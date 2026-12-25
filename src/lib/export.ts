import type { AppStatePayload, SavedUserProfile } from '../types/schema';

export type ExportFormat = 'full_json' | 'orders_csv' | 'catalog_csv' | 'settlements_csv';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @) while keeping numbers readable
  const needsFormulaGuard =
    str.length > 0 &&
    /^[=+\-@\t\r]/.test(str) &&
    !/^-?\d+(\.\d+)?$/.test(str.trim());
  const safe = needsFormulaGuard ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export function buildFullBackupJson(
  state: AppStatePayload,
  profiles: Record<string, SavedUserProfile> = {}
): string {
  const payload = {
    exported_at: new Date().toISOString(),
    app: 'Kollur Kart',
    summary: {
      shops: state.shops.length,
      products: state.products.length,
      orders: state.orders.length,
      ledger_entries: state.ledger.length,
      riders: state.riders.length,
      staff_accounts: state.staff_allowlist.length,
      milk_subscriptions: (state.milk_subscriptions || []).length,
      coupons: (state.config.coupons || []).length,
      customer_profiles: Object.keys(profiles).length,
    },
    config: state.config,
    shops: state.shops,
    products: state.products,
    orders: state.orders,
    ledger: state.ledger,
    riders: state.riders,
    staff_allowlist: state.staff_allowlist,
    milk_subscriptions: state.milk_subscriptions || [],
    customer_profiles: profiles,
  };
  return JSON.stringify(payload, null, 2);
}

export function buildOrdersBillingCsv(state: AppStatePayload): string {
  const shopNameById = new Map(state.shops.map((s) => [s.id, s.name_i18n.en]));
  const riderNameById = new Map(state.riders.map((r) => [r.id, r.name]));

  const headers = [
    'Order Code',
    'Created At',
    'Status',
    'Shop',
    'Rider',
    'Customer Name',
    'Customer Phone',
    'Complex',
    'Block',
    'Flat / Door',
    'Delivery Slot',
    'Items',
    'Subtotal (INR)',
    'Delivery Fee (INR)',
    'Surge Fee (INR)',
    'Coupon Code',
    'Discount (INR)',
    'Total Payable (INR)',
    'Payment Mode',
    'Handover PIN',
    'Rating Stars',
    'Rating Note',
    'Delivery Instructions',
    'Delivery Note',
  ];

  const rows = state.orders.map((o) => [
    o.order_code,
    o.created_at,
    o.status,
    shopNameById.get(o.shop_id) || o.shop_id,
    o.rider_id ? riderNameById.get(o.rider_id) || o.rider_id : '',
    o.customer_name,
    o.customer_phone,
    `C${o.complex_id}`,
    o.block_tower,
    o.flat_no,
    o.delivery_slot || 'now',
    o.items
      .map((i) => `${i.qty}x ${i.title_snapshot} (₹${i.unit_price_inr}${i.status === 'auto_dropped_oos' ? ' OOS' : ''})`)
      .join(' | '),
    o.subtotal_inr,
    o.delivery_fee_inr,
    o.surge_fee_inr || 0,
    o.coupon_code || '',
    o.discount_inr || 0,
    o.total_inr,
    o.door_pay_mode,
    o.delivery_pin || '',
    o.rating?.stars ?? '',
    o.rating?.note ?? '',
    (o.delivery_instructions || []).join('; '),
    o.delivery_note || '',
  ]);

  return buildCsv(headers, rows);
}

export function buildCatalogCsv(state: AppStatePayload): string {
  const shopById = new Map(state.shops.map((s) => [s.id, s]));

  const headers = [
    'Product ID',
    'Shop',
    'Complex',
    'Shop Status',
    'Category',
    'Product Name',
    'Unit',
    'Selling Price (INR)',
    'MRP (INR)',
    'In Stock',
    'Low Stock',
    'Combo',
    'Milk Subscription Eligible',
    'Monthly Sub Price (INR)',
  ];

  const rows = state.products.map((p) => {
    const shop = shopById.get(p.shop_id);
    return [
      p.id,
      shop?.name_i18n.en || p.shop_id,
      shop ? `C${shop.complex_id}` : '',
      shop ? (shop.is_open ? 'Open' : 'Paused') : '',
      p.category,
      p.name_i18n.en,
      p.unit_label,
      p.price_inr,
      p.mrp_inr,
      p.in_stock ? 'Yes' : 'No',
      p.low_stock ? 'Yes' : 'No',
      p.is_combo ? 'Yes' : 'No',
      p.is_milk ? 'Yes' : 'No',
      p.is_milk ? (p.monthly_sub_price_inr ?? Math.round(p.price_inr * 30)) : '',
    ];
  });

  return buildCsv(headers, rows);
}

export function buildSettlementsCsv(state: AppStatePayload): string {
  const shopNameById = new Map(state.shops.map((s) => [s.id, s.name_i18n.en]));
  const riderNameById = new Map(state.riders.map((r) => [r.id, r.name]));

  const headers = [
    'Ledger ID',
    'Order Code',
    'Created At',
    'Shop',
    'Rider',
    'Cash Collected (INR)',
    'Rider Earning (INR)',
    'Shop Payable (INR)',
    'Settlement Status',
    'Settled At',
  ];

  const rows = state.ledger.map((l) => [
    l.id,
    l.order_code,
    l.created_at,
    shopNameById.get(l.shop_id) || l.shop_id,
    riderNameById.get(l.rider_id) || l.rider_id,
    l.cash_collected_inr,
    l.rider_earning_inr,
    l.shop_payable_inr,
    l.settlement_status,
    l.settled_at || '',
  ]);

  return buildCsv(headers, rows);
}

export function getExportMeta(format: ExportFormat): { filename: string; mime: string } {
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'full_json') {
    return { filename: `kollur-kart-full-backup-${stamp}.json`, mime: 'application/json;charset=utf-8' };
  }
  if (format === 'orders_csv') {
    return { filename: `kollur-kart-billing-orders-${stamp}.csv`, mime: 'text/csv;charset=utf-8' };
  }
  if (format === 'catalog_csv') {
    return { filename: `kollur-kart-shops-items-${stamp}.csv`, mime: 'text/csv;charset=utf-8' };
  }
  return { filename: `kollur-kart-settlements-${stamp}.csv`, mime: 'text/csv;charset=utf-8' };
}

export function generateExportContent(
  format: ExportFormat,
  state: AppStatePayload,
  profiles: Record<string, SavedUserProfile> = {}
): string {
  switch (format) {
    case 'full_json':
      return buildFullBackupJson(state, profiles);
    case 'orders_csv':
      return buildOrdersBillingCsv(state);
    case 'catalog_csv':
      return buildCatalogCsv(state);
    case 'settlements_csv':
      return buildSettlementsCsv(state);
  }
}

export function triggerFileDownload(filename: string, content: string, mime: string): void {
  const isApkWebView =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    (Boolean((window as unknown as { Capacitor?: unknown }).Capacitor) ||
      ['capacitor:', 'file:', 'ionic:'].includes(window.location?.protocol || '') ||
      /;\s*wv\)/i.test(navigator.userAgent || ''));

  try {
    const blob = new Blob([content], { type: mime });
    if (isApkWebView && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const file = typeof File !== 'undefined' ? new File([blob], filename, { type: mime }) : null;
      const navShare = navigator as unknown as {
        canShare?: (data: { files?: File[] }) => boolean;
        share: (data: { title?: string; text?: string; files?: File[] }) => Promise<void>;
      };
      if (file && navShare.canShare?.({ files: [file] })) {
        void navShare.share({ title: filename, files: [file] }).catch(() => {});
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    // Fallback gracefully in restricted WebViews
  }
}
