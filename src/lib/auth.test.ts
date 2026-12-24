import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adminSaveAllowlist,
  fetchAppState,
  placeOrderAtomic,
  refreshSessionToken,
  sendWhatsAppOtp,
  updateOrderStatus,
  uploadOrderPaymentProof,
  verifyOtpLogin,
} from './api';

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

test('verifyOtpLogin accepts dispatched verification code and returns 90-day refresh session', async () => {
  const sent = await sendWhatsAppOtp('+919876543210');
  assert.ok(sent.offline_code && /^\d{4}$/.test(sent.offline_code));
  const session = await verifyOtpLogin('+919876543210', sent.offline_code);
  assert.equal(session.status, 'authenticated');
  assert.equal(session.phone_e164, '+919876543210');
  assert.ok(session.token.length > 10);
  assert.ok(session.refresh_token && session.refresh_token.startsWith('kk_rt_'));
  assert.ok(session.refresh_expires_at && session.refresh_expires_at > Date.now() + 80 * 24 * 3600 * 1000);

  const refreshed = await refreshSessionToken(session.refresh_token!);
  assert.equal(refreshed.status, 'authenticated');
  assert.equal(refreshed.phone_e164, '+919876543210');
});

test('adminSaveAllowlist creates dedicated rider profile without overwriting Imran', async () => {
  const res = await adminSaveAllowlist({
    phone_e164: '+918844662890',
    role: 'delivery',
    label: 'Uday',
    login_code: '5546',
    is_active: true,
  });
  assert.equal(res.entry.role, 'delivery');
  assert.equal(res.entry.label, 'Uday');
  assert.ok(res.entry.rider_id && res.entry.rider_id !== 'rider-imran-01');
  const state = await fetchAppState();
  const createdRider = state.riders.find((r) => r.id === res.entry.rider_id);
  assert.ok(createdRider);
  assert.equal(createdRider.name, 'Uday');

  // Newly saved rider can immediately sign in via assigned code 5546
  const partnerLogin = await sendWhatsAppOtp('5546');
  assert.equal(partnerLogin.is_staff_code_login, true);
  assert.equal(partnerLogin.status, 'authenticated');
  assert.equal(partnerLogin.role, 'delivery');
  assert.equal(partnerLogin.rider_id, res.entry.rider_id);
});

test('9963 routes straight to Admin Security PIN without exposing owner phone', async () => {
  const res = await sendWhatsAppOtp('9963');
  assert.equal(res.success, true);
  assert.equal(res.is_admin_shortcut, true);
  assert.equal(res.phone_e164, 'Admin Shortcut');
});

test('shopkeeper and rider assigned login codes authenticate directly with 90-day refresh token', async () => {
  const shopRes = await sendWhatsAppOtp('shop1');
  assert.equal(shopRes.is_staff_code_login, true);
  assert.equal(shopRes.status, 'authenticated');
  assert.equal(shopRes.role, 'shop');
  assert.ok(shopRes.token && shopRes.refresh_token?.startsWith('kk_rt_'));

  const riderRes = await sendWhatsAppOtp('rider1');
  assert.equal(riderRes.is_staff_code_login, true);
  assert.equal(riderRes.status, 'authenticated');
  assert.equal(riderRes.role, 'delivery');
  assert.ok(riderRes.token && riderRes.refresh_token?.startsWith('kk_rt_'));
});

test('mobile number OTP authenticates strictly as customer even for admin phone number', async () => {
  const sent = await sendWhatsAppOtp('+919030197951');
  assert.equal(sent.is_admin_shortcut, undefined);
  assert.equal(sent.resolved_role, 'customer');
  assert.ok(sent.offline_code);
  const session = await verifyOtpLogin('+919030197951', sent.offline_code!);
  assert.equal(session.status, 'authenticated');
  assert.equal(session.role, 'customer');
  assert.equal(session.shop_id, null);
  assert.equal(session.rider_id, null);
});

test('payment proof screenshot is automatically deleted once order reaches delivered or cancelled', async () => {
  const state = await fetchAppState();
  const shop = state.shops[0];
  const prod = state.products.find((p) => p.shop_id === shop.id && p.in_stock)!;

  const placed = await placeOrderAtomic({
    idempotency_key: `proof-cleanup-${Date.now()}`,
    customer_id: '+919876543210',
    customer_name: 'Test Resident',
    customer_phone: '+919876543210',
    complex_id: 1,
    block_tower: 'Block 4',
    flat_no: '101',
    is_inside_kolluru_2bhk: true,
    shop_id: shop.id,
    items: [{ product_id: prod.id, qty: 1 }],
    door_pay_mode: 'upi',
    upi_app: 'gpay',
    booked_note_inr: null,
  });

  const withProof = await uploadOrderPaymentProof(placed.order.id, 'data:image/webp;base64,AAAA', 'gpay');
  assert.ok(withProof.order.payment_screenshot_url);

  const completed = await updateOrderStatus(placed.order.id, 'delivered', 'Delivered test', {
    delivery_pin: placed.order.delivery_pin,
  });
  assert.equal(completed.order.status, 'delivered');
  assert.equal(completed.order.payment_screenshot_url, undefined);
  assert.equal(completed.order.payment_screenshot_at, undefined);
});
