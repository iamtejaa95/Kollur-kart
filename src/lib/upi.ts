import type { DoorPayMode, Order, Shop, UpiAppId } from '../types/schema';

export interface UpiAppMeta {
  id: UpiAppId;
  label: string;
  shortLabel: string;
  accentColor: string;
  androidPackage: string;
  iosScheme: string;
}

export const UPI_APPS: UpiAppMeta[] = [
  {
    id: 'gpay',
    label: 'Google Pay',
    shortLabel: 'GPay',
    accentColor: '#1A73E8',
    androidPackage: 'com.google.android.apps.nbu.paisa.user',
    iosScheme: 'tez://upi/pay',
  },
  {
    id: 'phonepe',
    label: 'PhonePe',
    shortLabel: 'PhonePe',
    accentColor: '#5F259F',
    androidPackage: 'com.phonepe.app',
    iosScheme: 'phonepe://pay',
  },
  {
    id: 'paytm',
    label: 'Paytm',
    shortLabel: 'Paytm',
    accentColor: '#00BAF2',
    androidPackage: 'net.one97.paytm',
    iosScheme: 'paytmmp://pay',
  },
  {
    id: 'fampay',
    label: 'FamPay',
    shortLabel: 'FamPay',
    accentColor: '#EA580C',
    androidPackage: 'com.fampay.in',
    iosScheme: 'upi://pay',
  },
  {
    id: 'other',
    label: 'Other UPI App',
    shortLabel: 'Any UPI',
    accentColor: '#1A6342',
    androidPackage: '',
    iosScheme: 'upi://pay',
  },
];

export const UPI_LISTENER_PACKAGES = [
  'com.google.android.apps.nbu.paisa.user',
  'com.phonepe.app',
  'net.one97.paytm',
  'com.fampay.in',
  'in.org.npci.upiapp',
] as const;

export function normalizeDoorPayMode(mode?: string | null): 'cash' | 'upi' {
  if (mode === 'upi' || mode === 'rider_qr') return 'upi';
  return 'cash';
}

export function isUpiDoorMode(mode?: DoorPayMode | string | null): boolean {
  return normalizeDoorPayMode(mode) === 'upi';
}

export function canProceedWithOrder(input: {
  doorPayMode: DoorPayMode | string;
  totalInr: number;
  upiLaunchedAmount: number | null;
  hasUploadedProof?: boolean;
}): boolean {
  if (!isUpiDoorMode(input.doorPayMode)) return true;
  if (input.hasUploadedProof) return true;
  if (input.upiLaunchedAmount === null || !Number.isFinite(input.upiLaunchedAmount)) return false;
  return Math.round(input.upiLaunchedAmount) === Math.round(input.totalInr);
}

export function isValidUpiId(upiId?: string | null): boolean {
  const clean = (upiId || '').trim();
  if (!clean || clean.length < 5 || clean.length > 80) return false;
  return /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(clean);
}

export function resolveShopUpiId(shop?: Partial<Shop> | null): string {
  const candidate = (shop?.upi_id || '').trim();
  if (isValidUpiId(candidate)) return candidate;
  const fallbackSlug = (shop?.id || 'kollurkart').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'kollurkart';
  return `${fallbackSlug}@okicici`;
}

export function resolveShopUpiName(shop?: Partial<Shop> | null): string {
  const custom = (shop?.upi_name || '').trim();
  if (custom) return custom;
  const enName = (shop?.name_i18n?.en || '').trim();
  return enName || 'Kollur Kart Store';
}

export function buildUpiQueryString(params: {
  upiId: string;
  payeeName: string;
  amountInr: number;
  note: string;
  txnRef?: string;
}): string {
  const amount = Math.max(1, Math.round(Number(params.amountInr) || 0) * 100) / 100;
  const search = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.payeeName.trim().slice(0, 50),
    am: amount.toFixed(2),
    cu: 'INR',
    tn: params.note.trim().slice(0, 80),
  });
  if (params.txnRef) {
    search.set('tr', params.txnRef.trim().slice(0, 35));
  }
  return search.toString();
}

