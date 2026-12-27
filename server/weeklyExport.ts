import fs from 'node:fs';
import path from 'node:path';
import {
  buildWeeklyExportSnapshot,
  formatIstScheduleLabel,
  getNextMonday3AMIST,
  isSafeWeeklyExportFilename,
  type WeeklyExportSummary,
} from '../src/lib/weeklyExport.ts';
import type { AppStatePayload } from '../src/types/schema.ts';

export interface StoredWeeklyExportMeta {
  filename: string;
  format: 'json' | 'csv';
  size_bytes: number;
  created_at: string;
  summary?: WeeklyExportSummary;
}

const EXPORTS_DIR = path.resolve(process.cwd(), '.kolluru-exports');
const MAX_KEEP_PAIRS = 12;

function ensureExportsDir(): void {
  if (!fs.existsSync(EXPORTS_DIR)) {
    fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  }
}

export function getWeeklyScheduleInfo(now: Date = new Date()): {
  next_run_iso: string;
  next_run_label: string;
  schedule_desc: string;
  webhook_configured: boolean;
  email_configured: boolean;
} {
  const next = getNextMonday3AMIST(now);
  return {
    next_run_iso: next.toISOString(),
    next_run_label: formatIstScheduleLabel(next),
    schedule_desc: 'Every Monday at 03:00 AM IST (quiet off-peak window)',
    webhook_configured: Boolean(process.env.ADMIN_EXPORT_WEBHOOK_URL?.trim()),
    email_configured: Boolean(
      process.env.RESEND_API_KEY?.trim() && process.env.ADMIN_EXPORT_EMAIL?.trim()
    ),
  };
}

export function listStoredWeeklyExports(): StoredWeeklyExportMeta[] {
  ensureExportsDir();
  try {
    const files = fs
      .readdirSync(EXPORTS_DIR)
      .filter((f) => isSafeWeeklyExportFilename(f))
      .sort()
      .reverse();

    return files.map((filename) => {
      const fullPath = path.join(EXPORTS_DIR, filename);
      const stat = fs.statSync(fullPath);
      let summary: WeeklyExportSummary | undefined;
      if (filename.endsWith('.json')) {
        try {
          const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as {
            summary?: WeeklyExportSummary;
          };
          summary = parsed.summary;
        } catch {
          // Ignore malformed archive preview
        }
      }
      return {
        filename,
        format: filename.endsWith('.csv') ? 'csv' : 'json',
        size_bytes: stat.size,
        created_at: stat.mtime.toISOString(),
        summary,
      };
    });
  } catch {
    return [];
  }
}

export function readStoredWeeklyExport(filename: string): { content: string; mime: string } | null {
  if (!isSafeWeeklyExportFilename(filename)) return null;
  ensureExportsDir();
  const resolved = path.resolve(EXPORTS_DIR, filename);
  if (!resolved.startsWith(EXPORTS_DIR + path.sep) || !fs.existsSync(resolved)) {
    return null;
  }
  return {
    content: fs.readFileSync(resolved, 'utf8'),
    mime: filename.endsWith('.csv') ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
  };
}

function pruneOldExports(): void {
  try {
    const bases = Array.from(
      new Set(
        fs
          .readdirSync(EXPORTS_DIR)
          .filter((f) => isSafeWeeklyExportFilename(f))
          .map((f) => f.replace(/\.(json|csv)$/, ''))
      )
    )
      .sort()
      .reverse();

    for (const staleBase of bases.slice(MAX_KEEP_PAIRS)) {
      for (const ext of ['.json', '.csv']) {
        const target = path.join(EXPORTS_DIR, staleBase + ext);
        if (fs.existsSync(target)) fs.unlinkSync(target);
      }
    }
  } catch {
    // Non-fatal cleanup error
  }
}

/**
 * Generates a read-only weekly archive in `.kolluru-exports/` (separate from the live DB)
 * and optionally forwards the summary/files to an admin webhook or email if configured.
 */
