import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InFlightDeduper,
  buildSecurityHeaders,
  hasSuspiciousPathOrQuery,
  isBlockedProbePath,
  maskSensitiveForLog,
  verifyImageMagicBytes,
} from './securityGuards.ts';

test('isBlockedProbePath blocks common bot scanner probes and allows real app routes', () => {
  assert.equal(isBlockedProbePath('/.env'), true);
  assert.equal(isBlockedProbePath('/.env.production'), true);
  assert.equal(isBlockedProbePath('/.git/config'), true);
  assert.equal(isBlockedProbePath('/wp-login.php'), true);
  assert.equal(isBlockedProbePath('/phpmyadmin/index.php'), true);
  assert.equal(isBlockedProbePath('/%2eenv'), true);

  assert.equal(isBlockedProbePath('/'), false);
  assert.equal(isBlockedProbePath('/api/state'), false);
  assert.equal(isBlockedProbePath('/api/health'), false);
  assert.equal(isBlockedProbePath('/assets/index.js'), false);
});

test('hasSuspiciousPathOrQuery detects traversal, null bytes, and script injection', () => {
  assert.equal(hasSuspiciousPathOrQuery('/api/../../etc/passwd'), true);
  assert.equal(hasSuspiciousPathOrQuery('/api/orders/..%2f..%2fetc/passwd'), true);
  assert.equal(hasSuspiciousPathOrQuery('/api/items%2e%2e%2fsecret'), true);
  assert.equal(hasSuspiciousPathOrQuery('/api/test%00.png'), true);
  assert.equal(hasSuspiciousPathOrQuery('/search?q=<script>alert(1)</script>'), true);

  assert.equal(hasSuspiciousPathOrQuery('/api/orders?limit=20&offset=0'), false);
});

test('buildSecurityHeaders emits CSP/HSTS in production without blocking iframe preview', () => {
  const prod = buildSecurityHeaders({ isProd: true, isHttps: true });
  assert.equal(prod['X-Content-Type-Options'], 'nosniff');
  assert.equal(prod['X-XSS-Protection'], '0');
  assert.ok(prod['Strict-Transport-Security']?.includes('max-age=31536000'));
  assert.ok(prod['Content-Security-Policy']?.includes("object-src 'none'"));
  assert.equal(prod['X-Frame-Options'], undefined);

  const dev = buildSecurityHeaders({ isProd: false, isHttps: false });
  assert.equal(dev['Content-Security-Policy'], undefined);
  assert.equal(dev['Strict-Transport-Security'], undefined);
});

test('maskSensitiveForLog redacts secrets, OTPs, tokens, and postgres passwords', () => {
  const safe = maskSensitiveForLog({
    event: 'login',
    password: 'super-secret-value',
    otp: '4821',
    nested: { api_key: 'sk-1234', ok: true },
    db: 'postgresql://postgres.abc:example%40pass@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
  });
  assert.equal(safe.event, 'login');
  assert.equal(safe.password, '[REDACTED]');
  assert.equal(safe.otp, '[REDACTED]');
  assert.equal((safe.nested as Record<string, unknown>).api_key, '[REDACTED]');
  assert.equal((safe.nested as Record<string, unknown>).ok, true);
  assert.equal(
    safe.db,
    'postgresql://postgres.abc:[REDACTED]@aws-0-eu-west-1.pooler.supabase.com:6543/postgres'
  );
});

test('verifyImageMagicBytes validates PNG, JPEG, and WebP signatures and rejects spoofed text', () => {
  const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]).toString('base64');
  const jpgB64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, 0, 0]).toString('base64');
  const webpB64 = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 \x18\x00\x00\x00', 'binary').toString('base64');
  const fakeHtmlB64 = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');

  assert.equal(verifyImageMagicBytes(pngB64, 'png'), true);
  assert.equal(verifyImageMagicBytes(jpgB64, 'jpeg'), true);
  assert.equal(verifyImageMagicBytes(webpB64, 'webp'), true);
  assert.equal(verifyImageMagicBytes(fakeHtmlB64, 'png'), false);
  assert.equal(verifyImageMagicBytes(pngB64, 'jpeg'), false);
});

test('InFlightDeduper runs concurrent calls once and clears on completion', async () => {
  const deduper = new InFlightDeduper();
  let calls = 0;
  const task = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return 'ok-value';
  };
  const [a, b, c] = await Promise.all([
    deduper.run('state', task),
    deduper.run('state', task),
    deduper.run('state', task),
  ]);
  assert.equal(a, 'ok-value');
  assert.equal(b, 'ok-value');
  assert.equal(c, 'ok-value');
  assert.equal(calls, 1);
  assert.equal(deduper.size(), 0);
});

test('InFlightDeduper delete and clear allow a fresh retry call to start immediately', async () => {
  const deduper = new InFlightDeduper();
  let calls = 0;
  let resolveFirst!: (val: string) => void;
  const first = deduper.run('app_state', () => {
    calls += 1;
    return new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
  });
  assert.equal(deduper.size(), 1);
  deduper.delete('app_state');
  assert.equal(deduper.size(), 0);
  const second = await deduper.run('app_state', async () => {
    calls += 1;
    return 'fresh';
  });
  assert.equal(second, 'fresh');
  assert.equal(calls, 2);
  resolveFirst('stale');
  assert.equal(await first, 'stale');
  assert.equal(deduper.size(), 0);

  deduper.run('a', () => new Promise<string>(() => {}));
  deduper.run('b', () => new Promise<string>(() => {}));
  assert.equal(deduper.size(), 2);
  deduper.clear();
  assert.equal(deduper.size(), 0);
});
