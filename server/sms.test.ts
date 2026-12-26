import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildFast2SmsFallbackPayload,
  buildFast2SmsPayload,
  buildFast2SmsWhatsAppRequest,
  buildPrismSwiftFields,
  formatIndianSmsDigits,
  getConfiguredSmsProviders,
  getFast2SmsWhatsAppMode,
  getSmsProviderName,
  isFast2SmsWhatsAppConfigured,
  toE164Phone,
  verifyNeonWebhookSignature,
} from './sms';

test('formatIndianSmsDigits and toE164Phone normalize 10-digit Indian numbers', () => {
  assert.equal(formatIndianSmsDigits('9876543210'), '919876543210');
  assert.equal(formatIndianSmsDigits('+91 98765 43210'), '919876543210');
  assert.equal(toE164Phone('9876543210'), '+919876543210');
});

test('getSmsProviderName and getConfiguredSmsProviders use Fast2SMS strictly for SMS only', () => {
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

    // Other unconnected/unused SMS gateways do not activate SMS dispatch
    process.env.BETTER_AUTH_API_KEY = 'demo-ba';
    process.env.PRISMSWIFT_TOKEN = 'demo-ps';
    process.env.TWILIO_ACCOUNT_SID = 'AC123';
    assert.equal(getSmsProviderName(), null);
    assert.deepEqual(getConfiguredSmsProviders(), []);

    // Fast2SMS key activates SMS dispatch strictly with 'fast2sms' only
    process.env.FAST2SMS_API_KEY = 'demo-f2s';
    assert.equal(getSmsProviderName(), 'fast2sms');
    assert.deepEqual(getConfiguredSmsProviders(), ['fast2sms']);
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

test('Fast2SMS WhatsApp config detection and request builders support template and smart_otp modes', () => {
  const saved = { ...process.env };
  try {
    delete process.env.FAST2SMS_API_KEY;
    delete process.env.FAST2SMS_WA_MESSAGE_ID;
    delete process.env.FAST2SMS_WA_PHONE_NUMBER_ID;
    delete process.env.FAST2SMS_SMART_OTP_ID;
    assert.equal(isFast2SmsWhatsAppConfigured(), false);
    assert.equal(getFast2SmsWhatsAppMode(), null);

    process.env.FAST2SMS_API_KEY = 'f2s-test-key';
    assert.equal(isFast2SmsWhatsAppConfigured(), false);

    process.env.FAST2SMS_SMART_OTP_ID = 'SMART12345';
    assert.equal(isFast2SmsWhatsAppConfigured(), true);
    assert.equal(getFast2SmsWhatsAppMode(), 'smart_otp');

    process.env.FAST2SMS_WA_MESSAGE_ID = '9876';
    process.env.FAST2SMS_WA_PHONE_NUMBER_ID = '1122334455';
    assert.equal(getFast2SmsWhatsAppMode(), 'template');
  } finally {
    process.env = saved;
  }

  assert.deepEqual(
    buildFast2SmsWhatsAppRequest({
      apiKey: 'f2s-test-key',
      last10: '+91 98765 43210',
      otpCode: '4321',
      waMessageId: '9876',
      waPhoneNumberId: '1122334455',
    }),
    {
      mode: 'template',
      url: 'https://www.fast2sms.com/dev/whatsapp',
      method: 'POST',
      headers: {
        Authorization: 'f2s-test-key',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: {
        message_id: '9876',
        phone_number_id: '1122334455',
        numbers: '9876543210',
        variables_values: '4321',
      },
    }
  );

  assert.deepEqual(
    buildFast2SmsWhatsAppRequest({
      apiKey: 'f2s-test-key',
      last10: '9876543210',
      otpCode: '4321',
      smartOtpId: 'SMART12345',
    }),
    {
      mode: 'smart_otp',
      url: 'https://www.fast2sms.com/dev/otp/send',
      method: 'POST',
      headers: {
        Authorization: 'f2s-test-key',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: {
        mobile: '9876543210',
        otp_id: 'SMART12345',
        otp: '4321',
        otp_length: 4,
        variables_values: '4321',
      },
    }
  );

  assert.equal(
    buildFast2SmsWhatsAppRequest({
      apiKey: 'f2s-test-key',
      last10: '12345',
      otpCode: '4321',
      smartOtpId: 'SMART12345',
    }),
    null
  );
});

