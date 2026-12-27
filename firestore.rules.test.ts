import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8')
) as {
  entities: Record<string, { required?: string[]; properties: Record<string, { maxLength?: number }> }>;
  firestore: Record<string, unknown>;
};

const rulesPath = fs.existsSync(path.resolve(process.cwd(), 'firestore.rules'))
  ? path.resolve(process.cwd(), 'firestore.rules')
  : path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf-8');

test('Dirty Dozen & Eight Pillars structural audit on Firestore rules', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /request\.auth\.token\.email == 'lharshini69@gmail\.com'/);
  assert.match(rulesText, /isValidId\(/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesText, /existsAfter\(/);
  assert.match(rulesText, /request\.time/);

  // Ensure every collection path in firebase-blueprint.json has an explicit match block
  const expectedMatches = [
    '/users/{userId}',
    '/private/{profileId}',
    '/admins/{userId}',
    '/shops/{shopId}',
    '/products/{productId}',
    '/orders/{orderId}',
    '/items/{itemId}',
    '/milk_subscriptions/{subId}',
    '/platform_config/{configId}',
  ];
  for (const segment of expectedMatches) {
    assert.ok(rulesText.includes(segment), `Missing match block for ${segment}`);
  }

  // Ensure Dirty Dozen schema constraints from blueprint exist in rules
  assert.ok((blueprint.entities.ProductRecord.properties.thumb_url.maxLength ?? 0) === 512);
  assert.ok(rulesText.includes('data.thumb_url.size() <= 512'));
  assert.ok(rulesText.includes("incoming().role == 'customer' || isAdmin()"));
  assert.ok(rulesText.includes("!(existing().status in ['delivered', 'cancelled', 'rejected', 'auto_rejected']) || isAdmin()"));
  assert.ok(Boolean(blueprint.entities.ProductRecord.properties.discount_active));
  assert.ok(rulesText.includes('discount_active'));
  assert.ok(rulesText.includes('(data.mrp_inr - data.price_inr) * 100 <= data.mrp_inr * 60'));
});