export async function runWeeklyAdminExport(
  stateSnapshot: AppStatePayload,
  now: Date = new Date()
): Promise<{
  summary: WeeklyExportSummary;
  json_file: string;
  csv_file: string;
  delivered_webhook: boolean;
  delivered_email: boolean;
}> {
  ensureExportsDir();
  const archive = buildWeeklyExportSnapshot(stateSnapshot, now);
  const jsonFile = `${archive.filename_base}.json`;
  const csvFile = `${archive.filename_base}.csv`;

  fs.writeFileSync(path.join(EXPORTS_DIR, jsonFile), archive.json, 'utf8');
  fs.writeFileSync(path.join(EXPORTS_DIR, csvFile), archive.csv, 'utf8');
  pruneOldExports();

  let deliveredWebhook = false;
  const webhookUrl = process.env.ADMIN_EXPORT_WEBHOOK_URL?.trim();
  if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'kollur_kart_weekly_export',
          summary: archive.summary,
          json_file: jsonFile,
          csv_file: csvFile,
        }),
        signal: AbortSignal.timeout(8000),
      });
      deliveredWebhook = resp.ok;
    } catch {
      deliveredWebhook = false;
    }
  }

  let deliveredEmail = false;
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const adminEmail = process.env.ADMIN_EXPORT_EMAIL?.trim();
  if (resendKey && adminEmail) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL?.trim() || 'reports@kollurkart.in',
          to: [adminEmail],
          subject: `Kollur Kart Weekly Export (${archive.filename_base})`,
          text: [
            `Weekly Summary (quiet 03:00 AM IST job)`,
            `Orders: ${archive.summary.total_orders} (Delivered: ${archive.summary.delivered_orders}, Cancelled: ${archive.summary.cancelled_orders})`,
            `Gross Revenue: ₹${archive.summary.gross_revenue_inr}`,
            `Delivery Fees: ₹${archive.summary.delivery_fees_inr}`,
            `Shop Payouts: ₹${archive.summary.shop_payout_inr}`,
            `Low Stock Items: ${archive.summary.low_stock_products} | Out of Stock: ${archive.summary.out_of_stock_products}`,
          ].join('\n'),
          attachments: [
            {
              filename: csvFile,
              content: Buffer.from(archive.csv, 'utf8').toString('base64'),
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      deliveredEmail = resp.ok;
    } catch {
      deliveredEmail = false;
    }
  }

  return {
    summary: archive.summary,
    json_file: jsonFile,
    csv_file: csvFile,
    delivered_webhook: deliveredWebhook,
    delivered_email: deliveredEmail,
  };
}

/**
 * Schedules a recurring low-impact export strictly at Monday 03:00 AM IST.
 * Uses chained `setTimeout` capped at 24h intervals to stay immune to 32-bit timer overflow.
 */
export function startWeeklyMonday3AMScheduler(
  getStateSnapshot: () => AppStatePayload,
  onLog?: (event: string, data: Record<string, unknown>) => void
): () => void {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const MAX_CHUNK_MS = 24 * 60 * 60 * 1000;

  const scheduleNext = () => {
    if (!active) return;
    const nextRun = getNextMonday3AMIST(new Date());
    const remaining = Math.max(1000, nextRun.getTime() - Date.now());
    const delay = Math.min(remaining, MAX_CHUNK_MS);

    timer = setTimeout(async () => {
      if (!active) return;
      if (remaining <= MAX_CHUNK_MS) {
        try {
          const result = await runWeeklyAdminExport(getStateSnapshot(), new Date());
          onLog?.('weekly_export_completed', {
            json_file: result.json_file,
            csv_file: result.csv_file,
            orders: result.summary.total_orders,
            delivered_webhook: result.delivered_webhook,
            delivered_email: result.delivered_email,
          });
        } catch (err) {
          onLog?.('weekly_export_failed', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      scheduleNext();
    }, delay);

    if (typeof timer.unref === 'function') timer.unref();
  };

  scheduleNext();
  onLog?.('weekly_export_scheduled', {
    next_run_iso: getNextMonday3AMIST(new Date()).toISOString(),
  });

  return () => {
    active = false;
    if (timer) clearTimeout(timer);
  };
}
