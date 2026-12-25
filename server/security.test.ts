import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CircuitBreaker,
  LatencyTracker,
  RateLimiter,
  TtlCache,
  decryptText,
  encryptText,
  hashSecretCode,
  verifySecretCode,
} from './security';

test('hashSecretCode and verifySecretCode use salted scrypt hashing', () => {
  const hashA = hashSecretCode('r5546');
  const hashB = hashSecretCode('r5546');
  assert.notEqual(hashA, hashB, 'Same secret must produce unique salted hashes');
  assert.equal(verifySecretCode('r5546', hashA), true);
  assert.equal(verifySecretCode('R5546', hashA), false);
  assert.equal(verifySecretCode('wrong', hashA), false);
  assert.equal(verifySecretCode('r5546', 'malformed'), false);
});

test('encryptText and decryptText round-trip AES-256-GCM payloads', () => {
  const masterSecret = 'test-master-secret-key';
  const secret = 's9081';
  const cipher = encryptText(secret, masterSecret);
  assert.ok(cipher.startsWith('v1.'));
  assert.equal(cipher.includes(secret), false);
  assert.equal(decryptText(cipher, masterSecret), secret);
  assert.equal(decryptText(cipher, 'wrong-secret'), undefined);
  assert.equal(decryptText('not-encrypted', masterSecret), undefined);
});

test('TtlCache caches values, respects TTL, and supports invalidation', async () => {
  const cache = new TtlCache<{ ok: boolean } | number>(40);
  cache.set({ ok: true });
  assert.deepEqual(cache.get(), { ok: true });
  cache.invalidate();
  assert.equal(cache.get(), null);

  cache.set(42);
  assert.equal(cache.get(), 42);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(cache.get(), null);
});

test('RateLimiter allows up to max hits and blocks overflow', () => {
  const limiter = new RateLimiter(2, 5000);
  assert.equal(limiter.allow('ip1').allowed, true);
  assert.equal(limiter.allow('ip1').allowed, true);
  const blocked = limiter.allow('ip1');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(limiter.allow('ip2').allowed, true);
});

test('LatencyTracker calculates p50 and p95 percentiles accurately', () => {
  const tracker = new LatencyTracker(100);
  for (let i = 1; i <= 100; i += 1) {
    tracker.record(i);
  }
  const snap = tracker.stats();
  assert.equal(snap.count, 100);
  assert.equal(snap.p50_ms, 51);
  assert.equal(snap.p95_ms, 96);
});

test('CircuitBreaker opens after threshold failures and resets on success', () => {
  const breaker = new CircuitBreaker(2, 50);
  assert.equal(breaker.isOpen(), false);
  breaker.recordFailure();
  assert.equal(breaker.isOpen(), false);
  breaker.recordFailure();
  assert.equal(breaker.isOpen(), true);
  breaker.recordSuccess();
  assert.equal(breaker.isOpen(), false);
});
