import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildFast2SmsFallbackPayload,
  buildFast2SmsPayload,
  buildPrismSwiftFields,
  formatIndianSmsDigits,
  getConfiguredSmsProviders,
  getSmsProviderName,
  toE164Phone,
  verifyNeonWebhookSignature,
} from './sms';

test('formatIndianSmsDigits and toE164Phone normalize 10-digit Indian numbers', () => {
  assert.equal(formatIndianSmsDigits('9876543210'), '919876543210');
  assert.equal(formatIndianSmsDigits('+91 98765 43210'), '919876543210');
  assert.equal(toE164Phone('9876543210'), '+919876543210');
});

test('getSmsProviderName and getConfiguredSmsProviders detect Twilio, MSG91, Fast2SMS, Prism Swift, Better Auth, Fast2Factor, or null', () => {
  const saved = { ...process.env };
  try {
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    delete process.env.MSG91_AUTH_KEY;
    delete process.env.MSG91_TEMPLATE_ID;
    delete process.env.FAST2SMS_API_KEY;
    delete process.env.FAST2FACTOR_API_KEY;
    delete process.env.PRISMSWIFT_TOKEN;
    delete process.env.BETTER_AUTH_API_KEY;
    delete process.env.BETTER_AUTH_SMS_ENABLED;
    delete process.env.SMS_PRIMARY_PROVIDER;
    assert.equal(getSmsProviderName(), null);
    assert.deepEqual(getConfiguredSmsProviders(), []);

    process.env.BETTER_AUTH_API_KEY = 'demo-ba';
    assert.equal(getSmsProviderName(), 'betterauth');
    assert.deepEqual(getConfiguredSmsProviders(), ['betterauth']);

    process.env.FAST2FACTOR_API_KEY = 'demo-f2f';
    assert.equal(getSmsProviderName(), 'fast2factor');

    process.env.PRISMSWIFT_TOKEN = 'demo-ps';
    assert.equal(getSmsProviderName(), 'prismswift');
    assert.deepEqual(getConfiguredSmsProviders(), ['prismswift', 'betterauth', 'fast2factor']);

    process.env.FAST2SMS_API_KEY = 'demo-f2s';
    assert.equal(getSmsProviderName(), 'fast2sms');
    assert.deepEqual(getConfiguredSmsProviders(), ['prismswift', 'fast2sms', 'betterauth', 'fast2factor']);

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

test('buildPrismSwiftFields formats token, otp, and E.164 tonumber cleanly', () => {
  assert.deepEqual(
    buildPrismSwiftFields({
      token: ' sample-token ',
      otpCode: ' 4321 ',
      toNumberE164: '9876543210',
    }),
    {
      token: 'sample-token',
      otp: '4321',
      tonumber: '+919876543210',
    }
  );
});

test('buildFast2SmsPayload supports Quick SMS, OTP route, DLT route, and bidirectional fallback', () => {
  const quickPayload = buildFast2SmsPayload({
    last10: '9876543210',
    otpCode: '4321',
    messageText: '4321 is your Kollur Kart verification code.',
  });
  assert.deepEqual(quickPayload, {
    route: 'q',
    message: '4321 is your Kollur Kart verification code.',
    language: 'english',
    flash: 0,
    numbers: '9876543210',
  });

  const otpPayload = buildFast2SmsPayload({
    last10: '9876543210',
    otpCode: '4321',
    messageText: 'ignored',
    route: 'otp',
  });
  assert.deepEqual(otpPayload, {
    route: 'otp',
    variables_values: '4321',
    numbers: '9876543210',
  });

  assert.deepEqual(
    buildFast2SmsFallbackPayload(quickPayload, {
      last10: '9876543210',
      otpCode: '4321',
      messageText: '4321 is your Kollur Kart verification code.',
    }),
    otpPayload
  );

  assert.deepEqual(
    buildFast2SmsFallbackPayload(otpPayload, {
      last10: '9876543210',
      otpCode: '4321',
      messageText: '4321 is your Kollur Kart verification code.',
    }),
    quickPayload
  );

  assert.deepEqual(
    buildFast2SmsPayload({
      last10: '9876543210',
      otpCode: '4321',
      messageText: 'ignored',
      senderId: 'KLKART',
      templateId: '123456',
    }),
    {
      route: 'dlt',
      sender_id: 'KLKART',
      message: '123456',
      variables_values: '4321',
      numbers: '9876543210',
    }
  );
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