export function buildUpiIntentUrl(params: {
  upiId: string;
  payeeName: string;
  amountInr: number;
  note: string;
  txnRef?: string;
}): string {
  return `upi://pay?${buildUpiQueryString(params)}`;
}

export function isAndroidWebViewRuntime(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const win = window as unknown as { Capacitor?: unknown; KollurNative?: unknown };
  const proto = window.location?.protocol || '';
  const host = window.location?.hostname || '';
  const ua = navigator.userAgent || '';
  if (win.Capacitor || win.KollurNative) return true;
  if (proto === 'capacitor:' || proto === 'file:' || proto === 'ionic:') return true;
  if (/;\s*wv\)/i.test(ua)) return true;
  if ((host === 'localhost' || host === '127.0.0.1') && /Android/i.test(ua)) return true;
  return false;
}

export function buildUpiAppIntentUrl(params: {
  appId: UpiAppId;
  upiId: string;
  payeeName: string;
  amountInr: number;
  note: string;
  txnRef?: string;
  isAndroid?: boolean;
  isWebView?: boolean;
}): { primaryUrl: string; fallbackUrl: string; appMeta: UpiAppMeta } {
  const appMeta = UPI_APPS.find((a) => a.id === params.appId) || UPI_APPS[UPI_APPS.length - 1];
  const query = buildUpiQueryString(params);
  const fallbackUrl = `upi://pay?${query}`;

  if (appMeta.id === 'other' || !appMeta.androidPackage) {
    return { primaryUrl: fallbackUrl, fallbackUrl, appMeta };
  }

  if (params.isAndroid) {
    // Stock Android APK WebViews (Capacitor, Cordova, WebIntoApp) commonly throw ERR_UNKNOWN_URL_SCHEME
    // on intent:// links; universal upi://pay?... opens any installed UPI app cleanly.
    if (params.isWebView) {
      return {
        primaryUrl: fallbackUrl,
        fallbackUrl,
        appMeta,
      };
    }
    return {
      primaryUrl: `intent://pay?${query}#Intent;scheme=upi;package=${appMeta.androidPackage};S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`,
      fallbackUrl,
      appMeta,
    };
  }

  const sep = appMeta.iosScheme.includes('?') ? '&' : '?';
  return {
    primaryUrl: `${appMeta.iosScheme}${sep}${query}`,
    fallbackUrl,
    appMeta,
  };
}

export interface ParsedUpiNotification {
  amountInr: number | null;
  orderCode: string | null;
  paymentRef: string | null;
  appDetected: UpiAppId;
  isCreditAlert: boolean;
  isDebitAlert: boolean;
}

/**
 * Parses an incoming UPI payment alert in memory ONLY.
 * Raw notification text is never saved or logged anywhere.
 */
