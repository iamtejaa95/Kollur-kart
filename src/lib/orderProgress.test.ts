import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContinuousOrderProgress,
  getOrderProgressMeta,
  isConfirmedActiveOrder,
  selectPrimaryConfirmedOrder,
} from './orderProgress';
import { getBlockCoordinates } from './mapCoords';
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

test('computeContinuousOrderProgress advances smoothly across morph stages and live rider GPS', () => {
  const dest = getBlockCoordinates(1, 'Block 1');
  const shop = { complex_id: 1 as const, lat: dest.lat + 0.004, lng: dest.lng + 0.004 };

  const placed = computeContinuousOrderProgress({ order: makeOrder('p', 'placed'), shop });
  const accepted = computeContinuousOrderProgress({ order: makeOrder('a', 'accepted'), shop });
  const packing = computeContinuousOrderProgress({ order: makeOrder('pk', 'packing'), shop });
  const ready = computeContinuousOrderProgress({ order: makeOrder('r', 'ready_for_pickup'), shop });
  const delivered = computeContinuousOrderProgress({ order: makeOrder('d', 'delivered'), shop });
  const cancelled = computeContinuousOrderProgress({ order: makeOrder('c', 'cancelled'), shop });

  assert.ok(placed && accepted && packing && ready && delivered);
  assert.equal(cancelled, null);
  assert.equal(placed.morphStage, 'confirmed');
  assert.equal(packing.morphStage, 'packing');
  assert.equal(ready.morphStage, 'ready_bike');
  assert.equal(delivered.morphStage, 'delivered');
  assert.equal(delivered.progressPct, 100);
  assert.ok(placed.progressPct < accepted.progressPct);
  assert.ok(accepted.progressPct < packing.progressPct);
  assert.ok(packing.progressPct < ready.progressPct);

  const ridingNoGps = computeContinuousOrderProgress({
    order: makeOrder('o0', 'out_for_delivery'),
    shop,
  });
  assert.ok(ridingNoGps);
  assert.equal(ridingNoGps.morphStage, 'riding');
  assert.equal(ridingNoGps.hasLiveGps, false);
  assert.ok(ridingNoGps.progressPct >= 62 && ridingNoGps.progressPct <= 96);

  const atShop = computeContinuousOrderProgress({
    order: makeOrder('o1', 'out_for_delivery'),
    shop,
    riderLocation: { lat: shop.lat, lng: shop.lng },
  });
  const halfway = computeContinuousOrderProgress({
    order: makeOrder('o2', 'out_for_delivery'),
    shop,
    riderLocation: { lat: (shop.lat + dest.lat) / 2, lng: (shop.lng + dest.lng) / 2 },
  });
  const arrived = computeContinuousOrderProgress({
    order: makeOrder('o3', 'out_for_delivery'),
    shop,
    riderLocation: { lat: dest.lat, lng: dest.lng },
  });
  const farOvershoot = computeContinuousOrderProgress({
    order: makeOrder('o4', 'out_for_delivery'),
    shop,
    riderLocation: { lat: shop.lat + 0.02, lng: shop.lng + 0.02 },
  });

  assert.ok(atShop && halfway && arrived && farOvershoot);
  assert.equal(halfway.hasLiveGps, true);
  assert.ok(halfway.etaMinutes !== null && halfway.etaMinutes >= 1);
  assert.ok(atShop.progressPct < halfway.progressPct);
  assert.ok(halfway.progressPct < arrived.progressPct);
  assert.equal(arrived.progressPct, 96);
  assert.equal(farOvershoot.progressPct, 62);
  assert.equal(arrived.arrivalTimeLabel, 'Arriving now');
  assert.match(halfway.arrivalTimeLabel, /^Arrives \d{1,2}:\d{2}\s?(AM|PM)$/i);
  assert.doesNotMatch(halfway.shortHint, /live gps|m away/i);
  assert.doesNotMatch(delivered.arrivalTimeLabel, /\blive\b/i);
});

