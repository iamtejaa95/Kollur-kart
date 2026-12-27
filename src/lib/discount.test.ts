import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDiscountedPriceFromPct,
  getVerifiedProductDiscount,
  validateProductDiscount,
} from './discount.ts';

test('getVerifiedProductDiscount hides passive seed MRP gaps when discount_active is not enabled', () => {
  assert.equal(
    getVerifiedProductDiscount({
      price_inr: 44,
      mrp_inr: 52,
      discount_active: false,
    }),
    null
  );
  assert.equal(
    getVerifiedProductDiscount({
      price_inr: 44,
      mrp_inr: 52,
    }),
    null
  );
});

test('validateProductDiscount accepts genuine shopkeeper discount between 3% and 60%', () => {
  const res = validateProductDiscount({
    priceInr: 40,
    mrpInr: 50,
    discountActive: true,
  });
  assert.equal(res.valid, true);
  assert.equal(res.discountActive, true);
  assert.equal(res.savingsInr, 10);
  assert.equal(res.discountPct, 20);

  const badge = getVerifiedProductDiscount({
    price_inr: 40,
    mrp_inr: 50,
    discount_active: true,
  });
  assert.deepEqual(badge, {
    priceInr: 40,
    mrpInr: 50,
    savingsInr: 10,
    discountPct: 20,
  });
});

test('validateProductDiscount rejects fake inflated MRP markups above 60%', () => {
  const res = validateProductDiscount({
    priceInr: 44,
    mrpInr: 200,
    discountActive: true,
  });
  assert.equal(res.valid, false);
  assert.match(res.error || '', /60%/);

  assert.equal(
    getVerifiedProductDiscount({
      price_inr: 44,
      mrp_inr: 200,
      discount_active: true,
    }),
    null
  );
});

test('validateProductDiscount rejects non-discounts and trivial ₹1 / <3% discounts', () => {
  const equal = validateProductDiscount({
    priceInr: 50,
    mrpInr: 50,
    discountActive: true,
  });
  assert.equal(equal.valid, false);

  const oneRupee = validateProductDiscount({
    priceInr: 49,
    mrpInr: 50,
    discountActive: true,
  });
  assert.equal(oneRupee.valid, false);

  const tinyPct = validateProductDiscount({
    priceInr: 198,
    mrpInr: 200,
    discountActive: true,
  });
  assert.equal(tinyPct.valid, false);
});

test('computeDiscountedPriceFromPct computes safe integer price within anti-fake bounds', () => {
  assert.equal(computeDiscountedPriceFromPct(100, 15), 85);
  assert.equal(computeDiscountedPriceFromPct(100, 95), 40);
});
