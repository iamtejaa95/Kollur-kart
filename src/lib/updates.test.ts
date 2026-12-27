import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOrderStockDeduction, formatStockLabel, resolveStockFromQty } from './stock';
import { normalizePhoneEmailUser, validatePhoneEmailJsonUrl } from './phoneEmail';
import { normalizeLayoutConfig } from './economics';
import { parseBulkCatalogInput } from './bulkCatalog';
import type { ShopProduct } from '../types/schema';

const sampleProduct: ShopProduct = {
  id: 'p-1',
  shop_id: 'shop-1',
  name_i18n: { en: 'Farm Tomatoes', te: 'టమాటాలు', hi: 'टमाटर', ur: 'ٹماٹر' },
  category: 'vegetables',
  unit_label: '1 kg',
  price_inr: 40,
  mrp_inr: 50,
  is_combo: false,
  combo_items: [],
  in_stock: true,
  low_stock: false,
  stock_qty: 7,
  is_restricted_blocked: false,
  thumb_url: '/src/assets/images/veg.jpg',
};

test('resolveStockFromQty enforces <=5 Low Stock and 0 Out of Stock', () => {
  assert.deepEqual(resolveStockFromQty(0), { stock_qty: 0, in_stock: false, low_stock: false });
  assert.deepEqual(resolveStockFromQty(5), { stock_qty: 5, in_stock: true, low_stock: true });
  assert.deepEqual(resolveStockFromQty(1), { stock_qty: 1, in_stock: true, low_stock: true });
  assert.deepEqual(resolveStockFromQty(6), { stock_qty: 6, in_stock: true, low_stock: false });
});

test('applyOrderStockDeduction flips product into low_stock and out of stock automatically', () => {
  const step1 = applyOrderStockDeduction(sampleProduct, 3);
  assert.equal(step1.ok, true);
  if (step1.ok) {
    assert.equal(step1.updated.stock_qty, 4);
    assert.equal(step1.updated.low_stock, true);
    assert.equal(step1.updated.in_stock, true);
    assert.equal(formatStockLabel(step1.updated).label, 'Only 4 left');

    const tooMany = applyOrderStockDeduction(step1.updated, 5);
    assert.equal(tooMany.ok, false);

    const step2 = applyOrderStockDeduction(step1.updated, 4);
    assert.equal(step2.ok, true);
    if (step2.ok) {
      assert.equal(step2.updated.stock_qty, 0);
      assert.equal(step2.updated.in_stock, false);
      assert.equal(step2.updated.low_stock, false);
      assert.equal(formatStockLabel(step2.updated).tone, 'red');
    }
  }
});

test('validatePhoneEmailJsonUrl blocks non-https and SSRF targets', () => {
  assert.equal(validatePhoneEmailJsonUrl('https://user.phone.email/user_json.php?id=abc').ok, true);
  assert.equal(validatePhoneEmailJsonUrl('http://user.phone.email/user_json.php?id=abc').ok, false);
  assert.equal(validatePhoneEmailJsonUrl('https://127.0.0.1/secret').ok, false);
  assert.equal(validatePhoneEmailJsonUrl('https://evil.example/user.phone.email').ok, false);
  assert.equal(validatePhoneEmailJsonUrl('https://admin:pass@user.phone.email/x').ok, false);
});

test('normalizePhoneEmailUser normalizes country code, phone and full name', () => {
  const res = normalizePhoneEmailUser({
    user_country_code: '91',
    user_phone_number: '98480 12345',
    user_first_name: 'Teja',
    user_last_name: 'Reddy',
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.phone_e164, '+919848012345');
    assert.equal(res.full_name, 'Teja Reddy');
  }
});

test('normalizeLayoutConfig supports 3-4 column mobile grids, hero styles, and clamps home offers to 3 links', () => {
  const cfg = normalizeLayoutConfig({
    mobile_grid: 'four_col',
    hero_style: 'spotlight',
    offer_style: 'editorial_cards',
    home_offers: [
      {
        id: 'off-1',
        title: 'Weekend Produce Box',
        poster_image_url: 'https://cdn.example/poster.webp',
        is_active: true,
        links: [
          { product_id: 'p1', side: 'left' },
          { product_id: 'p2', side: 'right' },
          { product_id: 'p3', side: 'left' },
          { product_id: 'p4', side: 'right' },
        ],
      },
    ],
  });
  assert.equal(cfg.mobile_grid, 'four_col');
  assert.equal(cfg.hero_style, 'spotlight');
  assert.equal(cfg.offer_style, 'editorial_cards');
  assert.equal(cfg.home_offers?.length, 1);
  assert.equal(cfg.home_offers?.[0].links.length, 3);
  assert.equal(cfg.home_offers?.[0].links[1].side, 'right');
});

test('parseBulkCatalogInput resolves stock_qty into auto low/no stock flags', () => {
  const parsed = parseBulkCatalogInput(
    JSON.stringify([
      { name: 'Fresh Spinach', unit: '1 bunch', price_inr: 20, stock_qty: 3 },
      { name: 'Ghee Jar', unit: '500 ml', price_inr: 340, stock_qty: 0 },
    ])
  );
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].stock_qty, 3);
  assert.equal(parsed.items[0].low_stock, true);
  assert.equal(parsed.items[0].in_stock, true);
  assert.equal(parsed.items[1].stock_qty, 0);
  assert.equal(parsed.items[1].in_stock, false);
});
