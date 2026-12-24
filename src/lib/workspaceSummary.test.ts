import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklySummaryReport } from './workspaceSummary';
import type { AppStatePayload } from '../types/schema';

function createFixtureState(nowMs: number): AppStatePayload {
  const twoDaysAgo = new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString();
  const tenDaysAgo = new Date(nowMs - 10 * 24 * 60 * 60 * 1000).toISOString();

  return {
    shops: [
      {
        id: 'shop-1',
        name_i18n: { en: 'Sri Sai Mart', te: 'Sri Sai', hi: 'Sri Sai', ur: 'Sri Sai' },
        complex_id: 1,
        lat: 17.4335,
        lng: 78.2572,
        map_x: 10,
        map_y: 10,
        category: 'Groceries',
        fulfillment_mode: 'shared_rider',
        is_open: true,
        is_approved: true,
        trial_ends_at: twoDaysAgo,
        commission_pct: 10,
        sla_miss_count: 1,
        owner_phone: '+919848000001',
      },
    ],
    products: [],
    riders: [
      {
        id: 'rider-1',
        name: 'Imran',
        phone_e164: '+919848000002',
        assigned_complex_ids: [1, 2],
        cash_limit_inr: 2500,
        is_active: true,
      },
    ],
    orders: [
      {
        id: 'o1',
        order_code: 'KK-101',
        idempotency_key: 'k1',
        customer_id: 'c1',
        customer_name: 'Ravi',
        customer_phone: '+919900000001',
        complex_id: 1,
        block_tower: 'Block 4',
        flat_no: '202',
        shop_id: 'shop-1',
        rider_id: 'rider-1',
        status: 'delivered',
        subtotal_inr: 200,
        delivery_fee_inr: 25,
        surcharge_inr: 0,
        discount_inr: 10,
        total_inr: 215,
        door_pay_mode: 'upi',
        payment_status: 'paid',
        booked_note_inr: null,
        rider_no_change_qr_requested: false,
        accept_deadline_at: twoDaysAgo,
        created_at: twoDaysAgo,
        rating: { stars: 5, created_at: twoDaysAgo },
        items: [
          {
            id: 'i1',
            order_id: 'o1',
            product_id: 'p1',
            title_snapshot: 'Fresh Milk 1L',
            unit_label: '1L',
            unit_price_inr: 100,
            qty: 2,
            status: 'active',
          },
        ],
        events: [],
      },
      {
        id: 'o2',
        order_code: 'KK-102',
        idempotency_key: 'k2',
        customer_id: 'c2',
        customer_name: 'Asha',
        customer_phone: '+919900000002',
        complex_id: 1,
        block_tower: 'Block 7',
        flat_no: '101',
        shop_id: 'shop-1',
        rider_id: 'rider-1',
        status: 'cancelled',
        subtotal_inr: 150,
        delivery_fee_inr: 25,
        surcharge_inr: 0,
        total_inr: 175,
        door_pay_mode: 'cash',
        booked_note_inr: null,
        rider_no_change_qr_requested: false,
        accept_deadline_at: twoDaysAgo,
        created_at: twoDaysAgo,
        items: [],
        events: [],
      },
      {
        id: 'o3',
        order_code: 'KK-099',
        idempotency_key: 'k3',
        customer_id: 'c3',
        customer_name: 'Kiran',
        customer_phone: '+919900000003',
        complex_id: 2,
        block_tower: 'Block 40',
        flat_no: '305',
        shop_id: 'shop-1',
        rider_id: 'rider-1',
        status: 'delivered',
        subtotal_inr: 500,
        delivery_fee_inr: 0,
        surcharge_inr: 0,
        total_inr: 500,
        door_pay_mode: 'cash',
        booked_note_inr: null,
        rider_no_change_qr_requested: false,
        accept_deadline_at: tenDaysAgo,
        created_at: tenDaysAgo,
        items: [],
        events: [],
      },
    ],
    ledger: [
      {
        id: 'l1',
        order_id: 'o1',
        order_code: 'KK-101',
        rider_id: 'rider-1',
        shop_id: 'shop-1',
        cash_collected_inr: 215,
        rider_earning_inr: 25,
        shop_payable_inr: 190,
        settlement_status: 'pending',
        settled_at: null,
        created_at: twoDaysAgo,
      },
    ],
    staff_allowlist: [],
    milk_subscriptions: [
      {
        id: 'm1',
        customer_phone: '+919900000001',
        customer_name: 'Ravi',
        product_id: 'p1',
        product_title: 'Toned Milk',
        shop_id: 'shop-1',
        qty: 1,
        slot: 'morning_6_8',
        unit_price_inr: 60,
        upfront_amount_inr: 360,
        complex_id: 1,
        block_tower: 'Block 4',
        flat_no: '202',
        status: 'active',
        created_at: twoDaysAgo,
      },
    ],
    config: {
      free_delivery_threshold_inr: 299,
      fee_slab_small_inr: 25,
      fee_slab_medium_inr: 35,
      fee_slab_large_inr: 50,
      surcharge_adjacent_inr: 0,
      surcharge_far_inr: 0,
      sla_accept_seconds: 180,
      post_trial_commission_enabled: true,
      default_commission_pct: 10,
      min_supported_version: '1.0.0',
    },
    server_time: new Date(nowMs).toISOString(),
  };
}

test('buildWeeklySummaryReport filters last 7 days and excludes cancelled orders from revenue', () => {
  const nowMs = Date.parse('2026-12-24T09:00:00.000Z');
  const report = buildWeeklySummaryReport(createFixtureState(nowMs), 'week', nowMs);

  assert.equal(report.metrics.totalOrders, 2);
  assert.equal(report.metrics.deliveredOrders, 1);
  assert.equal(report.metrics.cancelledOrders, 1);
  assert.equal(report.metrics.grossRevenueInr, 215);
  assert.equal(report.metrics.estimatedCommissionInr, 20);
  assert.equal(report.metrics.upiPaidOrders, 1);
  assert.equal(report.metrics.upiPaidInr, 215);
  assert.equal(report.metrics.cashPendingInr, 215);
  assert.equal(report.metrics.activeMilkPlans, 1);
  assert.equal(report.tabs.length, 6);
});

test('buildWeeklySummaryReport includes historical orders in all-time mode', () => {
  const nowMs = Date.parse('2026-12-24T09:00:00.000Z');
  const report = buildWeeklySummaryReport(createFixtureState(nowMs), 'all', nowMs);

  assert.equal(report.metrics.totalOrders, 3);
  assert.equal(report.metrics.grossRevenueInr, 715);
  assert.equal(report.metrics.codOrders, 1);
  assert.equal(report.metrics.codInr, 500);
});