export function parseUpiPaymentNotification(input: {
  text: string;
  title?: string;
  packageName?: string;
}): ParsedUpiNotification {
  const combined = `${input.title || ''} ${input.text || ''}`.trim();
  const lower = combined.toLowerCase();
  const pkg = (input.packageName || '').toLowerCase();

  let appDetected: UpiAppId = 'other';
  if (pkg.includes('paisa') || lower.includes('gpay') || lower.includes('google pay')) {
    appDetected = 'gpay';
  } else if (pkg.includes('phonepe') || lower.includes('phonepe')) {
    appDetected = 'phonepe';
  } else if (pkg.includes('paytm') || lower.includes('paytm')) {
    appDetected = 'paytm';
  } else if (pkg.includes('fampay') || lower.includes('fampay')) {
    appDetected = 'fampay';
  }

  const failedSignal = /\b(failed|declined|unsuccessful|cancelled|canceled|reversed|refunded|pending|requested)\b/i.test(lower);
  const debitOnlySignal =
    (/\b(paid to|sent to|debited|withdrawn|payment to|requested)\b/i.test(lower) ||
      /\b(paid|sent|transferred)\s+(?:rs\.?|inr|₹)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+to\b/i.test(lower)) &&
    !/\b(received|credited|paid you|sent you|has paid)\b/i.test(lower);
  const creditSignal = /\b(received|credited|paid you|sent you|has paid|received rs|received ₹)\b/i.test(lower);
  const isCreditAlert = !failedSignal && (creditSignal || !debitOnlySignal);

  const explicitDebitSignal =
    /\b(you paid|paid to|sent to|debited|payment successful|payment completed|payment done|paid successfully|money sent)\b/i.test(lower) ||
    /\b(paid|sent|transferred)\s+(?:rs\.?|inr|₹)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+to\b/i.test(lower);
  const isDebitAlert = !failedSignal && !creditSignal && explicitDebitSignal;

  let amountInr: number | null = null;
  const amountRegex = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;
  const amountMatch = combined.match(amountRegex);
  if (amountMatch?.[1]) {
    const parsed = Number(amountMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      amountInr = Math.round(parsed);
    }
  }

  let orderCode: string | null = null;
  const kkMatch = combined.match(/\bKK-\d{3,8}\b/i);
  if (kkMatch?.[0]) {
    orderCode = kkMatch[0].toUpperCase();
  } else {
    const orderNumMatch = combined.match(/\bOrder\s*#?\s*(\d{3,8})\b/i);
    if (orderNumMatch?.[1]) {
      orderCode = `KK-${orderNumMatch[1]}`;
    }
  }

  let paymentRef: string | null = null;
  const utrMatch = combined.match(/\b(?:utr|ref(?:erence)?|txn(?:\s*id)?)\s*[:#-]?\s*([A-Z0-9]{6,22})\b/i);
  if (utrMatch?.[1]) {
    paymentRef = utrMatch[1].toUpperCase();
  }

  return {
    amountInr,
    orderCode,
    paymentRef,
    appDetected,
    isCreditAlert,
    isDebitAlert,
  };
}

/**
 * Matches a parsed ephemeral payment alert against pending UPI orders.
 * - direction='credit' (default): Shopkeeper/Admin incoming received alert.
 * - direction='debit': Customer's own outgoing paid alert, strictly scoped to customerId.
 * Prefers exact order_code match; otherwise matches most recent pending UPI order with exact INR total (within 2h window).
 */
export function matchUpiNotificationToOrder(
  orders: Order[],
  parsed: ParsedUpiNotification,
  options?: { shopId?: string | null; customerId?: string | null; direction?: 'credit' | 'debit'; nowMs?: number }
): Order | null {
  const direction = options?.direction || 'credit';
  if (direction === 'credit' && !parsed.isCreditAlert) return null;
  if (direction === 'debit' && !parsed.isDebitAlert) return null;
  const nowMs = options?.nowMs ?? Date.now();

  const normalizeId = (val?: string | null) => (val || '').replace(/\D/g, '');
  const requiredCustomerDigits = options?.customerId ? normalizeId(options.customerId) : '';

  const candidates = orders.filter((order) => {
    if (!isUpiDoorMode(order.door_pay_mode)) return false;
    if (order.payment_status === 'paid') return false;
    if (['cancelled', 'rejected', 'auto_rejected'].includes(order.status)) return false;
    if (options?.shopId && order.shop_id !== options.shopId) return false;
    if (requiredCustomerDigits) {
      const orderCustDigits = normalizeId(order.customer_phone || order.customer_id);
      if (orderCustDigits !== requiredCustomerDigits) return false;
    }
    return true;
  });

  if (candidates.length === 0) return null;

  if (parsed.orderCode) {
    const byCode = candidates.find((o) => o.order_code.toUpperCase() === parsed.orderCode);
    if (byCode) {
      if (parsed.amountInr === null || Math.abs(Math.round(byCode.total_inr) - parsed.amountInr) <= 1) {
        return byCode;
      }
    }
  }

  if (parsed.amountInr === null) return null;

  const recentMatches = candidates
    .filter((o) => {
      const ageMs = nowMs - new Date(o.created_at).getTime();
      const withinWindow = Number.isNaN(ageMs) || (ageMs >= -60_000 && ageMs <= 2 * 3600 * 1000);
      return withinWindow && Math.round(o.total_inr) === parsed.amountInr;
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return recentMatches[0] || null;
}
