import type { AppStatePayload } from '../types/schema';

export type SummaryPeriod = 'week' | 'all';

export type CellValue = string | number;

export interface WeeklySummaryMetrics {
  totalOrders: number;
  deliveredOrders: number;
  activeOrders: number;
  cancelledOrders: number;
  grossRevenueInr: number;
  deliveryFeesInr: number;
  discountsInr: number;
  estimatedCommissionInr: number;
  upiPaidOrders: number;
  upiPaidInr: number;
  codOrders: number;
  codInr: number;
  cashSettledInr: number;
  cashPendingInr: number;
  activeMilkPlans: number;
  milkUpfrontInr: number;
}

export interface SummarySheetTab {
  title: string;
  headers: string[];
  rows: CellValue[][];
}

export interface WeeklySummaryReport {
  period: SummaryPeriod;
  periodLabel: string;
  fileTitle: string;
  generatedAtIso: string;
  metrics: WeeklySummaryMetrics;
  tabs: SummarySheetTab[];
}

export interface DriveSummaryFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export class WorkspaceAuthError extends Error {
  constructor(message = 'Your Google connection expired. Please reconnect with Google.') {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

export const DRIVE_FOLDER_NAME = 'Kollur Kart Weekly Summaries';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function formatDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function safeTimestampMs(iso?: string): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Pure report builder computing complete weekly (or all-time) business summaries
 * across orders, shops, riders, top products, and active milk plans.
 */
export function buildWeeklySummaryReport(
  state: AppStatePayload,
  period: SummaryPeriod = 'week',
  nowMs: number = Date.now()
): WeeklySummaryReport {
  const cutoffMs = period === 'week' ? nowMs - WEEK_MS : -Infinity;
  const endDate = new Date(nowMs);
  const startDate = new Date(nowMs - WEEK_MS);
  const periodLabel =
    period === 'week'
      ? `${formatDateYmd(startDate)} to ${formatDateYmd(endDate)}`
      : `All records through ${formatDateYmd(endDate)}`;

  const fileTitle =
    period === 'week'
      ? `Kollur Kart Weekly Summary (${formatDateYmd(startDate)} to ${formatDateYmd(endDate)})`
      : `Kollur Kart Complete Summary (${formatDateYmd(endDate)})`;

  const ordersInPeriod = state.orders.filter((order) => {
    if (period === 'all') return true;
    const ms = safeTimestampMs(order.created_at);
    return ms === null || ms >= cutoffMs;
  });

  const ledgerInPeriod = state.ledger.filter((entry) => {
    if (period === 'all') return true;
    const ms = safeTimestampMs(entry.created_at);
    return ms === null || ms >= cutoffMs;
  });

  const milkPlans = state.milk_subscriptions || [];
  const shopMap = new Map(state.shops.map((s) => [s.id, s]));
  const riderMap = new Map(state.riders.map((r) => [r.id, r]));

  const commissionEnabled = Boolean(state.config.post_trial_commission_enabled);
  const defaultCommPct = Number(state.config.default_commission_pct || 0);

  const metrics: WeeklySummaryMetrics = {
    totalOrders: ordersInPeriod.length,
    deliveredOrders: 0,
    activeOrders: 0,
    cancelledOrders: 0,
    grossRevenueInr: 0,
    deliveryFeesInr: 0,
    discountsInr: 0,
    estimatedCommissionInr: 0,
    upiPaidOrders: 0,
    upiPaidInr: 0,
    codOrders: 0,
    codInr: 0,
    cashSettledInr: 0,
    cashPendingInr: 0,
    activeMilkPlans: milkPlans.filter((m) => m.status === 'active').length,
    milkUpfrontInr: milkPlans.reduce((sum, m) => sum + Number(m.upfront_amount_inr || 0), 0),
  };

  interface ShopAgg {
    orders: number;
    delivered: number;
    cancelled: number;
    gross: number;
    commission: number;
    ratingSum: number;
    ratingCount: number;
  }
  const shopAggs = new Map<string, ShopAgg>();
  for (const s of state.shops) {
    shopAggs.set(s.id, {
      orders: 0,
      delivered: 0,
      cancelled: 0,
      gross: 0,
      commission: 0,
      ratingSum: 0,
      ratingCount: 0,
    });
  }

  interface ProductAgg {
    title: string;
    shopName: string;
    qty: number;
    revenue: number;
  }
  const productAggs = new Map<string, ProductAgg>();

  const orderRows: CellValue[][] = [];

  for (const order of ordersInPeriod) {
    const shop = shopMap.get(order.shop_id);
    const shopName = shop?.name_i18n?.en || order.shop_id;
    const isCancelled = ['cancelled', 'rejected', 'auto_rejected'].includes(order.status);
    const isDelivered = order.status === 'delivered';
    const isActive = !isCancelled && !isDelivered;

    if (isDelivered) metrics.deliveredOrders += 1;
    else if (isCancelled) metrics.cancelledOrders += 1;
    else if (isActive) metrics.activeOrders += 1;

    const total = Number(order.total_inr || 0);
    const deliveryFee = Number(order.delivery_fee_inr || 0);
    const discount = Number(order.discount_inr || 0);
    const subtotal = Number(order.subtotal_inr || 0);
    const commPct = commissionEnabled ? Number(shop?.commission_pct ?? defaultCommPct) : 0;
    const orderCommission = isCancelled ? 0 : Math.round((subtotal * commPct) / 100);

    const agg = shopAggs.get(order.shop_id) || {
      orders: 0,
      delivered: 0,
      cancelled: 0,
      gross: 0,
      commission: 0,
      ratingSum: 0,
      ratingCount: 0,
    };
    agg.orders += 1;
    if (isDelivered) agg.delivered += 1;
    if (isCancelled) agg.cancelled += 1;
    if (order.rating?.stars) {
      agg.ratingSum += Number(order.rating.stars);
      agg.ratingCount += 1;
    }

    if (!isCancelled) {
      metrics.grossRevenueInr += total;
      metrics.deliveryFeesInr += deliveryFee;
      metrics.discountsInr += discount;
      metrics.estimatedCommissionInr += orderCommission;
      agg.gross += total;
      agg.commission += orderCommission;

      if (order.door_pay_mode === 'upi' || order.door_pay_mode === 'rider_qr') {
        if (order.payment_status === 'paid') {
          metrics.upiPaidOrders += 1;
          metrics.upiPaidInr += total;
        }
      } else {
        metrics.codOrders += 1;
        metrics.codInr += total;
      }

      for (const item of order.items) {
        if (item.status === 'auto_dropped_oos') continue;
        const key = `${order.shop_id}:${item.product_id || item.title_snapshot}`;
        const existing = productAggs.get(key) || {
          title: item.title_snapshot,
          shopName,
          qty: 0,
          revenue: 0,
        };
        existing.qty += Number(item.qty || 0);
        existing.revenue += Number(item.qty || 0) * Number(item.unit_price_inr || 0);
        productAggs.set(key, existing);
      }
    }

    shopAggs.set(order.shop_id, agg);

    orderRows.push([
      order.created_at ? order.created_at.slice(0, 16).replace('T', ' ') : '',
      order.order_code,
      shopName,
      order.customer_name || 'Resident',
      `C${order.complex_id} · ${order.block_tower} · ${order.flat_no}`,
      order.status,
      order.door_pay_mode,
      order.payment_status || 'pending',
      subtotal,
      deliveryFee,
      discount,
      total,
      order.rating?.stars ?? '',
    ]);
  }

  interface RiderAgg {
    deliveries: number;
    cashCollected: number;
    earnings: number;
    settled: number;
    pending: number;
  }
  const riderAggs = new Map<string, RiderAgg>();
  for (const r of state.riders) {
    riderAggs.set(r.id, {
      deliveries: 0,
      cashCollected: 0,
      earnings: 0,
      settled: 0,
      pending: 0,
    });
  }

  for (const entry of ledgerInPeriod) {
    const cash = Number(entry.cash_collected_inr || 0);
    if (entry.settlement_status === 'confirmed') metrics.cashSettledInr += cash;
    else metrics.cashPendingInr += cash;

    const rAgg = riderAggs.get(entry.rider_id) || {
      deliveries: 0,
      cashCollected: 0,
      earnings: 0,
      settled: 0,
      pending: 0,
    };
    rAgg.deliveries += 1;
    rAgg.cashCollected += cash;
    rAgg.earnings += Number(entry.rider_earning_inr || 0);
    if (entry.settlement_status === 'confirmed') rAgg.settled += cash;
    else rAgg.pending += cash;
    riderAggs.set(entry.rider_id, rAgg);
  }

  const overviewRows: CellValue[][] = [
    ['Report Period', periodLabel, ''],
    ['Generated At (UTC)', new Date(nowMs).toISOString().slice(0, 19).replace('T', ' '), ''],
    ['Total Orders', metrics.totalOrders, ''],
    ['Delivered Orders', metrics.deliveredOrders, ''],
    ['Active Orders', metrics.activeOrders, ''],
    ['Cancelled / Rejected Orders', metrics.cancelledOrders, ''],
    ['Gross Revenue (INR)', metrics.grossRevenueInr, 'Excludes cancelled/rejected'],
    ['Delivery Fees (INR)', metrics.deliveryFeesInr, ''],
    ['Discounts Applied (INR)', metrics.discountsInr, ''],
    [
      'Estimated Commission (INR)',
      metrics.estimatedCommissionInr,
      commissionEnabled ? 'Active commission rate' : 'Free trial (0%)',
    ],
    ['UPI Paid Orders', metrics.upiPaidOrders, `INR ${metrics.upiPaidInr}`],
    ['COD Orders', metrics.codOrders, `INR ${metrics.codInr}`],
    ['Cash Settled (INR)', metrics.cashSettledInr, ''],
    ['Cash Pending Settlement (INR)', metrics.cashPendingInr, ''],
    ['Active Milk Plans', metrics.activeMilkPlans, `Upfront INR ${metrics.milkUpfrontInr}`],
    ['Total Registered Shops', state.shops.length, ''],
    ['Total Catalog Items', state.products.length, ''],
    ['Active Riders', state.riders.filter((r) => r.is_active).length, ''],
  ];

  const shopRows: CellValue[][] = state.shops.map((shop) => {
    const agg = shopAggs.get(shop.id) || {
      orders: 0,
      delivered: 0,
      cancelled: 0,
      gross: 0,
      commission: 0,
      ratingSum: 0,
      ratingCount: 0,
    };
    const avgRating =
      agg.ratingCount > 0 ? Number((agg.ratingSum / agg.ratingCount).toFixed(2)) : '';
    return [
      shop.name_i18n?.en || shop.id,
      `Complex ${shop.complex_id}`,
      shop.is_open ? 'Open' : 'Paused',
      agg.orders,
      agg.delivered,
      agg.cancelled,
      agg.gross,
      agg.commission,
      Math.max(0, agg.gross - agg.commission),
      shop.sla_miss_count || 0,
      avgRating,
    ];
  });

  const riderRows: CellValue[][] = state.riders.map((rider) => {
    const rAgg = riderAggs.get(rider.id) || {
      deliveries: 0,
      cashCollected: 0,
      earnings: 0,
      settled: 0,
      pending: 0,
    };
    return [
      rider.name,
      rider.assigned_complex_ids.map((id) => `C${id}`).join(', '),
      rider.is_active ? 'Active' : 'Paused',
      rAgg.deliveries,
      rAgg.cashCollected,
      rAgg.earnings,
      rAgg.settled,
      rAgg.pending,
      rider.cash_limit_inr,
    ];
  });

  const topProductRows: CellValue[][] = Array.from(productAggs.values())
    .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty)
    .slice(0, 100)
    .map((p) => [p.title, p.shopName, p.qty, p.revenue]);

  const milkRows: CellValue[][] = milkPlans.map((m) => [
    m.id,
    m.customer_name,
    m.product_title,
    m.qty,
    m.slot,
    m.status,
    m.months ?? 1,
    m.monthly_price_inr ?? 0,
    m.upfront_amount_inr ?? 0,
    m.payment_status ?? 'advance_pending',
    `C${m.complex_id} · ${m.block_tower} · ${m.flat_no}`,
  ]);

  return {
    period,
    periodLabel,
    fileTitle,
    generatedAtIso: new Date(nowMs).toISOString(),
    metrics,
    tabs: [
      {
        title: 'Weekly Overview',
        headers: ['Metric', 'Value', 'Notes'],
        rows: overviewRows,
      },
      {
        title: 'Shop Summary',
        headers: [
          'Shop',
          'Complex',
          'Status',
          'Orders',
          'Delivered',
          'Cancelled',
          'Gross (INR)',
          'Commission (INR)',
          'Net Payable (INR)',
          'SLA Misses',
          'Avg Rating',
        ],
        rows: shopRows,
      },
      {
        title: 'Rider Ledger',
        headers: [
          'Rider',
          'Complexes',
          'Status',
          'Ledger Entries',
          'Cash Collected (INR)',
          'Earnings (INR)',
          'Settled (INR)',
          'Pending (INR)',
          'Cash Limit (INR)',
        ],
        rows: riderRows,
      },
      {
        title: 'Top Products',
        headers: ['Product', 'Shop', 'Qty Sold', 'Revenue (INR)'],
        rows: topProductRows.length > 0 ? topProductRows : [['No sales recorded in period', '', 0, 0]],
      },
      {
        title: 'Orders Log',
        headers: [
          'Created At',
          'Order Code',
          'Shop',
          'Customer',
          'Address',
          'Status',
          'Pay Mode',
          'Payment Status',
          'Subtotal (INR)',
          'Delivery (INR)',
          'Discount (INR)',
          'Total (INR)',
          'Rating',
        ],
        rows: orderRows.length > 0 ? orderRows : [['No orders in period', '', '', '', '', '', '', '', 0, 0, 0, 0, '']],
      },
      {
        title: 'Milk Plans',
        headers: [
          'Plan ID',
          'Customer',
          'Product',
          'Qty',
          'Slot',
          'Status',
          'Months',
          'Monthly (INR)',
          'Upfront (INR)',
          'Payment Status',
          'Address',
        ],
        rows: milkRows.length > 0 ? milkRows : [['No milk subscriptions yet', '', '', 0, '', '', 0, 0, 0, '', '']],
      },
    ],
  };
}

async function googleFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }
  if (!res.ok) {
    let errText = `Google API error (${res.status})`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) errText = json.error.message;
    } catch {
      // Ignore parse error
    }
    throw new Error(errText);
  }
  return res;
}

