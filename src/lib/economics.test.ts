import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_HOME_SECTION_IDS,
  DEFAULT_LAYOUT_CONFIG,
  calculateBill,
  calculateComplexSurcharge,
  calculateDeliveryFee,
  formatCountdown,
  getBookedNoteOptions,
  getSlaRemainingSeconds,
  isRestrictedItemQuery,
  maskPhoneNumber,
  normalizeLayoutConfig,
  recalculateOrderTotalAfterOOS,
  smartSearchProducts,
  validateKolluruAddress,
} from './economics';
import type { OrderItemSnapshot, ShopProduct } from '../types/schema';

const sampleProducts: ShopProduct[] = [
  {
    id: 'p1',
    shop_id: 's1',
    name_i18n: { en: 'Farm Fresh Cow Milk', te: 'ఆవు పాలు', hi: 'गाय का दूध', ur: 'گائے کا دودھ' },
    category: 'dairy',
    unit_label: '1 L',
    price_inr: 68,
    mrp_inr: 72,
    is_combo: false,
    combo_items: [],
    in_stock: true,
    is_restricted_blocked: false,
    thumb_url: '',
  },
  {
    id: 'p2',
    shop_id: 's1',
    name_i18n: { en: 'Country Tomatoes', te: 'టమాటాలు', hi: 'देसी टमाटर', ur: 'ٹماٹر' },
    category: 'vegetables',
    unit_label: '1 kg',
    price_inr: 44,
    mrp_inr: 50,
    is_combo: false,
    combo_items: [],
    in_stock: true,
    is_restricted_blocked: false,
    thumb_url: '',
  },
  {
    id: 'p3',
    shop_id: 's2',
    name_i18n: { en: 'Sona Masoori Rice', te: 'సోనా మసూరి బియ్యం', hi: 'सोना मसूरी चावल', ur: 'چاول' },
    category: 'staples',
    unit_label: '5 kg',
    price_inr: 315,
    mrp_inr: 340,
    is_combo: false,
    combo_items: [],
    in_stock: true,
    is_restricted_blocked: false,
    thumb_url: '',
  },
  {
    id: 'p4',
    shop_id: 's2',
    name_i18n: { en: 'Turmeric Powder', te: 'పసుపు', hi: 'हल्दी पाउडर', ur: 'ہلدی' },
    category: 'spices',
    unit_label: '200 g',
    price_inr: 52,
    mrp_inr: 60,
    is_combo: false,
    combo_items: [],
    in_stock: true,
    is_restricted_blocked: false,
    thumb_url: '',
  },
];

test('free delivery applies strictly at ₹299 and above', () => {
  assert.equal(calculateDeliveryFee(298, 2), 30);
  assert.equal(calculateDeliveryFee(299, 2), 0);
  assert.equal(calculateDeliveryFee(450, 5), 0);
});

test('tiered delivery fee slabs scale by item count below ₹299', () => {
  assert.equal(calculateDeliveryFee(150, 1), 30);
  assert.equal(calculateDeliveryFee(150, 3), 30);
  assert.equal(calculateDeliveryFee(200, 4), 40);
  assert.equal(calculateDeliveryFee(250, 6), 40);
  assert.equal(calculateDeliveryFee(280, 7), 50);
});

test('complex distance surcharge is ₹0 across all complexes', () => {
  assert.equal(calculateComplexSurcharge(1, 1), 0);
  assert.equal(calculateComplexSurcharge(1, 2), 0);
  assert.equal(calculateComplexSurcharge(2, 3), 0);
  assert.equal(calculateComplexSurcharge(1, 3), 0);
  assert.equal(calculateComplexSurcharge(3, 1), 0);
});

test('calculateBill computes total, remaining free-delivery gap, and rider earnings with no complex charge', () => {
  const bill = calculateBill(200, 2, 1, 3);
  assert.equal(bill.deliveryFeeInr, 30);
  assert.equal(bill.surchargeInr, 0);
  assert.equal(bill.totalInr, 230);
  assert.equal(bill.remainingForFreeDeliveryInr, 99);
  assert.equal(bill.riderEarningInr, 30);

  const freeBill = calculateBill(320, 4, 2, 2);
  assert.equal(freeBill.deliveryFeeInr, 0);
  assert.equal(freeBill.surchargeInr, 0);
  assert.equal(freeBill.totalInr, 320);
  assert.equal(freeBill.freeDeliveryProgressPct, 100);
  assert.equal(freeBill.riderEarningInr, 40);
});

test('booked cash note options always include exact numeric total first', () => {
  const options = getBookedNoteOptions(240);
  assert.equal(options[0], 240);
  assert.ok(options.includes(500));
  assert.ok(options.includes(100));
});

