import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClickablePosterZones,
  buildWeeklyExportSnapshot,
  getNextMonday3AMIST,
  isSafeWeeklyExportFilename,
} from './weeklyExport';
import { createSeedState } from '../data/seed';

test('getNextMonday3AMIST schedules next Monday 03:00 AM IST (Sunday 21:30 UTC)', () => {
  // Sunday 2026-12-27 09:00 UTC (14:30 IST) -> next Monday 2026-12-28 03:00 IST = 2026-12-27T21:30:00.000Z
  const sun = new Date('2026-12-27T09:00:00.000Z');
  assert.equal(getNextMonday3AMIST(sun).toISOString(), '2026-12-27T21:30:00.000Z');

  // Monday 2026-12-28 04:00 IST (2026-12-27T22:30:00.000Z) -> rolls to next Monday 2027-01-04 03:00 IST = 2027-01-03T21:30:00.000Z
  const monPast = new Date('2026-12-27T22:30:00.000Z');
  assert.equal(getNextMonday3AMIST(monPast).toISOString(), '2027-01-03T21:30:00.000Z');

  // Wednesday 2026-12-30 12:00 UTC -> next Monday 2027-01-04 03:00 IST = 2027-01-03T21:30:00.000Z
  const wed = new Date('2026-12-30T12:00:00.000Z');
  assert.equal(getNextMonday3AMIST(wed).toISOString(), '2027-01-03T21:30:00.000Z');
});

test('isSafeWeeklyExportFilename blocks path traversal and allows valid archive names', () => {
  assert.equal(isSafeWeeklyExportFilename('kollur-weekly-2026-12-28.json'), true);
  assert.equal(isSafeWeeklyExportFilename('kollur-weekly-2026-12-28.csv'), true);
  assert.equal(isSafeWeeklyExportFilename('../secret.json'), false);
  assert.equal(isSafeWeeklyExportFilename('kollur-weekly-2026-12-28.exe'), false);
  assert.equal(isSafeWeeklyExportFilename('kollur-weekly-2026-12-28.json/../../x'), false);
});

test('buildWeeklyExportSnapshot summarizes past 7 days accurately and prevents CSV formula injection', () => {
  const seed = createSeedState();
  const now = new Date('2026-12-28T03:00:00.000Z');
  const recentOrder = {
    ...seed.orders[0],
    id: '=cmd|bad',
    created_at: '2026-12-27T10:00:00.000Z',
    status: 'delivered' as const,
    subtotal_inr: 200,
    delivery_fee_inr: 20,
    total_inr: 220,
  };
  const oldOrder = {
    ...seed.orders[0],
    id: 'old-order-1',
    created_at: '2026-12-01T10:00:00.000Z',
    status: 'delivered' as const,
    subtotal_inr: 999,
    delivery_fee_inr: 0,
    total_inr: 999,
  };
  const archive = buildWeeklyExportSnapshot(
    { ...seed, orders: [recentOrder, oldOrder] },
    now
  );

  assert.equal(archive.summary.total_orders, 1);
  assert.equal(archive.summary.delivered_orders, 1);
  assert.equal(archive.summary.gross_revenue_inr, 220);
  assert.ok(archive.csv.includes('"\'=cmd|bad"'));
  assert.ok(archive.filename_base.startsWith('kollur-weekly-2026-12-'));
});

test('buildClickablePosterZones spans full image for 1 product and left-to-right bands for 2-3 products', () => {
  assert.deepEqual(buildClickablePosterZones([]), []);
  const one = buildClickablePosterZones([{ product_id: 'p1', side: 'left' }]);
  assert.equal(one.length, 1);
  assert.equal(one[0].widthPercent, 100);

  const three = buildClickablePosterZones([
    { product_id: 'p-right-1', side: 'right' },
    { product_id: 'p-left-1', side: 'left' },
    { product_id: 'p-right-2', side: 'right' },
  ]);
  assert.equal(three.length, 3);
  assert.equal(three[0].product_id, 'p-left-1');
  assert.equal(Math.round(three[0].widthPercent), 33);
});
