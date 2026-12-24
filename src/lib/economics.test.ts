import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_HOME_SECTION_IDS,
  DEFAULT_CONFIG,
  DEFAULT_LAYOUT_CONFIG,
  calculateBill,
  calculateComplexSurcharge,
  calculateDeliveryFee,
  calculateEnhancedBill,
  compareSemver,
  formatClock12h,
  formatCountdown,
  formatShopHours,
  generateDeliveryPin,
  getAvailableDeliverySlots,
  getBookedNoteOptions,
  getSlaRemainingSeconds,
  isMilkProduct,
  isRestrictedItemQuery,
  isShopCurrentlyOpen,
  isShopWithinHours,
  isValidTimeHHMM,
  maskPhoneNumber,
  normalizeCategories,
  normalizeLayoutConfig,
  recalculateOrderTotalAfterOOS,
  shouldShowLikeCount,
  slugifyCategoryId,
  smartSearchProducts,
  validateCoupon,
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

test('compareSemver orders versions accurately including v-prefix', () => {
  assert.equal(compareSemver('1.0.1', '1.0.0'), 1);
  assert.equal(compareSemver('v1.2.0', '1.1.9'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '1.0.2'), -1);
  assert.equal(compareSemver('2.0', '1.9.9'), 1);
});

test('isMilkProduct matches strictly milk items and excludes curd/butter/buttermilk', () => {
  assert.equal(isMilkProduct({ category: 'dairy', name_i18n: { en: 'Farm Fresh Cow Milk', te: '', hi: '', ur: '' } }), true);
  assert.equal(isMilkProduct({ category: 'dairy', name_i18n: { en: 'Thick Pot Curd', te: '', hi: '', ur: '' } }), false);
  assert.equal(isMilkProduct({ category: 'dairy', name_i18n: { en: 'Spiced Buttermilk', te: '', hi: '', ur: '' } }), false);
  assert.equal(isMilkProduct({ category: 'dairy', name_i18n: { en: 'Salted Butter', te: '', hi: '', ur: '' } }), false);
  assert.equal(isMilkProduct({ category: 'vegetables', name_i18n: { en: 'Country Tomatoes', te: '', hi: '', ur: '' } }), false);
  assert.equal(isMilkProduct({ is_milk: true, category: 'dairy', name_i18n: { en: 'Buffalo Milk', te: '', hi: '', ur: '' } }), true);
  assert.equal(isMilkProduct({ is_milk: false, category: 'dairy', name_i18n: { en: 'Milk Chocolate', te: '', hi: '', ur: '' } }), false);
});

test('generateDeliveryPin always returns a 4-digit numeric string', () => {
  for (let i = 0; i < 20; i++) {
    const pin = generateDeliveryPin();
    assert.match(pin, /^\d{4}$/);
  }
});

test('validateCoupon supports flat, percent, min order shortfall, and inactive codes', () => {
  const coupons = [
    { id: 'c1', code: 'FLAT20', discount_type: 'flat' as const, value: 20, min_order_inr: 150, is_active: true },
    { id: 'c2', code: 'SAVE10', discount_type: 'percent' as const, value: 10, min_order_inr: 100, is_active: true },
    { id: 'c3', code: 'OLD50', discount_type: 'flat' as const, value: 50, min_order_inr: 50, is_active: false },
  ];
  const flatOk = validateCoupon('flat20', 200, coupons);
  assert.equal(flatOk.valid, true);
  assert.equal(flatOk.discountInr, 20);

  const pctOk = validateCoupon('SAVE10', 250, coupons);
  assert.equal(pctOk.valid, true);
  assert.equal(pctOk.discountInr, 25);

  const shortfall = validateCoupon('FLAT20', 100, coupons);
  assert.equal(shortfall.valid, false);
  assert.match(shortfall.error || '', /₹50 more/);

  const inactive = validateCoupon('OLD50', 200, coupons);
  assert.equal(inactive.valid, false);
  assert.match(inactive.error || '', /invalid or inactive/);
});

test('calculateEnhancedBill applies rain surge, coupon discount, and free delivery accurately', () => {
  const surgeConfig = {
    ...DEFAULT_CONFIG,
    rain_surge_enabled: true,
    rain_surge_fee_inr: 15,
    coupons: [
      { id: 'c1', code: 'WELCOME20', discount_type: 'flat' as const, value: 20, min_order_inr: 149, is_active: true },
    ],
  };

  // Below free delivery threshold with surge and valid coupon
  const bill1 = calculateEnhancedBill(200, 2, 1, 1, surgeConfig, 'WELCOME20');
  assert.equal(bill1.deliveryFeeInr, 30);
  assert.equal(bill1.surgeFeeInr, 15);
  assert.equal(bill1.discountInr, 20);
  assert.equal(bill1.totalInr, 225);

  // At/above free delivery threshold with surge disabled
  const noSurgeConfig = { ...surgeConfig, rain_surge_enabled: false };
  const bill2 = calculateEnhancedBill(320, 4, 1, 2, noSurgeConfig, 'WELCOME20');
  assert.equal(bill2.deliveryFeeInr, 0);
  assert.equal(bill2.surgeFeeInr, 0);
  assert.equal(bill2.discountInr, 20);
  assert.equal(bill2.totalInr, 300);
});