test('restricted item guardrail blocks medical and tobacco queries', () => {
  assert.equal(isRestrictedItemQuery('paracetamol 500mg'), true);
  assert.equal(isRestrictedItemQuery('Cigarette pack'), true);
  assert.equal(isRestrictedItemQuery('fresh tomatoes'), false);
});

test('smart search returns top 3 fuzzy fallback instead of empty list on typo', () => {
  const res = smartSearchProducts(sampleProducts, 'mlk', 'en');
  assert.equal(res.blockedRestricted, false);
  assert.equal(res.usedFallback, true);
  assert.equal(res.products.length, 3);
  assert.equal(res.products[0].id, 'p1');
});

test('smart search blocks restricted keywords without leaking products', () => {
  const res = smartSearchProducts(sampleProducts, 'cough syrup', 'en');
  assert.equal(res.blockedRestricted, true);
  assert.equal(res.products.length, 0);
});

test('OOS recalculation drops item and recomputes delivery fee and total', () => {
  const items: OrderItemSnapshot[] = [
    {
      id: 'i1',
      order_id: 'o1',
      product_id: 'p1',
      title_snapshot: 'Milk',
      unit_label: '1 L',
      unit_price_inr: 68,
      qty: 2,
      status: 'active',
    },
    {
      id: 'i2',
      order_id: 'o1',
      product_id: 'p3',
      title_snapshot: 'Rice',
      unit_label: '5 kg',
      unit_price_inr: 315,
      qty: 1,
      status: 'auto_dropped_oos',
    },
  ];
  const updated = recalculateOrderTotalAfterOOS(items, 1, 2);
  assert.equal(updated.subtotal_inr, 136);
  assert.equal(updated.delivery_fee_inr, 30);
  assert.equal(updated.surcharge_inr, 0);
  assert.equal(updated.total_inr, 166);
  assert.equal(updated.activeCount, 2);
});

test('phone masking hides middle digits for delivery riders', () => {
  assert.equal(maskPhoneNumber('+919848012345'), '+91 ••••• •2345');
});

test('SLA remaining seconds and countdown formatting clamp at zero', () => {
  const now = new Date('2026-12-21T12:00:00Z').getTime();
  const future = new Date('2026-12-21T12:02:15Z').toISOString();
  const past = new Date('2026-12-21T11:59:00Z').toISOString();
  assert.equal(getSlaRemainingSeconds(future, now), 135);
  assert.equal(formatCountdown(135), '2:15');
  assert.equal(getSlaRemainingSeconds(past, now), 0);
  assert.equal(formatCountdown(0), '0:00');
});

test('validateKolluruAddress enforces Complex 1-3, Blocks 1-118, and valid door numbers', () => {
  assert.equal(validateKolluruAddress(1, 'Block 1', 'G-101', true).valid, true);
  assert.equal(validateKolluruAddress(3, 'Block 118', 'F4-402', true).valid, true);
  assert.equal(validateKolluruAddress(1, 'Block B', '402', true).valid, false);
  assert.equal(validateKolluruAddress(1, 'Block 0', '402', true).valid, false);
  assert.equal(validateKolluruAddress(1, 'Block 119', '402', true).valid, false);
  assert.equal(validateKolluruAddress(1, 'Block 42', '402', false).valid, false);
  assert.equal(validateKolluruAddress(1, 'Block 42', '', true).valid, false);
  assert.equal(validateKolluruAddress(4, 'Block 42', '402', true).valid, false);
});

test('normalizeLayoutConfig preserves defaults and appends missing sections while keeping catalog visible', () => {
  const def = normalizeLayoutConfig(undefined);
  assert.equal(def.home_mode, 'smart_ecommerce');
  assert.equal(def.auto_optimize_home, true);
  assert.equal(def.home_sections.length, ALL_HOME_SECTION_IDS.length);

  const custom = normalizeLayoutConfig({
    home_mode: 'compact_express',
    mobile_grid: 'list',
    home_sections: [
      { id: 'catalog', visible: false },
      { id: 'hero', visible: false },
    ],
  });
  assert.equal(custom.home_mode, 'compact_express');
  assert.equal(custom.mobile_grid, 'list');
  assert.equal(custom.home_sections[0].id, 'catalog');
  assert.equal(custom.home_sections[0].visible, true); // catalog always remains reachable
  assert.equal(custom.home_sections[1].id, 'hero');
  assert.equal(custom.home_sections[1].visible, false);
  assert.equal(custom.home_sections.length, ALL_HOME_SECTION_IDS.length);
  assert.equal(DEFAULT_LAYOUT_CONFIG.search_layout, 'bento');
});
