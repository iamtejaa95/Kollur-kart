import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isProductAvailableForBrowsing,
  partitionSearchResultsByStock,
} from './stock.ts';

test('isProductAvailableForBrowsing hides out-of-stock and zero-quantity products', () => {
  assert.equal(isProductAvailableForBrowsing({ in_stock: true, stock_qty: 10 }), true);
  assert.equal(isProductAvailableForBrowsing({ in_stock: true, stock_qty: 1 }), true);
  assert.equal(isProductAvailableForBrowsing({ in_stock: true, stock_qty: undefined }), true);
  assert.equal(isProductAvailableForBrowsing({ in_stock: false, stock_qty: 10 }), false);
  assert.equal(isProductAvailableForBrowsing({ in_stock: true, stock_qty: 0 }), false);
  assert.equal(isProductAvailableForBrowsing({ in_stock: false, stock_qty: 0 }), false);
});

test('partitionSearchResultsByStock keeps buyable and unavailable search matches separate in order', () => {
  const items = [
    { id: 'a', in_stock: false, stock_qty: 0 },
    { id: 'b', in_stock: true, stock_qty: 4 },
    { id: 'c', in_stock: true, stock_qty: 0 },
    { id: 'd', in_stock: true, stock_qty: undefined },
  ];
  const result = partitionSearchResultsByStock(items);
  assert.deepEqual(
    result.inStock.map((x) => x.id),
    ['b', 'd']
  );
  assert.deepEqual(
    result.outOfStock.map((x) => x.id),
    ['a', 'c']
  );
});