export async function findOrCreateSummaryFolder(token: string): Promise<{
  id: string;
  webViewLink: string;
}> {
  const q = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=5`,
    token
  );
  const searchJson = (await searchRes.json()) as {
    files?: { id: string; webViewLink?: string }[];
  };
  if (searchJson.files && searchJson.files.length > 0) {
    const folder = searchJson.files[0];
    return {
      id: folder.id,
      webViewLink: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`,
    };
  }

  const createRes = await googleFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  const created = (await createRes.json()) as { id: string; webViewLink?: string };
  return {
    id: created.id,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

export async function listDriveSummaryFiles(token: string): Promise<DriveSummaryFile[]> {
  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.spreadsheet' and name contains 'Kollur Kart' and trashed=false`
  );
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=8&fields=files(id,name,mimeType,modifiedTime,webViewLink)`,
    token
  );
  const json = (await res.json()) as { files?: DriveSummaryFile[] };
  return json.files || [];
}

/**
 * Creates a formatted weekly Google Sheet inside the app's Google Drive folder
 * (or cleanly updates an existing spreadsheet created for the same week).
 */
export async function syncWeeklySummaryToWorkspace(
  token: string,
  report: WeeklySummaryReport,
  existingSpreadsheetId?: string
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  folderId: string;
  folderUrl: string;
  action: 'created' | 'updated';
}> {
  const folder = await findOrCreateSummaryFolder(token);
  let spreadsheetId = existingSpreadsheetId;
  let spreadsheetUrl = '';
  let action: 'created' | 'updated' = 'created';
  let sheetIds = new Map<string, number>();

  if (spreadsheetId) {
    // Inspect existing spreadsheet metadata instead of assuming tab names
    const metaRes = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,sheets.properties`,
      token
    );
    const meta = (await metaRes.json()) as {
      spreadsheetId: string;
      spreadsheetUrl: string;
      sheets?: { properties: { sheetId: number; title: string } }[];
    };
    spreadsheetUrl = meta.spreadsheetUrl;
    const existingTabs = new Map<string, number>();
    for (const s of meta.sheets || []) {
      existingTabs.set(s.properties.title, s.properties.sheetId);
    }

    const addTabRequests = report.tabs
      .filter((t) => !existingTabs.has(t.title))
      .map((t) => ({ addSheet: { properties: { title: t.title } } }));

    if (addTabRequests.length > 0) {
      const addRes = await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        token,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: addTabRequests }),
        }
      );
      const addJson = (await addRes.json()) as {
        replies?: { addSheet?: { properties: { sheetId: number; title: string } } }[];
      };
      for (const reply of addJson.replies || []) {
        const props = reply.addSheet?.properties;
        if (props) existingTabs.set(props.title, props.sheetId);
      }
    }

    sheetIds = existingTabs;
    action = 'updated';
  } else {
    const createRes = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        properties: { title: report.fileTitle },
        sheets: report.tabs.map((t, idx) => ({
          properties: {
            title: t.title,
            index: idx,
            gridProperties: { frozenRowCount: 1 },
          },
        })),
      }),
    });
    const created = (await createRes.json()) as {
      spreadsheetId: string;
      spreadsheetUrl: string;
      sheets?: { properties: { sheetId: number; title: string } }[];
    };
    spreadsheetId = created.spreadsheetId;
    spreadsheetUrl = created.spreadsheetUrl;
    for (const s of created.sheets || []) {
      sheetIds.set(s.properties.title, s.properties.sheetId);
    }

    // Move spreadsheet neatly into "Kollur Kart Weekly Summaries" Drive folder
    const parentsRes = await googleFetch(
      `https://www.googleapis.com/drive/v3/files/${spreadsheetId}?fields=parents`,
      token
    );
    const parentsJson = (await parentsRes.json()) as { parents?: string[] };
    const removeParents = (parentsJson.parents || []).join(',');
    const moveUrl = `https://www.googleapis.com/drive/v3/files/${spreadsheetId}?addParents=${encodeURIComponent(
      folder.id
    )}${removeParents ? `&removeParents=${encodeURIComponent(removeParents)}` : ''}&fields=id`;
    await googleFetch(moveUrl, token, { method: 'PATCH' });
  }

  // Clear existing data in managed tabs before writing fresh summary rows
  const clearRanges = report.tabs.map((t) => `'${t.title.replace(/'/g, "''")}'!A1:Z500`);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ranges: clearRanges }),
    }
  );

  // Batch write values cleanly to all tabs
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: report.tabs.map((t) => ({
          range: `'${t.title.replace(/'/g, "''")}'!A1`,
          values: [t.headers, ...t.rows],
        })),
      }),
    }
  );

  // Style header rows to match Kollur Kart espresso (#4E311F) + ivory cream (#FCF9F2)
  const formatRequests: unknown[] = [];
  for (const t of report.tabs) {
    const sid = sheetIds.get(t.title);
    if (sid === undefined) continue;
    formatRequests.push({
      repeatCell: {
        range: {
          sheetId: sid,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: t.headers.length,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.306, green: 0.192, blue: 0.122 },
            textFormat: {
              foregroundColor: { red: 0.988, green: 0.976, blue: 0.949 },
              bold: true,
              fontSize: 10,
            },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    });
    formatRequests.push({
      updateSheetProperties: {
        properties: {
          sheetId: sid,
          gridProperties: { frozenRowCount: 1 },
        },
        fields: 'gridProperties.frozenRowCount',
      },
    });
    formatRequests.push({
      autoResizeDimensions: {
        dimensions: {
          sheetId: sid,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: t.headers.length,
        },
      },
    });
  }

  if (formatRequests.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: formatRequests }),
      }
    );
  }

  return {
    spreadsheetId,
    spreadsheetUrl,
    folderId: folder.id,
    folderUrl: folder.webViewLink,
    action,
  };
}
