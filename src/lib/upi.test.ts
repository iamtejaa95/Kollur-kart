import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpiAppIntentUrl,
  buildUpiIntentUrl,
  canProceedWithOrder,
  isValidUpiId,
  matchUpiNotificationToOrder,
  normalizeDoorPayMode,
  parseUpiPaymentNotification,
} from './upi';
import type { Order } from '../types/schema';

function makeOrder(partial: Partial<Order>): Order {
  return {
    id: 'ord-1',
    order_code: 'KK-1042',
    idempotency_key: 'k-1',
    customer_id: 'c-1',
    customer_name: 'Aarav',
    customer_phone: '+919848000001',
    complex_id: 1,
    block_tower: 'A',
    flat_no: '402',
    shop_id: 'shop-c1-fresh',
    rider_id: null,
    status: 'placed',
    subtotal_inr: 250,
    delivery_fee_inr: 0,
    surcharge_inr: 0,
    total_inr: 250,
    door_pay_mode: 'upi',
    payment_status: 'pending',
    booked_note_inr: null,
    rider_no_change_qr_requested: false,
    accept_deadline_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    items: [],
    events: [],
    ...partial,
  };
}

test('validates UPI IDs strictly', () => {
  assert.equal(isValidUpiId('srisai@okicici'), true);
  assert.equal(isValidUpiId('ramesh.kirana-1@ybl'), true);
  assert.equal(isValidUpiId('invalidupi'), false);
  assert.equal(isValidUpiId('@ybl'), false);
  assert.equal(isValidUpiId('a@b'), false);
});

test('normalizes legacy rider_qr mode cleanly to upi', () => {
  assert.equal(normalizeDoorPayMode('rider_qr'), 'upi');
  assert.equal(normalizeDoorPayMode('upi'), 'upi');
  assert.equal(normalizeDoorPayMode('cash'), 'cash');
});

test('builds standard and app-specific UPI payment URLs', () => {
  const generic = buildUpiIntentUrl({
    upiId: 'srisai@okicici',
    payeeName: 'Sri Sai Fresh Mart',
    amountInr: 250,
    note: 'Order KK-1042',
  });
  assert.match(generic, /^upi:\/\/pay\?/);
  assert.match(generic, /pa=srisai%40okicici/);
  assert.match(generic, /am=250\.00/);
  assert.match(generic, /cu=INR/);

  const gpayAndroid = buildUpiAppIntentUrl({
    appId: 'gpay',
    upiId: 'srisai@okicici',
    payeeName: 'Sri Sai Fresh Mart',
    amountInr: 250,
    note: 'KK-1042',
    isAndroid: true,
  });
  assert.match(gpayAndroid.primaryUrl, /^intent:\/\/pay\?/);
  assert.match(gpayAndroid.primaryUrl, /package=com\.google\.android\.apps\.nbu\.paisa\.user/);

  const gpayApkWebView = buildUpiAppIntentUrl({
    appId: 'gpay',
    upiId: 'srisai@okicici',
    payeeName: 'Sri Sai Fresh Mart',
    amountInr: 250,
    note: 'KK-1042',
    isAndroid: true,
    isWebView: true,
  });
  assert.match(gpayApkWebView.primaryUrl, /^upi:\/\/pay\?/);

  const phonepeIos = buildUpiAppIntentUrl({
    appId: 'phonepe',
    upiId: 'srisai@okicici',
    payeeName: 'Sri Sai Fresh Mart',
    amountInr: 250,
    note: 'KK-1042',
    isAndroid: false,
  });
  assert.match(phonepeIos.primaryUrl, /^phonepe:\/\/pay\?/);
});

