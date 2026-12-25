import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  formatIndianSmsDigits,
  getSmsProviderName,
  toE164Phone,
  verifyNeonWebhookSignature,
} from './sms';

test('formatIndianSmsDigits and toE164Phone normalize 10-digit Indian numbers', () => {
  assert.equal(formatIndianSmsDigits('9876543210'), '919876543210');
  assert.equal(formatIndianSmsDigits('+91 98765 43210'), '919876543210');
  assert.equal(toE164Phone('9876543210'), '+919876543210');
});

test('getSmsProviderName detects Twilio, MSG91, Fast2Factor, or null', () => {
  const saved = { ...process.env };
  try {
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    delete process.env.MSG91_AUTH_KEY;
    delete process.env.MSG91_TEMPLATE_ID;
    delete process.env.FAST2FACTOR_API_KEY;
    assert.equal(getSmsProviderName(), null);

    process.env.FAST2FACTOR_API_KEY = 'demo-key';
    assert.equal(getSmsProviderName(), 'fast2factor');

    process.env.MSG91_AUTH_KEY = 'auth';
    process.env.MSG91_TEMPLATE_ID = 'tpl';
    assert.equal(getSmsProviderName(), 'msg91');

    process.env.TWILIO_ACCOUNT_SID = 'AC123';
    process.env.TWILIO_AUTH_TOKEN = 'tok';
    process.env.TWILIO_FROM_NUMBER = '+15551234567';
    assert.equal(getSmsProviderName(), 'twilio');
  } finally {
    process.env = saved;
  }
});

test('verifyNeonWebhookSignature validates HMAC-SHA256 and shared secret header', () => {
  const secret = 'neon-webhook-secret';
  const rawBody = JSON.stringify({ type: 'send.otp', data: { phone_number: '+919876543210', code: '4321' } });
  const validSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(verifyNeonWebhookSignature({ rawBody, secret, signatureHeader: validSig }), true);
  assert.equal(verifyNeonWebhookSignature({ rawBody, secret, signatureHeader: `sha256=${validSig}` }), true);
  assert.equal(verifyNeonWebhookSignature({ rawBody, secret, signatureHeader: 'deadbeef' }), false);
  assert.equal(verifyNeonWebhookSignature({ rawBody, secret, secretHeader: secret }), true);
  assert.equal(verifyNeonWebhookSignature({ rawBody, secret, secretHeader: 'wrong' }), false);
  assert.equal(verifyNeonWebhookSignature({ rawBody, secret: '', secretHeader: '' }), false);
});
