import test from 'node:test';
import assert from 'node:assert/strict';
import { sendWhatsAppOtp, verifyOtpLogin } from './api';

test('sendWhatsAppOtp rejects invalid phone numbers', async () => {
  await assert.rejects(
    () => sendWhatsAppOtp('123'),
    /valid 10-digit/
  );
});

test('sendWhatsAppOtp generates valid WhatsApp dispatch result for 10-digit number', async () => {
  const res = await sendWhatsAppOtp('+919876543210');
  assert.equal(res.success, true);
  assert.equal(res.phone_e164, '+919876543210');
  assert.ok(res.message.includes('Verification code'));
  assert.ok(res.whatsapp_url?.includes('whatsapp.com'));
});

test('verifyOtpLogin strictly rejects invalid 4-digit code', async () => {
  // First dispatch OTP
  await sendWhatsAppOtp('+919876543210');

  // Attempt login with wrong code
  await assert.rejects(
    () => verifyOtpLogin('+919876543210', '0000'),
    /Incorrect verification code/
  );

  // Removed legacy demo codes must also be rejected
  await assert.rejects(
    () => verifyOtpLogin('+919876543210', '7730'),
    /Incorrect verification code/
  );
  await assert.rejects(
    () => verifyOtpLogin('+919876543210', '1234'),
    /Incorrect verification code/
  );
});

test('verifyOtpLogin strictly rejects non-4-digit codes', async () => {
  await assert.rejects(
    () => verifyOtpLogin('+919876543210', '12'),
    /4-digit/
  );
  await assert.rejects(
    () => verifyOtpLogin('+919876543210', '12345'),
    /4-digit/
  );
});

test('verifyOtpLogin accepts dispatched verification code and returns authenticated session', async () => {
  const sent = await sendWhatsAppOtp('+919876543210');
  assert.ok(sent.offline_code && /^\d{4}$/.test(sent.offline_code));
  const session = await verifyOtpLogin('+919876543210', sent.offline_code);
  assert.equal(session.status, 'authenticated');
  assert.equal(session.phone_e164, '+919876543210');
  assert.ok(session.token.length > 10);
});