test('normalizeCategories and slugifyCategoryId deduplicate and fall back to defaults', () => {
  assert.equal(slugifyCategoryId('Fresh Fruits & Juices!'), 'fresh-fruits-juices');
  const defaults = normalizeCategories([]);
  assert.ok(defaults.some((c) => c.id === 'vegetables'));
  const custom = normalizeCategories([
    { id: '', label: 'Bakery & Bread' },
    { id: 'bakery-bread', label: 'Duplicate' },
    { id: 'all', label: 'Reserved' },
    { id: 'fruits', label: 'Fruits' },
  ]);
  assert.deepEqual(
    custom.map((c) => c.id),
    ['bakery-bread', 'fruits']
  );
});

test('shop hours helpers handle normal daytime, overnight, unset, and manual close overrides', () => {
  assert.equal(isValidTimeHHMM('07:30'), true);
  assert.equal(isValidTimeHHMM('24:00'), false);
  assert.equal(formatShopHours({ open_time: '07:00', close_time: '21:30' }), '7 AM – 9:30 PM');

  const morning = new Date(2026, 11, 23, 8, 15);
  const night = new Date(2026, 11, 23, 22, 30);
  const late = new Date(2026, 11, 23, 1, 30);

  assert.equal(isShopWithinHours({}, night), true);
  assert.equal(isShopWithinHours({ open_time: '07:00', close_time: '21:30' }, morning), true);
  assert.equal(isShopWithinHours({ open_time: '07:00', close_time: '21:30' }, night), false);
  assert.equal(isShopWithinHours({ open_time: '20:00', close_time: '02:00' }, night), true);
  assert.equal(isShopWithinHours({ open_time: '20:00', close_time: '02:00' }, late), true);
  assert.equal(isShopWithinHours({ open_time: '20:00', close_time: '02:00' }, morning), false);

  assert.equal(
    isShopCurrentlyOpen({ is_open: false, is_approved: true, open_time: '07:00', close_time: '21:30' }, morning),
    false
  );
  assert.equal(
    isShopCurrentlyOpen({ is_open: true, is_approved: true, open_time: '07:00', close_time: '21:30' }, night),
    false
  );
});

test('shouldShowLikeCount enforces strict 25+ threshold before displaying count or label', () => {
  assert.equal(shouldShowLikeCount(undefined), false);
  assert.equal(shouldShowLikeCount(null), false);
  assert.equal(shouldShowLikeCount(0), false);
  assert.equal(shouldShowLikeCount(1), false);
  assert.equal(shouldShowLikeCount(24), false);
  assert.equal(shouldShowLikeCount(25), true);
  assert.equal(shouldShowLikeCount(26), true);
  assert.equal(shouldShowLikeCount(120), true);
});

test('getAvailableDeliverySlots hides finished daytime slots and adapts hints to current user clock', () => {
  // 5:26 AM -> all today slots still upcoming + Deliver Now with ~5:51 AM arrival
  const early = new Date(2026, 11, 24, 5, 26);
  const earlyRes = getAvailableDeliverySlots(early);
  assert.deepEqual(
    earlyRes.slots.map((s) => s.id),
    ['now', 'morning_6_8', 'midday_12_2', 'evening_5_7', 'tomorrow_6_8']
  );
  assert.equal(earlyRes.preferredSlotId, 'now');
  assert.match(earlyRes.slots[0].hint, /5:51 AM/);

  // 10:15 AM -> Morning 6-8 AM already finished, must NOT appear
  const midMorning = new Date(2026, 11, 24, 10, 15);
  assert.deepEqual(
    getAvailableDeliverySlots(midMorning).slots.map((s) => s.id),
    ['now', 'midday_12_2', 'evening_5_7', 'tomorrow_6_8']
  );

  // 3:00 PM -> Morning and Midday finished, must NOT appear
  const afternoon = new Date(2026, 11, 24, 15, 0);
  assert.deepEqual(
    getAvailableDeliverySlots(afternoon).slots.map((s) => s.id),
    ['now', 'evening_5_7', 'tomorrow_6_8']
  );

  // 8:30 PM -> all daytime slots finished, only Deliver Now (when open) + Tomorrow 6-8 AM
  const night = new Date(2026, 11, 24, 20, 30);
  assert.deepEqual(
    getAvailableDeliverySlots(night).slots.map((s) => s.id),
    ['now', 'tomorrow_6_8']
  );

  // If shop is closed at 10:00 PM, Deliver Now is omitted and Tomorrow 6-8 AM is preferred
  const lateClosed = getAvailableDeliverySlots(new Date(2026, 11, 24, 22, 0), {
    is_open: true,
    is_approved: true,
    open_time: '06:00',
    close_time: '21:30',
  });
  assert.deepEqual(
    lateClosed.slots.map((s) => s.id),
    ['tomorrow_6_8']
  );
  assert.equal(lateClosed.preferredSlotId, 'tomorrow_6_8');
});



