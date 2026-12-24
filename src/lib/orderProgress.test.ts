import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getOrderProgressMeta,
  isConfirmedActiveOrder,
  selectPrimaryConfirmedOrder,
} from './orderProgress';
import type { Order } from '../types/schema';

function makeOrder(id: string, status: Order['status']): Order {
  return {
    id,
    order_code: `KK-${id}`,
    idempotency_key: id,
    customer_id: 'c1',
    customer_name: 'Test',
    customer_phone: '+919999999999',
    complex_id: 1,
    block_tower: 'Block 1',
    flat_no: '101',
    shop_id: 'shop-1',
    rider_id: null,
    status,
    subtotal_inr: 100,
    delivery_fee_inr: 0,
    surcharge_inr: 0,
    total_inr: 100,
    door_pay_mode: 'cash',
    booked_note_inr: null,
    rider_no_change_qr_requested: false,
    accept_deadline_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    items: [],
    events: [],
  };
}

test('isConfirmedActiveOrder excludes unconfirmed placed and terminal statuses', () => {
  assert.equal(isConfirmedActiveOrder(makeOrder('1', 'placed')), false);
  assert.equal(isConfirmedActiveOrder(makeOrder('2', 'delivered')), false);
  assert.equal(isConfirmedActiveOrder(makeOrder('3', 'cancelled')), false);
  assert.equal(isConfirmedActiveOrder(makeOrder('4', 'accepted')), true);
  assert.equal(isConfirmedActiveOrder(makeOrder('5', 'packing')), true);
  assert.equal(isConfirmedActiveOrder(makeOrder('6', 'ready_for_pickup')), true);
  assert.equal(isConfirmedActiveOrder(makeOrder('7', 'out_for_delivery')), true);
});

test('selectPrimaryConfirmedOrder prioritizes out_for_delivery over earlier stages', () => {
  const orders = [
    makeOrder('1', 'placed'),
    makeOrder('2', 'accepted'),
    makeOrder('3', 'out_for_delivery'),
    makeOrder('4', 'packing'),
  ];
  assert.equal(selectPrimaryConfirmedOrder(orders)?.id, '3');
  assert.equal(selectPrimaryConfirmedOrder([makeOrder('5', 'placed')]), null);
});

test('getOrderProgressMeta returns increasing step percentages across all confirmed states', () => {
  const s1 = getOrderProgressMeta('accepted');
  const s2 = getOrderProgressMeta('packing');
  const s3 = getOrderProgressMeta('ready_for_pickup');
  const s4 = getOrderProgressMeta('out_for_delivery');
  assert.ok(s1 && s2 && s3 && s4);
  assert.ok(s1.progressPct < s2.progressPct);
  assert.ok(s2.progressPct < s3.progressPct);
  assert.ok(s3.progressPct < s4.progressPct);
  assert.equal(getOrderProgressMeta('placed'), null);
});
