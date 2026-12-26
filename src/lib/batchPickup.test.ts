import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMultiShopBatchCodes } from './batchPickup';
import type { Order } from '../types/schema';

function makeOrder(
  overrides: Partial<Pick<Order, 'id' | 'customer_phone' | 'complex_id' | 'shop_id' | 'status' | 'created_at'>>
) {
  return {
    id: overrides.id ?? 'ord-1',
    customer_phone: overrides.customer_phone ?? '9876543210',
    complex_id: overrides.complex_id ?? 1,
    shop_id: overrides.shop_id ?? 'shop-1',
    status: overrides.status ?? 'accepted',
    created_at: overrides.created_at ?? '2026-12-26T08:00:00.000Z',
  };
}

test('returns empty map for single-shop or repeated same-shop orders', () => {
  const map = computeMultiShopBatchCodes([
    makeOrder({ id: 'o1', shop_id: 'shop-1', complex_id: 1, status: 'accepted' }),
    makeOrder({ id: 'o2', shop_id: 'shop-1', complex_id: 1, status: 'packing' }),
  ]);
  assert.equal(map.size, 0);
});

test('does not match orders across different complexes', () => {
  const map = computeMultiShopBatchCodes([
    makeOrder({ id: 'o1', shop_id: 'shop-1', complex_id: 1, status: 'ready_for_pickup' }),
    makeOrder({ id: 'o2', shop_id: 'shop-2', complex_id: 2, status: 'ready_for_pickup' }),
  ]);
  assert.equal(map.size, 0);
});

test('assigns identical 3-digit number when customer orders from 2+ shops in same complex', () => {
  const map = computeMultiShopBatchCodes([
    makeOrder({
      id: 'o1',
      customer_phone: '+91 9876543210',
      shop_id: 'shop-1',
      complex_id: 1,
      status: 'packing',
      created_at: '2026-12-26T08:00:00.000Z',
    }),
    makeOrder({
      id: 'o2',
      customer_phone: '9876543210',
      shop_id: 'shop-2',
      complex_id: 1,
      status: 'ready_for_pickup',
      created_at: '2026-12-26T08:01:00.000Z',
    }),
    makeOrder({
      id: 'o3',
      customer_phone: '9876543210',
      shop_id: 'shop-3',
      complex_id: 1,
      status: 'placed',
      created_at: '2026-12-26T08:02:00.000Z',
    }),
  ]);

  assert.equal(map.size, 3);
  const c1 = map.get('o1');
  const c2 = map.get('o2');
  const c3 = map.get('o3');
  assert.ok(c1 && /^\d{3}$/.test(c1));
  assert.equal(c1, c2);
  assert.equal(c2, c3);
});

test('removes the pickup number as soon as the rider picks up the product (out_for_delivery)', () => {
  const prePickup = computeMultiShopBatchCodes([
    makeOrder({ id: 'o1', shop_id: 'shop-1', complex_id: 1, status: 'ready_for_pickup' }),
    makeOrder({ id: 'o2', shop_id: 'shop-2', complex_id: 1, status: 'packing' }),
  ]);
  const sharedCode = prePickup.get('o1');
  assert.ok(sharedCode);

  const partialPickup = computeMultiShopBatchCodes([
    makeOrder({ id: 'o1', shop_id: 'shop-1', complex_id: 1, status: 'out_for_delivery' }),
    makeOrder({ id: 'o2', shop_id: 'shop-2', complex_id: 1, status: 'packing' }),
  ]);
  assert.equal(partialPickup.has('o1'), false);
  assert.equal(partialPickup.get('o2'), sharedCode);

  const allPickedUp = computeMultiShopBatchCodes([
    makeOrder({ id: 'o1', shop_id: 'shop-1', complex_id: 1, status: 'out_for_delivery' }),
    makeOrder({ id: 'o2', shop_id: 'shop-2', complex_id: 1, status: 'out_for_delivery' }),
  ]);
  assert.equal(allPickedUp.size, 0);
});

test('excludes terminal orders from multi-shop matching', () => {
  const map = computeMultiShopBatchCodes([
    makeOrder({ id: 'o1', shop_id: 'shop-1', complex_id: 1, status: 'delivered' }),
    makeOrder({ id: 'o2', shop_id: 'shop-2', complex_id: 1, status: 'packing' }),
  ]);
  assert.equal(map.size, 0);
});
