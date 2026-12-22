import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedState } from '../data/seed.ts';
import {
  buildCatalogCsv,
  buildFullBackupJson,
  buildOrdersBillingCsv,
  buildSettlementsCsv,
  getExportMeta,
} from './export.ts';
import { diffOrderPushAlerts } from './notifications.ts';

test('buildFullBackupJson includes all entities and summary counts', () => {
  const state = createSeedState();
  const raw = buildFullBackupJson(state, {});
  const parsed = JSON.parse(raw);
  assert.equal(parsed.app, 'Kollur Kart');
  assert.equal(parsed.summary.shops, state.shops.length);
  assert.equal(parsed.summary.products, state.products.length);
  assert.ok(Array.isArray(parsed.staff_allowlist));
  assert.ok(parsed.config);
});

test('buildOrdersBillingCsv outputs billing fields and guards formula injection', () => {
  const state = createSeedState();
  state.orders.push({
    id: 'ord-exp-1',
    order_code: 'KK-2001',
    idempotency_key: 'idem-1',
    customer_id: 'c1',
    customer_name: '=SUM(A1:A2)',
    customer_phone: '+919876543210',
    complex_id: 1,
    block_tower: 'Block 1',
    flat_no: 'G01',
    shop_id: state.shops[0].id,
    rider_id: state.riders[0].id,
    status: 'delivered',
    subtotal_inr: 350,
    delivery_fee_inr: 0,
    surcharge_inr: 0,
    surge_fee_inr: 10,
    discount_inr: 20,
    coupon_code: 'WELCOME20',
    total_inr: 340,
    door_pay_mode: 'cash',
    booked_note_inr: 500,
    rider_no_change_qr_requested: false,
    delivery_pin: '4821',
    delivery_slot: 'morning_6_8',
    delivery_instructions: ['Leave at door'],
    delivery_note: 'Near lift',
    rating: { stars: 5, note: 'Great', created_at: '2026-12-22T00:00:00.000Z' },
    accept_deadline_at: '2026-12-22T00:03:00.000Z',
    created_at: '2026-12-22T00:00:00.000Z',
    items: [
      {
        id: 'i1',
        order_id: 'ord-exp-1',
        product_id: state.products[0].id,
        title_snapshot: 'Cow Milk',
        unit_label: '1 L',
        unit_price_inr: 68,
        qty: 2,
        status: 'active',
      },
    ],
    events: [],
  });
  const csv = buildOrdersBillingCsv(state);
  assert.ok(csv.includes('Order Code,Created At,Status'));
  assert.ok(csv.includes("'=SUM(A1:A2)"));
  assert.ok(csv.includes('WELCOME20'));
  assert.ok(csv.includes('4821'));
});

test('buildCatalogCsv and buildSettlementsCsv return valid CSV headers', () => {
  const state = createSeedState();
  assert.ok(buildCatalogCsv(state).includes('Product ID,Shop,Complex'));
  assert.ok(buildSettlementsCsv(state).includes('Ledger ID,Order Code,Created At'));
  assert.ok(getExportMeta('full_json').filename.endsWith('.json'));
  assert.ok(getExportMeta('orders_csv').filename.endsWith('.csv'));
});

test('diffOrderPushAlerts notifies shop, rider, admin, and customer accurately', () => {
  const state = createSeedState();
  const baseOrder = {
    id: 'ord-n1',
    order_code: 'KK-3001',
    idempotency_key: 'idem-n1',
    customer_id: 'c1',
    customer_name: 'Resident',
    customer_phone: '+919876543210',
    complex_id: 1 as const,
    block_tower: 'Block 1',
    flat_no: 'G01',
    shop_id: 'shop-c1-fresh',
    rider_id: 'rider-1',
    status: 'placed' as const,
    subtotal_inr: 100,
    delivery_fee_inr: 30,
    surcharge_inr: 0,
    total_inr: 130,
    door_pay_mode: 'cash' as const,
    booked_note_inr: 200,
    rider_no_change_qr_requested: false,
    delivery_pin: '7744',
    accept_deadline_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    items: [],
    events: [],
  };

  const shopAlerts = diffOrderPushAlerts([], [baseOrder], 'shop', {
    myOrderIds: [],
    shopId: 'shop-c1-fresh',
  });
  assert.equal(shopAlerts.length, 1);
  assert.ok(shopAlerts[0].title.includes('KK-3001'));

  const riderAlerts = diffOrderPushAlerts(
    [baseOrder],
    [{ ...baseOrder, status: 'ready_for_pickup' }],
    'delivery',
    {
      myOrderIds: [],
      riderId: 'rider-1',
    }
  );
  assert.equal(riderAlerts.length, 1);

  const custAlerts = diffOrderPushAlerts(
    [baseOrder],
    [{ ...baseOrder, status: 'out_for_delivery' }],
    'customer',
    { myOrderIds: ['ord-n1'], customerPhone: '+919876543210' }
  );
  assert.equal(custAlerts.length, 1);
  assert.ok(custAlerts[0].body.includes('7744'));

  const adminAlerts = diffOrderPushAlerts([], [baseOrder], 'admin', { myOrderIds: [] });
  assert.equal(adminAlerts.length, 1);
  assert.ok(state.shops.length > 0);
});