test('parses incoming GPay/PhonePe payment notification in memory and matches pending order', () => {
  const parsed = parseUpiPaymentNotification({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Google Pay',
    text: 'Aarav paid you ₹250.00 for KK-1042 Ref: 432198765432',
  });
  assert.equal(parsed.isCreditAlert, true);
  assert.equal(parsed.amountInr, 250);
  assert.equal(parsed.orderCode, 'KK-1042');
  assert.equal(parsed.paymentRef, '432198765432');
  assert.equal(parsed.appDetected, 'gpay');

  const orders = [
    makeOrder({ id: 'ord-cash', order_code: 'KK-1041', door_pay_mode: 'cash', total_inr: 250 }),
    makeOrder({ id: 'ord-upi', order_code: 'KK-1042', door_pay_mode: 'upi', total_inr: 250 }),
  ];

  const matched = matchUpiNotificationToOrder(orders, parsed);
  assert.equal(matched?.id, 'ord-upi');
});

test('ignores outgoing debit alerts and already paid orders', () => {
  const debitAlert = parseUpiPaymentNotification({
    packageName: 'com.phonepe.app',
    text: 'Paid ₹250 to Ramesh Kirana via PhonePe',
  });
  assert.equal(debitAlert.isCreditAlert, false);
  assert.equal(debitAlert.isDebitAlert, true);

  const paidOrder = makeOrder({ payment_status: 'paid' });
  assert.equal(matchUpiNotificationToOrder([paidOrder], debitAlert), null);
});

test('matches customer outgoing UPI payment alert only for their own pending order', () => {
  const debitAlert = parseUpiPaymentNotification({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Google Pay',
    text: 'You paid ₹315 to Annapurna Kirana · KK-1055 Ref 99887766',
  });
  assert.equal(debitAlert.isDebitAlert, true);
  assert.equal(debitAlert.isCreditAlert, false);
  assert.equal(debitAlert.amountInr, 315);
  assert.equal(debitAlert.orderCode, 'KK-1055');

  const ownOrder = makeOrder({
    id: 'ord-own',
    order_code: 'KK-1055',
    customer_phone: '+919848000001',
    door_pay_mode: 'upi',
    total_inr: 315,
  });
  const otherOrder = makeOrder({
    id: 'ord-other',
    order_code: 'KK-1055',
    customer_phone: '+919848099999',
    door_pay_mode: 'upi',
    total_inr: 315,
  });

  // Other customer cannot match ownOrder
  assert.equal(
    matchUpiNotificationToOrder([ownOrder], debitAlert, {
      direction: 'debit',
      customerId: '+919848099999',
    }),
    null
  );

  // Owning customer matches strictly their own pending order
  assert.equal(
    matchUpiNotificationToOrder([otherOrder, ownOrder], debitAlert, {
      direction: 'debit',
      customerId: '+919848000001',
    })?.id,
    'ord-own'
  );
});

test('rejects failed or declined UPI payment alerts for both directions', () => {
  const failedAlert = parseUpiPaymentNotification({
    packageName: 'com.phonepe.app',
    text: 'Payment of ₹315 to Annapurna Kirana failed. Amount not debited.',
  });
  assert.equal(failedAlert.isDebitAlert, false);
  assert.equal(failedAlert.isCreditAlert, false);
});

test('gates Proceed to Order for online UPI orders while leaving COD unlocked', () => {
  assert.equal(
    canProceedWithOrder({ doorPayMode: 'cash', totalInr: 250, upiLaunchedAmount: null }),
    true
  );
  assert.equal(
    canProceedWithOrder({ doorPayMode: 'upi', totalInr: 250, upiLaunchedAmount: null }),
    false
  );
  assert.equal(
    canProceedWithOrder({ doorPayMode: 'upi', totalInr: 250, upiLaunchedAmount: 250 }),
    true
  );
  assert.equal(
    canProceedWithOrder({ doorPayMode: 'upi', totalInr: 200, upiLaunchedAmount: 250 }),
    false
  );
  assert.equal(
    canProceedWithOrder({ doorPayMode: 'upi', totalInr: 200, upiLaunchedAmount: null, hasUploadedProof: true }),
    true
  );
});
