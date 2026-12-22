import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMilkSubscriptionQuote,
  clampAdvancePct,
  clampSubscriptionMonths,
  getEffectiveMonthlySubPrice,
  normalizeMilkSubscriptionRecord,
} from './subscriptions';
import type { MilkSubscription } from '../types/schema';

test('getEffectiveMonthlySubPrice uses explicit monthly price when configured and falls back to 30x daily price', () => {
  assert.equal(getEffectiveMonthlySubPrice({ price_inr: 68, monthly_sub_price_inr: 1850 }), 1850);
  assert.equal(getEffectiveMonthlySubPrice({ price_inr: 60 }), 1800);
  assert.equal(getEffectiveMonthlySubPrice({ price_inr: 60, monthly_sub_price_inr: 0 }), 1800);
});

test('calculateMilkSubscriptionQuote calculates multi-month totals and upfront advance to start', () => {
  const oneMonth = calculateMilkSubscriptionQuote({
    product: { price_inr: 68, monthly_sub_price_inr: 1850 },
    qtyPerDay: 1,
    months: 1,
    advancePct: 25,
    startDateIso: '2026-12-22',
  });
  assert.equal(oneMonth.months, 1);
  assert.equal(oneMonth.monthlyRateInr, 1850);
  assert.equal(oneMonth.totalAmountInr, 1850);
  assert.equal(oneMonth.upfrontAmountInr, 463);
  assert.equal(oneMonth.remainingBalanceInr, 1387);
  assert.equal(oneMonth.monthlySavingsInr, 190);
  assert.equal(oneMonth.endsOn, '2027-01-22');

  const twoMonths = calculateMilkSubscriptionQuote({
    product: { price_inr: 68, monthly_sub_price_inr: 1850 },
    qtyPerDay: 1,
    months: 2,
    advancePct: 25,
    startDateIso: '2026-12-22',
  });
  assert.equal(twoMonths.months, 2);
  assert.equal(twoMonths.totalAmountInr, 3700);
  assert.equal(twoMonths.upfrontAmountInr, 925);
  assert.equal(twoMonths.remainingBalanceInr, 2775);
  assert.equal(twoMonths.endsOn, '2027-02-22');

  const threeMonthsDoubleQty = calculateMilkSubscriptionQuote({
    product: { price_inr: 65, monthly_sub_price_inr: 1800 },
    qtyPerDay: 2,
    months: 3,
    advancePct: 30,
    startDateIso: '2026-12-22',
  });
  assert.equal(threeMonthsDoubleQty.totalAmountInr, 10800);
  assert.equal(threeMonthsDoubleQty.upfrontAmountInr, 3240);
  assert.equal(threeMonthsDoubleQty.remainingBalanceInr, 7560);
});

test('clamp helpers constrain months (1-12) and advance percentage (10-100)', () => {
  assert.equal(clampSubscriptionMonths(0), 1);
  assert.equal(clampSubscriptionMonths(24), 12);
  assert.equal(clampAdvancePct(2), 10);
  assert.equal(clampAdvancePct(150), 100);
});

test('normalizeMilkSubscriptionRecord handles legacy daily subscription records safely', () => {
  const legacy: MilkSubscription = {
    id: 'msub-legacy',
    customer_phone: '+919900112233',
    customer_name: 'Suresh',
    product_id: 'p-milk',
    product_title: 'Farm Fresh Cow Milk',
    shop_id: 'shop-c1-fresh',
    qty: 1,
    slot: 'morning_6_8',
    unit_price_inr: 60,
    complex_id: 1,
    block_tower: 'Block 4',
    flat_no: 'F2-204',
    status: 'active',
    created_at: '2026-12-01T08:00:00.000Z',
  };
  const norm = normalizeMilkSubscriptionRecord(legacy, 25);
  assert.equal(norm.months, 1);
  assert.equal(norm.monthly_price_inr, 1800);
  assert.equal(norm.total_amount_inr, 1800);
  assert.equal(norm.upfront_amount_inr, 450);
  assert.equal(norm.remaining_balance_inr, 1350);
  assert.equal(norm.payment_status, 'advance_pending');
});
