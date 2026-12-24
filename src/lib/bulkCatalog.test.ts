import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATEGORIES } from './economics';
import { parseBulkCatalogInput } from './bulkCatalog';

test('parseBulkCatalogInput parses JSON arrays including markdown fences and i18n aliases', () => {
  const fenced = `\`\`\`json
[
  {
    "name": "Organic Palak Bunch",
    "name_te": "పాలకూర",
    "unit": "250 g",
    "price_inr": 24,
    "mrp_inr": 30,
    "category": "vegetables",
    "description": "Washed leafy spinach bunch",
    "image_url": "https://example.com/palak.jpg"
  }
]
\`\`\``;

  const result = parseBulkCatalogInput(fenced, DEFAULT_CATEGORIES);
  assert.equal(result.format, 'json');
  assert.equal(result.errors.length, 0);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].name_i18n.en, 'Organic Palak Bunch');
  assert.equal(result.items[0].name_i18n.te, 'పాలకూర');
  assert.equal(result.items[0].unit_label, '250 g');
  assert.equal(result.items[0].price_inr, 24);
  assert.equal(result.items[0].mrp_inr, 30);
  assert.equal(result.items[0].thumb_url, 'https://example.com/palak.jpg');
  assert.equal(result.items[0].description, 'Washed leafy spinach bunch');
});

test('parseBulkCatalogInput parses quoted CSV rows and skips restricted non-grocery items', () => {
  const csv = `name,unit,price_inr,mrp_inr,category,description,is_milk
"Country Butter",200 g,110,125,dairy,"Rich cultured butter, lightly salted",false
"Cigarette Pack",1 pack,200,200,staples,"Restricted item",false
"Buffalo Fresh Milk",500 ml,42,46,dairy,"Farm fresh chilled milk",true`;

  const result = parseBulkCatalogInput(csv, DEFAULT_CATEGORIES);
  assert.equal(result.format, 'csv');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].name_i18n.en, 'Country Butter');
  assert.equal(result.items[0].description, 'Rich cultured butter, lightly salted');
  assert.equal(result.items[1].is_milk, true);
  assert.equal(result.errors.length, 1);
});
