import { createSeedState } from '../data/seed';
import {
  DEFAULT_CONFIG,
  DEFAULT_COUPONS,
  calculateEnhancedBill,
  generateDeliveryPin,
  normalizeCategories,
  recalculateOrderTotalAfterOOS,
  slugifyCategoryId,
  validateKolluruAddress,
} from './economics';
import {
  type ExportFormat,
  generateExportContent,
  getExportMeta,
  triggerFileDownload,
} from './export';
import {
  calculateMilkSubscriptionQuote,
  clampSubscriptionMonths,
} from './subscriptions';
import { ensurePointInsideComplex } from './mapCoords';
import { InFlightDeduper } from './securityGuards';
import { applyOrderStockDeduction, resolveStockFromQty } from './stock';
import { validateProductDiscount } from './discount';
import {
  saveCategoriesToSupabase,
  saveOrderToSupabase,
  saveProductToSupabase,
  saveProfileToSupabase,
} from './supabase';
import {
  isValidUpiId,
  matchUpiNotificationToOrder,
  normalizeDoorPayMode,
  parseUpiPaymentNotification,
} from './upi';
import type {
  AppStatePayload,
  ComplexId,
  DeliverySlot,
  DoorPayMode,
  Language,
  MilkSubscription,
  Order,
  OrderStatus,
  PlatformConfig,
  PortalRole,
  SavedUserProfile,
  SettlementStatus,
  Shop,
  ShopProduct,
  StaffAllowlistEntry,
  UpiAppId,
} from '../types/schema';

export const DEFAULT_LIVE_API_BASE = 'https://kollur-kart.onrender.com';

export function sanitizeLiveApiBase(rawBase: string, isBrowserRuntime: boolean): string {
  const trimmed = rawBase.trim().replace(/\/+$/, '');
  const pointsToLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(
    trimmed
  );
  if (trimmed && !pointsToLocalhost) return trimmed;
  return isBrowserRuntime ? DEFAULT_LIVE_API_BASE : '';
}

const rawEnvApiBase = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || ''
).trim();

const API_BASE = sanitizeLiveApiBase(rawEnvApiBase, typeof window !== 'undefined');

export function getApiBaseUrl(): string {
  return API_BASE;
}

const OFFLINE_STATE_KEY = 'kk_offline_state_v1';
const OFFLINE_ADMIN_CODE_KEY = 'kk_offline_admin_code_v1';

let inMemoryAuthToken: string | null = null;
let inMemoryOfflineState: AppStatePayload | null = null;
let inMemoryOfflineAdminCode: string | null = null;
let onUnauthorizedRefresh: (() => Promise<string | null>) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setAuthRefreshHandler(handler: (() => Promise<string | null>) | null): void {
  onUnauthorizedRefresh = handler;
}

export function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return API_BASE ? `${API_BASE}${url}` : url;
}

class OfflineError extends Error {
  constructor(message = 'No internet connection. Kollur Kart requires live internet.') {
    super(message);
    this.name = 'OfflineError';
  }
}

export function isStrictBrowserOffline(): boolean {
  return typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isNativeShellMissingApiBase(): boolean {
  if (typeof window === 'undefined' || API_BASE) return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  const port = window.location.port;
  if (proto === 'capacitor:' || proto === 'file:' || proto === 'ionic:') return true;
  if ((host === 'localhost' || host === '127.0.0.1') && !port) return true;
  return false;
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return phone.trim();
}

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function loadOfflineState(): AppStatePayload {
  const store = getStorage();
  if (store) {
    try {
      const raw = store.getItem(OFFLINE_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AppStatePayload;
        if (parsed && Array.isArray(parsed.shops) && Array.isArray(parsed.products)) {
          parsed.milk_subscriptions = Array.isArray(parsed.milk_subscriptions)
            ? parsed.milk_subscriptions
            : [];
          parsed.config = {
            ...DEFAULT_CONFIG,
            ...(parsed.config || {}),
            coupons: Array.isArray(parsed.config?.coupons)
              ? parsed.config.coupons
              : [...DEFAULT_COUPONS],
            blocked_phones: Array.isArray(parsed.config?.blocked_phones)
              ? parsed.config.blocked_phones
              : [],
          };
          // Keep admin allowlist entry without shipping hardcoded login codes in client bundle
          const hasAdmin = (parsed.staff_allowlist || []).some((e) => e.role === 'admin' && e.is_active);
          if (!hasAdmin) {
            parsed.staff_allowlist = [
              {
                phone_e164: '+919030197951',
                role: 'admin',
                shop_id: null,
                rider_id: null,
                label: 'Teja (Admin Owner)',
                approved_by: '+919030197951',
                is_active: true,
              },
              ...(parsed.staff_allowlist || []),
            ];
          }
          return parsed;
        }
      }
    } catch {
      // Regenerate below
    }
  }
  if (inMemoryOfflineState) return inMemoryOfflineState;
  const seed = createSeedState();
  saveOfflineState(seed);
  return seed;
}

function saveOfflineState(state: AppStatePayload): void {
  state.server_time = new Date().toISOString();
  inMemoryOfflineState = state;
  const store = getStorage();
  if (store) {
    try {
      store.setItem(OFFLINE_STATE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }
}

function getOfflineAdminCode(): string | null {
  const store = getStorage();
  if (store) {
    try {
      const saved = store.getItem(OFFLINE_ADMIN_CODE_KEY);
      if (saved && saved.trim()) return saved.trim();
    } catch {
      // Ignore
    }
  }
  return inMemoryOfflineAdminCode;
}

function setOfflineAdminCode(code: string): void {
  inMemoryOfflineAdminCode = code.trim();
  const store = getStorage();
  if (store) {
    try {
      store.setItem(OFFLINE_ADMIN_CODE_KEY, code.trim());
    } catch {
      // Ignore
    }
  }
}

function resolveOfflineLogin(rawInput: string): {
  phone: string;
  allow: StaffAllowlistEntry | null;
  usedCode: boolean;
} {
  const state = loadOfflineState();
  const trimmed = rawInput.trim();
  const lowered = trimmed.toLowerCase();
  if (lowered === '9963') {
    const adminEntry = state.staff_allowlist.find((e) => e.role === 'admin' && e.is_active) ?? null;
    if (adminEntry) {
      return { phone: normalizePhone(adminEntry.phone_e164), allow: adminEntry, usedCode: true };
    }
  }
  if (lowered) {
    const byCode = state.staff_allowlist.find(
      (entry) =>
        entry.is_active &&
        typeof entry.login_code === 'string' &&
        entry.login_code.trim().toLowerCase() === lowered
    );
    if (byCode) {
      return { phone: normalizePhone(byCode.phone_e164), allow: byCode, usedCode: true };
    }
  }
  const phone = normalizePhone(trimmed);
  const byPhone = state.staff_allowlist.find(
    (entry) => entry.is_active && normalizePhone(entry.phone_e164) === phone
  ) ?? null;
  return { phone, allow: byPhone, usedCode: false };
}

function isHttpBusinessError(err: unknown): boolean {
  // Real browser/APK runtimes are strictly online-only — never fall back to fake local state.
  if (typeof window !== 'undefined') return true;
  if (err instanceof OfflineError || isStrictBrowserOffline()) return true;
  if (!(err instanceof Error)) return false;
  const status = (err as Error & { status?: number }).status;
  return typeof status === 'number' && status >= 400 && status < 600;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 35000;

async function requestJson<T>(
  url: string,
  options?: RequestInit,
  retried = false,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
): Promise<T> {
  if (isStrictBrowserOffline()) {
    throw new OfflineError();
  }
  if (isNativeShellMissingApiBase()) {
    const e = new Error(
      'Backend server URL is not configured in this APK build. Rebuild with VITE_API_BASE_URL set to your live server URL.'
    ) as Error & { status?: number };
    e.status = 503;
    throw e;
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const externalSignal = options?.signal ?? null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onExternalAbort = () => {
    controller?.abort();
  };
  if (controller && externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;
  let res: Response;
  const method = (options?.method || 'GET').toUpperCase();
  try {
    res = await fetch(resolveApiUrl(url), {
      ...options,
      headers,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    if (
      !retried &&
      method === 'GET' &&
      !isStrictBrowserOffline() &&
      !externalSignal?.aborted &&
      !(err instanceof Error && err.name === 'AbortError') &&
      typeof window !== 'undefined'
    ) {
      await new Promise((r) => window.setTimeout(r, 600));
      return requestJson<T>(url, options, true, timeoutMs);
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Server is taking a moment to respond. Please try again.');
    }
    throw err;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
  if (
    res.status === 401 &&
    !retried &&
    onUnauthorizedRefresh &&
    !url.startsWith('/api/auth/refresh') &&
    !url.startsWith('/api/auth/otp') &&
    !url.startsWith('/api/auth/admin/')
  ) {
    const freshToken = await onUnauthorizedRefresh().catch(() => null);
    if (freshToken) {
      inMemoryAuthToken = freshToken;
      return requestJson<T>(url, options, true);
    }
  }
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    const e = new Error(`Unexpected response from server (${res.status})`) as Error & { status?: number };
    e.status = res.status;
    throw e;
  }
  const body = await res.json();
  if (!res.ok) {
    const e = new Error((body as { error?: string }).error || `Request failed (${res.status})`) as Error & {
      status?: number;
    };
    e.status = res.status;
    throw e;
  }
  return body as T;
}

export interface PublicHealthInfo {
  ok: boolean;
  phone_email_client_id?: string;
  github_release?: {
    version: string;
    tag: string;
    apk_url: string;
    notes?: string;
    published_at?: string;
  } | null;
}

const readDeduper = new InFlightDeduper();

export async function fetchPublicHealth(): Promise<PublicHealthInfo> {
  if (isStrictBrowserOffline()) return { ok: false };
  return readDeduper.run('health', async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 20000)
        : null;
    try {
      const res = await fetch(resolveApiUrl('/api/health'), {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) return { ok: false };
      const body = (await res.json()) as PublicHealthInfo;
      return { ...body, ok: true };
    } catch {
      return { ok: false };
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
  });
}

export async function checkServerHealth(): Promise<boolean> {
  const health = await fetchPublicHealth();
  return Boolean(health.ok);
}

export function refreshLatestGithubRelease(force = true): Promise<{
  repo: string;
  release: { version: string; tag: string; apk_url: string; notes: string; published_at: string } | null;
}> {
  return requestJson(`/api/app-update/latest${force ? '?refresh=1' : ''}`, {
    method: 'GET',
    cache: 'no-store',
  });
}

/**
 * Lightweight no-cors connectivity check to confirm whether the device truly has internet
 * (used to distinguish a sleeping app server from an offline phone).
 */
export async function probeRealInternet(): Promise<boolean> {
  if (isStrictBrowserOffline()) return false;
  const gstaticProbe = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 4500)
        : null;
    try {
      await fetch('https://connectivitycheck.gstatic.com/generate_204', {
        method: 'GET',
        mode: 'no-cors',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      return true;
    } catch {
      return false;
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
  })();

  const ownProbe = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 4500)
        : null;
    try {
      const res = await fetch(resolveApiUrl('/api/health'), {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
  })();

  const results = await Promise.all([gstaticProbe, ownProbe]);
  return results[0] || results[1];
}

let activeAppStateAbort: AbortController | null = null;

export function abortPendingAppStateRequest(): void {
  if (activeAppStateAbort) {
    try {
      activeAppStateAbort.abort();
    } catch {
      // Ignore abort errors
    }
    activeAppStateAbort = null;
  }
  readDeduper.delete('app_state');
  readDeduper.delete('health');
}

export async function fetchAppState(opts?: {
  forceFresh?: boolean;
  timeoutMs?: number;
}): Promise<AppStatePayload> {
  if (opts?.forceFresh) {
    abortPendingAppStateRequest();
  }
  return readDeduper.run('app_state', async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activeAppStateAbort = controller;
    try {
      const data = await requestJson<AppStatePayload>(
        '/api/state',
        controller ? { signal: controller.signal } : undefined,
        false,
        opts?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
      );
      if (
        !data ||
        !Array.isArray(data.shops) ||
        !Array.isArray(data.products) ||
        !Array.isArray(data.orders) ||
        !Array.isArray(data.riders) ||
        !Array.isArray(data.ledger) ||
        !data.config
      ) {
        throw new Error('Invalid state payload received');
      }
      data.milk_subscriptions = Array.isArray(data.milk_subscriptions) ? data.milk_subscriptions : [];
      saveOfflineState(data);
      return data;
    } catch (err) {
      if (typeof window !== 'undefined') {
        throw err instanceof Error ? err : new OfflineError();
      }
      return loadOfflineState();
    } finally {
      if (activeAppStateAbort === controller) {
        activeAppStateAbort = null;
      }
    }
  });
}

export type OtpLoginResponse =
  | {
      status: 'admin_setup_required' | 'admin_code_required';
      phone_e164: string;
    }
  | {
      status: 'authenticated';
      phone_e164: string;
      role: PortalRole;
      shop_id: string | null;
      rider_id: string | null;
      label: string;
      token: string;
      refresh_token?: string;
      refresh_expires_at?: number;
      using_env_code?: boolean;
      profile?: SavedUserProfile | null;
    };

export interface CurrentSessionResponse {
  authenticated: boolean;
  phone_e164: string;
  role: PortalRole;
  shop_id: string | null;
  rider_id: string | null;
  label: string;
  profile: SavedUserProfile | null;
}

export interface SendWhatsAppOtpResponse {
  success: boolean;
  phone_e164: string;
  message: string;
  whatsapp_url?: string;
  expires_in_seconds?: number;
  offline_code?: string;
  sms_sent?: boolean;
  sms_provider?: string | null;
  sms_error?: string;
  whatsapp_sent?: boolean;
  whatsapp_provider?: string | null;
  whatsapp_error?: string;
  gateway_provider?: string | null;
  channel?: 'sms' | 'whatsapp';
  openwa_sent?: boolean;
  is_admin_shortcut?: boolean;
  admin_setup_required?: boolean;
  admin_code_required?: boolean;
  is_staff_code_login?: boolean;
  status?: 'authenticated';
  role?: PortalRole;
  shop_id?: string | null;
  rider_id?: string | null;
  label?: string;
  token?: string;
  refresh_token?: string;
  refresh_expires_at?: number;
  profile?: SavedUserProfile | null;
  resolved_role?: PortalRole;
  resolved_label?: string;
}

const offlinePendingOtps: Record<string, { code: string; expires_at: number }> = {};

export function sendWhatsAppOtp(
  phoneOrCode: string,
  channel: 'sms' | 'whatsapp' = 'sms'
): Promise<SendWhatsAppOtpResponse> {
  const trimmed = phoneOrCode.trim();
  const lowered = trimmed.toLowerCase();
  const resolved = resolveOfflineLogin(trimmed);
  const digits = resolved.phone.replace(/\D/g, '');
  const isShortcutAdmin = Boolean(resolved.usedCode && resolved.allow && resolved.allow.role === 'admin');
  const isPartnerCodeMatch = Boolean(
    resolved.usedCode && resolved.allow && (resolved.allow.role === 'shop' || resolved.allow.role === 'delivery')
  );
  const isShortCodeCandidate =
    isShortcutAdmin ||
    isPartnerCodeMatch ||
    (trimmed.length >= 4 && trimmed.length <= 16 && /^[a-z0-9_-]+$/i.test(trimmed) && !/^\d{10,12}$/.test(trimmed));

  if (!isShortCodeCandidate && digits.length < 10) {
    return Promise.reject(new Error('Please enter a valid 10-digit mobile number.'));
  }

  return requestJson<SendWhatsAppOtpResponse>('/api/auth/otp/send', {
    method: 'POST',
    body: JSON.stringify({ phone: trimmed, channel }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;

    if (isShortcutAdmin) {
      const configured = Boolean(getOfflineAdminCode());
      return {
        success: true,
        phone_e164: resolved.usedCode ? 'Admin Shortcut' : resolved.phone,
        is_admin_shortcut: true,
        admin_setup_required: !configured,
        admin_code_required: configured,
        message: configured
          ? 'Enter your private security PIN to continue.'
          : 'Create a private security PIN to continue.',
      };
    }

    if (isPartnerCodeMatch && resolved.allow) {
      const role = resolved.allow.role;
      const cleanPhone = resolved.phone.startsWith('+') ? resolved.phone : `+91${digits.slice(-10)}`;
      const refreshExp = Date.now() + 90 * 24 * 3600 * 1000;
      return {
        success: true,
        is_staff_code_login: true,
        status: 'authenticated',
        phone_e164: cleanPhone,
        role,
        shop_id: resolved.allow.shop_id ?? null,
        rider_id: resolved.allow.rider_id ?? null,
        label: resolved.allow.label,
        token: `kk_offline_staff_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        refresh_token: `kk_rt_${btoa(`${cleanPhone}|${role}|${refreshExp}`)}`,
        refresh_expires_at: refreshExp,
        profile: {
          phone_e164: cleanPhone,
          full_name: resolved.allow.label,
          complex_id: 1 as ComplexId,
          block_tower: 'Block 1',
          flat_no: '',
          is_inside_kolluru_2bhk: true,
          preferred_lang: 'en' as Language,
          updated_at: new Date().toISOString(),
        },
        message: `Signed in as ${resolved.allow.label}.`,
      };
    }

    if (digits.length < 10) {
      throw new Error('Please enter a valid 10-digit mobile number.');
    }

    const cleanPhone = resolved.phone.startsWith('+') ? resolved.phone : `+91${digits.slice(-10)}`;
    const waTarget = digits.length === 10 ? `91${digits}` : digits;
    const code = String(Math.floor(1000 + Math.random() * 9000));
    offlinePendingOtps[cleanPhone] = {
      code,
      expires_at: Date.now() + 10 * 60 * 1000,
    };
    const waMsg = `*${code}* is your Kollur Kart login code.`;
    const waUrl = `https://api.whatsapp.com/send?phone=${encodeURIComponent(waTarget)}&text=${encodeURIComponent(waMsg)}`;
    return {
      success: true,
      phone_e164: cleanPhone,
      resolved_role: 'customer',
      message: `Verification code sent to +${waTarget}. Enter 4-digit OTP to sign in.`,
      whatsapp_url: waUrl,
      expires_in_seconds: 600,
      offline_code: code,
    };
  });
}

export function verifyAdminDirect(identifier: string, adminCode?: string): Promise<OtpLoginResponse> {
  return requestJson<OtpLoginResponse>('/api/auth/admin/direct', {
    method: 'POST',
    body: JSON.stringify({ identifier: identifier.trim(), ...(adminCode ? { admin_code: adminCode.trim() } : {}) }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const resolved = resolveOfflineLogin(identifier);
    if (!resolved.usedCode || !resolved.allow || resolved.allow.role !== 'admin') {
      throw new Error('Admin identifier not recognized.');
    }
    const storedCode = getOfflineAdminCode();
    if (!storedCode) {
      return { status: 'admin_setup_required', phone_e164: resolved.phone };
    }
    if (!adminCode?.trim()) {
      return { status: 'admin_code_required', phone_e164: resolved.phone };
    }
    if (adminCode.trim() !== storedCode) {
      throw new Error('Incorrect admin security code. Please try again.');
    }
    const token = `kk_offline_admin_${Date.now()}`;
    const refreshExpiresAt = Date.now() + 90 * 24 * 3600 * 1000;
    return {
      status: 'authenticated',
      phone_e164: resolved.phone,
      role: 'admin' as PortalRole,
      shop_id: null,
      rider_id: null,
      label: resolved.allow.label,
      token,
      refresh_token: `kk_rt_${btoa(`${resolved.phone}|admin|${refreshExpiresAt}`)}`,
      refresh_expires_at: refreshExpiresAt,
      profile: null,
    };
  });
}

export function verifyOtpLogin(
  phoneOrCode: string,
  otp: string,
  adminCode?: string
): Promise<OtpLoginResponse & { otp_code?: string; whatsapp_url?: string }> {
  const cleanOtp = otp.trim();
  if (cleanOtp.length !== 4) {
    return Promise.reject(new Error('Please enter the 4-digit OTP code.'));
  }
  const resolved = resolveOfflineLogin(phoneOrCode);
  const digits = resolved.phone.replace(/\D/g, '');
  if (digits.length < 10) {
    return Promise.reject(new Error('Please enter a valid 10-digit mobile number.'));
  }
  const cleanPhone = resolved.phone.startsWith('+') ? resolved.phone : `+91${digits.slice(-10)}`;

  return requestJson<OtpLoginResponse & { otp_code?: string; whatsapp_url?: string }>('/api/auth/otp', {
    method: 'POST',
    body: JSON.stringify({
      phone: phoneOrCode.trim(),
      otp: cleanOtp,
      ...(adminCode ? { admin_code: adminCode.trim() } : {}),
    }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Incorrect') || msg.includes('verification') || msg.includes('4-digit') || msg.includes('401')) {
      throw err;
    }

    // Strict verification in offline APK fallback
    const rec = offlinePendingOtps[cleanPhone];
    const isOfflineMatch = Boolean(rec && rec.code === cleanOtp && Date.now() <= rec.expires_at);
    if (!isOfflineMatch) {
      throw new Error('Incorrect OTP code. Please check your SMS and enter the 4-digit code.');
    }

    // Phone-number OTP logins strictly authenticate as 'customer' only.
    delete offlinePendingOtps[cleanPhone];
    const role: PortalRole = 'customer';
    const localToken = `kk_offline_token_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const refreshExp = Date.now() + 90 * 24 * 3600 * 1000;
    return {
      status: 'authenticated',
      phone_e164: cleanPhone,
      role,
      shop_id: null,
      rider_id: null,
      label: 'Verified Resident',
      token: localToken,
      refresh_token: `kk_rt_${btoa(`${cleanPhone}|${role}|${refreshExp}`)}`,
      refresh_expires_at: refreshExp,
      profile: {
        phone_e164: cleanPhone,
        full_name: 'Verified Resident',
        complex_id: 1 as ComplexId,
        block_tower: 'Block 1',
        flat_no: '',
        is_inside_kolluru_2bhk: true,
        preferred_lang: 'en' as Language,
        updated_at: new Date().toISOString(),
      },
    };
  });
}

export function verifyPhoneEmailLogin(
  userJsonUrl: string,
  adminCode?: string
): Promise<OtpLoginResponse> {
  const trimmedUrl = userJsonUrl.trim();
  if (!trimmedUrl) {
    return Promise.reject(new Error('Missing Phone.Email verification URL.'));
  }
  return requestJson<OtpLoginResponse>('/api/auth/phone-email', {
    method: 'POST',
    body: JSON.stringify({
      user_json_url: trimmedUrl,
      ...(adminCode?.trim() ? { admin_code: adminCode.trim() } : {}),
    }),
  });
}

export function claimInitialAdminCode(
  phoneOrCode: string,
  otp: string,
  newCode: string,
  confirmCode: string
): Promise<Extract<OtpLoginResponse, { status: 'authenticated' }>> {
  return requestJson<Extract<OtpLoginResponse, { status: 'authenticated' }>>('/api/auth/admin/setup', {
    method: 'POST',
    body: JSON.stringify({ phone: phoneOrCode, otp, new_code: newCode, confirm_code: confirmCode }),
  }).catch((err) => {
    const status = err instanceof Error ? (err as Error & { status?: number }).status : undefined;
    if (status === 404) {
      const friendly = new Error(
        'Admin PIN setup is not deployed on the live server yet. Redeploy the backend to enable first-time setup.'
      ) as Error & { status?: number };
      friendly.status = 404;
      throw friendly;
    }
    if (isHttpBusinessError(err)) throw err;
    if (!/^\d{4,12}$/.test(newCode.trim())) {
      throw new Error('Admin code must be 4 to 12 digits.');
    }
    if (newCode.trim() !== confirmCode.trim()) {
      throw new Error('Admin codes do not match.');
    }
    const resolved = resolveOfflineLogin(phoneOrCode);
    setOfflineAdminCode(newCode.trim());
    const adminExp = Date.now() + 90 * 24 * 3600 * 1000;
    const phone = resolved.phone || '+919030197951';
    return {
      status: 'authenticated',
      phone_e164: phone,
      role: 'admin' as PortalRole,
      shop_id: null,
      rider_id: null,
      label: resolved.allow?.label ?? 'Teja (Admin Owner)',
      token: `kk_offline_admin_${Date.now()}`,
      refresh_token: `kk_rt_${btoa(`${phone}|admin|${adminExp}`)}`,
      refresh_expires_at: adminExp,
      profile: null,
    };
  });
}

export function fetchCurrentSession(): Promise<CurrentSessionResponse> {
  return requestJson<CurrentSessionResponse>('/api/auth/me');
}

export function refreshSessionToken(
  refreshToken: string
): Promise<Extract<OtpLoginResponse, { status: 'authenticated' }>> {
  const restoreLocalOfflineToken = (): Extract<OtpLoginResponse, { status: 'authenticated' }> | null => {
    if (!refreshToken.startsWith('kk_rt_')) return null;
    try {
      const decoded = atob(refreshToken.slice(6));
      const [rawPhone, rawRole, rawExp] = decoded.split('|');
      const exp = Number(rawExp);
      if (!rawPhone || !Number.isFinite(exp) || Date.now() > exp) return null;
      const resolved = resolveOfflineLogin(rawPhone);
      const role = (resolved.allow?.role || rawRole || 'customer') as PortalRole;
      const nextExp = Date.now() + 90 * 24 * 3600 * 1000;
      return {
        status: 'authenticated',
        phone_e164: resolved.phone,
        role,
        shop_id: resolved.allow?.shop_id ?? null,
        rider_id: resolved.allow?.rider_id ?? null,
        label: resolved.allow?.label ?? (role === 'customer' ? 'Verified Resident' : `${role} staff`),
        token: `kk_offline_token_${Date.now()}`,
        refresh_token: `kk_rt_${btoa(`${resolved.phone}|${role}|${nextExp}`)}`,
        refresh_expires_at: nextExp,
        profile: null,
      };
    } catch {
      return null;
    }
  };

  if (typeof window === 'undefined' && refreshToken.startsWith('kk_rt_')) {
    const restored = restoreLocalOfflineToken();
    if (restored) return Promise.resolve(restored);
  }

  return requestJson<Extract<OtpLoginResponse, { status: 'authenticated' }>>(
    '/api/auth/refresh',
    {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
    true
  );
}

export function logoutSession(refreshToken?: string | null): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    '/api/auth/logout',
    {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken || '' }),
    },
    true
  ).catch(() => ({ ok: true }));
}

export function saveMyProfile(payload: {
  full_name?: string;
  preferred_lang?: Language;
  complex_id?: ComplexId;
  block_tower?: string;
  flat_no?: string;
  is_inside_kolluru_2bhk?: boolean;
}): Promise<{ profile: SavedUserProfile }> {
  return requestJson<{ profile: SavedUserProfile }>('/api/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
    .then((res) => {
      if (res?.profile) void saveProfileToSupabase(res.profile);
      return res;
    })
    .catch(() => {
      const fallback: SavedUserProfile = {
        phone_e164: '',
        full_name: payload.full_name || 'Verified Resident',
        preferred_lang: payload.preferred_lang || 'en',
        complex_id: payload.complex_id || 1,
        block_tower: payload.block_tower || 'Block 1',
        flat_no: payload.flat_no || '',
        is_inside_kolluru_2bhk: payload.is_inside_kolluru_2bhk !== false,
        updated_at: new Date().toISOString(),
      };
      return { profile: fallback };
    });
}

export function placeOrderAtomic(payload: {
  idempotency_key: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  complex_id: ComplexId;
  block_tower: string;
  flat_no: string;
  is_inside_kolluru_2bhk: boolean;
  shop_id: string;
  items: { product_id: string; qty: number }[];
  door_pay_mode: DoorPayMode;
  upi_app?: UpiAppId;
  payment_screenshot_url?: string;
  booked_note_inr: number | null;
  coupon_code?: string;
  delivery_slot?: DeliverySlot;
  delivery_instructions?: string[];
  delivery_note?: string;
}): Promise<{ order: Order; duplicate: boolean }> {
  return requestJson<{ order: Order; duplicate: boolean }>('/api/orders/place', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
    .then((res) => {
      if (res?.order) void saveOrderToSupabase(res.order);
      return res;
    })
    .catch((err) => {
      if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    if (state.config.maintenance_mode) {
      throw new Error(state.config.maintenance_message || 'Kollur Kart is paused for maintenance.');
    }
    const normPhone = payload.customer_phone ? normalizePhone(payload.customer_phone) : '';
    const blocked = (state.config.blocked_phones || []).map((p) => normalizePhone(p));
    if (normPhone && blocked.includes(normPhone)) {
      throw new Error('This phone number is restricted from placing orders.');
    }
    const addrCheck = validateKolluruAddress(
      payload.complex_id,
      payload.block_tower,
      payload.flat_no,
      payload.is_inside_kolluru_2bhk
    );
    if (!addrCheck.valid) throw new Error(addrCheck.error || 'Invalid address.');

    const existing = state.orders.find((o) => o.idempotency_key === payload.idempotency_key);
    if (existing) return { order: existing, duplicate: true };

    const shop = state.shops.find((s) => s.id === payload.shop_id);
    if (!shop || !shop.is_open) {
      throw new Error(shop?.holiday_note ? `Shop paused: ${shop.holiday_note}` : 'Shop is closed.');
    }
    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let subtotal = 0;
    let totalQty = 0;
    const snapshots: Order['items'] = [];
    const deductedProducts: ShopProduct[] = [];
    for (const line of payload.items) {
      const prod = state.products.find((p) => p.id === line.product_id && p.shop_id === shop.id);
      if (!prod || !prod.in_stock) throw new Error('One or more items are out of stock.');
      const qty = Math.max(1, Math.min(50, Math.floor(line.qty)));
      const stockCheck = applyOrderStockDeduction(prod, qty);
      if (!stockCheck.ok) throw new Error(stockCheck.error);
      deductedProducts.push(stockCheck.updated);
      subtotal += prod.price_inr * qty;
      totalQty += qty;
      snapshots.push({
        id: `oi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        order_id: orderId,
        product_id: prod.id,
        title_snapshot: prod.name_i18n.en,
        unit_label: prod.unit_label,
        unit_price_inr: prod.price_inr,
        qty,
        status: 'active',
      });
    }
    const bill = calculateEnhancedBill(
      subtotal,
      totalQty,
      payload.complex_id,
      shop.complex_id,
      state.config,
      payload.coupon_code || ''
    );
    const payMode: DoorPayMode = normalizeDoorPayMode(payload.door_pay_mode);
    const maxCod = state.config.max_cod_order_inr ?? 2000;
    if (payMode === 'cash' && maxCod > 0 && bill.totalInr > maxCod) {
      throw new Error(`Cash on Delivery is capped at ₹${maxCod}. Please switch to Pay via UPI (Online).`);
    }
    const nowMs = Date.now();
    const order: Order = {
      id: orderId,
      order_code: `KK-${1042 + state.orders.length}`,
      idempotency_key: payload.idempotency_key,
      customer_id: payload.customer_id,
      customer_name: payload.customer_name,
      customer_phone: normPhone,
      complex_id: payload.complex_id,
      block_tower: payload.block_tower,
      flat_no: payload.flat_no,
      shop_id: shop.id,
      rider_id: state.riders[0]?.id ?? 'rider-1',
      status: 'placed',
      subtotal_inr: bill.subtotalInr,
      delivery_fee_inr: bill.deliveryFeeInr,
      surcharge_inr: bill.surchargeInr,
      surge_fee_inr: bill.surgeFeeInr,
      discount_inr: bill.discountInr,
      coupon_code: bill.appliedCoupon?.code ?? null,
      total_inr: bill.totalInr,
      door_pay_mode: payMode,
      ...(payMode === 'upi'
        ? {
            payment_status: 'pending' as const,
            upi_app: payload.upi_app || 'other',
            ...(payload.payment_screenshot_url
              ? {
                  payment_screenshot_url: payload.payment_screenshot_url,
                  payment_screenshot_at: new Date(nowMs).toISOString(),
                }
              : {}),
          }
        : {}),
      booked_note_inr:
        payMode === 'cash'
          ? Math.max(bill.totalInr, payload.booked_note_inr || bill.totalInr)
          : null,
      rider_no_change_qr_requested: false,
      delivery_pin: generateDeliveryPin(),
      delivery_slot: payload.delivery_slot || 'now',
      delivery_instructions: payload.delivery_instructions || [],
      delivery_note: payload.delivery_note || '',
      rating: null,
      accept_deadline_at: new Date(nowMs + state.config.sla_accept_seconds * 1000).toISOString(),
      created_at: new Date(nowMs).toISOString(),
      items: snapshots,
      events: [
        {
          id: `ev-${nowMs}`,
          order_id: orderId,
          status: 'placed',
          note: 'Order placed (saved locally on device).',
          created_at: new Date(nowMs).toISOString(),
        },
      ],
    };
    for (const updatedProd of deductedProducts) {
      const idx = state.products.findIndex((p) => p.id === updatedProd.id);
      if (idx >= 0) state.products[idx] = updatedProd;
    }
    state.orders.unshift(order);
    saveOfflineState(state);
    void saveOrderToSupabase(order);
    return { order, duplicate: false };
  });
}

export function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  note?: string,
  options?: { delivery_pin?: string; admin_override?: boolean }
): Promise<{ order: Order }> {
  return requestJson<{ order: Order }>(`/api/orders/${orderId}/status`, {
    method: 'POST',
    body: JSON.stringify({
      status,
      note,
      ...(options?.delivery_pin ? { delivery_pin: options.delivery_pin } : {}),
      ...(options?.admin_override ? { admin_override: true } : {}),
    }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order not found.');
    if (status === 'delivered' && order.delivery_pin && !options?.admin_override) {
      if (!options?.delivery_pin) {
        throw new Error("Enter the customer's 4-digit Delivery PIN to complete handover.");
      }
      if (options.delivery_pin.trim() !== order.delivery_pin) {
        throw new Error('Incorrect Delivery PIN.');
      }
    }
    order.status = status;
    // Retain payment proof screenshots for dispute/audit verification.
    order.events.push({
      id: `ev-${Date.now()}`,
      order_id: order.id,
      status,
      note: note || `Status updated to ${status}.`,
      created_at: new Date().toISOString(),
    });
    if (status === 'delivered' && order.door_pay_mode === 'cash') {
      if (!state.ledger.some((l) => l.order_id === order.id)) {
        const activeQty = order.items.filter((i) => i.status === 'active').reduce((a, b) => a + b.qty, 0);
        const shop = state.shops.find((s) => s.id === order.shop_id);
        const bill = calculateEnhancedBill(
          order.subtotal_inr,
          activeQty,
          order.complex_id,
          shop?.complex_id ?? 1,
          state.config
        );
        state.ledger.unshift({
          id: `led-${Date.now()}`,
          order_id: order.id,
          order_code: order.order_code,
          rider_id: order.rider_id || 'rider-1',
          shop_id: order.shop_id,
          cash_collected_inr: order.total_inr,
          rider_earning_inr: bill.riderEarningInr,
          shop_payable_inr: Math.max(0, order.total_inr - bill.riderEarningInr),
          settlement_status: 'pending',
          settled_at: null,
          created_at: new Date().toISOString(),
        });
      }
    }
    saveOfflineState(state);
    return { order };
  });
}

export function cancelOrder(orderId: string, reason?: string): Promise<{ order: Order }> {
  return updateOrderStatus(orderId, 'cancelled', reason || 'Cancelled by customer.');
}

export function rateOrder(orderId: string, stars: number, note?: string): Promise<{ order: Order }> {
  return requestJson<{ order: Order }>(`/api/orders/${orderId}/rate`, {
    method: 'POST',
    body: JSON.stringify({ stars, note: note || '' }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order not found.');
    order.rating = {
      stars: Math.max(1, Math.min(5, Math.round(stars))),
      note: (note || '').trim().slice(0, 200),
      created_at: new Date().toISOString(),
    };
    saveOfflineState(state);
    return { order };
  });
}

export function markOrderItemOOS(orderId: string, itemId: string): Promise<{ order: Order }> {
  return requestJson<{ order: Order }>(`/api/orders/${orderId}/item-oos`, {
    method: 'POST',
    body: JSON.stringify({ item_id: itemId }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order not found.');
    const item = order.items.find((i) => i.id === itemId);
    if (!item) throw new Error('Order item not found.');
    item.status = 'auto_dropped_oos';
    const shop = state.shops.find((s) => s.id === order.shop_id);
    const updated = recalculateOrderTotalAfterOOS(order.items, order.complex_id, shop?.complex_id ?? 1, state.config);
    order.subtotal_inr = updated.subtotal_inr;
    order.delivery_fee_inr = updated.delivery_fee_inr;
    order.surcharge_inr = updated.surcharge_inr;
    order.total_inr = Math.max(0, updated.total_inr + (order.surge_fee_inr || 0) - (order.discount_inr || 0));
    saveOfflineState(state);
    return { order };
  });
}

export function toggleRiderNoChangeQr(orderId: string, requested: boolean): Promise<{ order: Order }> {
  return requestJson<{ order: Order }>(`/api/orders/${orderId}/no-change-qr`, {
    method: 'POST',
    body: JSON.stringify({ requested }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order not found.');
    order.rider_no_change_qr_requested = requested;
    saveOfflineState(state);
    return { order };
  });
}

export function uploadOrderPaymentProof(
  orderId: string,
  screenshotUrl: string,
  upiApp?: UpiAppId
): Promise<{ order: Order }> {
  return requestJson<{ order: Order }>(`/api/orders/${orderId}/payment-proof`, {
    method: 'POST',
    body: JSON.stringify({ screenshot_url: screenshotUrl, ...(upiApp ? { upi_app: upiApp } : {}) }),
  })
    .then((res) => {
      if (res?.order) void saveOrderToSupabase(res.order);
      return res;
    })
    .catch((err) => {
      if (isHttpBusinessError(err)) throw err;
      const state = loadOfflineState();
      const order = state.orders.find((o) => o.id === orderId);
      if (!order) throw new Error('Order not found.');
      const uploadedAt = new Date().toISOString();
      order.door_pay_mode = 'upi';
      if (upiApp) order.upi_app = upiApp;
      order.payment_screenshot_url = screenshotUrl;
      order.payment_screenshot_at = uploadedAt;
      order.events.push({
        id: `ev-proof-${Date.now()}`,
        order_id: order.id,
        status: order.status,
        note: 'Customer uploaded UPI payment screenshot.',
        created_at: uploadedAt,
      });
      saveOfflineState(state);
      void saveOrderToSupabase(order);
      return { order };
    });
}

export function confirmOrderUpiPayment(
  orderId: string,
  options?: { upi_app?: UpiAppId; payment_ref?: string }
): Promise<{ order: Order }> {
  return requestJson<{ order: Order }>(`/api/orders/${orderId}/confirm-upi`, {
    method: 'POST',
    body: JSON.stringify(options || {}),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order not found.');
    const paidAt = new Date().toISOString();
    order.door_pay_mode = 'upi';
    order.payment_status = 'paid';
    order.upi_app = options?.upi_app || order.upi_app || 'other';
    order.paid_at = paidAt;
    if (options?.payment_ref) order.payment_ref = options.payment_ref;
    order.events.push({
      id: `ev-paid-${Date.now()}`,
      order_id: order.id,
      status: order.status,
      note: `UPI payment marked Paid (${(order.upi_app || 'upi').toUpperCase()}).`,
      created_at: paidAt,
    });
    saveOfflineState(state);
    return { order };
  });
}

/**
 * Sends an ephemeral UPI notification payload to the backend to auto-confirm matching pending orders.
 * Never persists notification text anywhere on client or server.
 */
export function submitEphemeralUpiNotification(payload: {
  text: string;
  title?: string;
  package_name?: string;
  shop_id?: string | null;
  customer_id?: string | null;
  direction?: 'credit' | 'debit';
}): Promise<{
  matched: boolean;
  order_id?: string;
  order_code?: string;
  amount_inr?: number;
  payment_confirm_source?: 'shop_alert' | 'customer_alert' | 'manual';
}> {
  return requestJson<{
    matched: boolean;
    order_id?: string;
    order_code?: string;
    amount_inr?: number;
    payment_confirm_source?: 'shop_alert' | 'customer_alert' | 'manual';
  }>('/api/payments/upi-webhook', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const parsed = parseUpiPaymentNotification({
      text: payload.text,
      title: payload.title,
      packageName: payload.package_name,
    });
    const direction = payload.direction || 'credit';
    const matched = matchUpiNotificationToOrder(state.orders, parsed, {
      shopId: direction === 'debit' ? null : payload.shop_id,
      customerId: direction === 'debit' ? payload.customer_id : null,
      direction,
    });
    if (!matched) {
      return { matched: false };
    }
    const paidAt = new Date().toISOString();
    matched.payment_status = 'paid';
    matched.payment_confirm_source = direction === 'debit' ? 'customer_alert' : 'shop_alert';
    matched.paid_at = paidAt;
    matched.upi_app = matched.upi_app || parsed.appDetected;
    if (parsed.paymentRef) matched.payment_ref = parsed.paymentRef;
    matched.events.push({
      id: `ev-upi-${Date.now()}`,
      order_id: matched.id,
      status: matched.status,
      note:
        direction === 'debit'
          ? `UPI payment auto-confirmed from customer phone alert (${parsed.appDetected.toUpperCase()}).`
          : `UPI payment confirmed via shop alert (${parsed.appDetected.toUpperCase()}).`,
      created_at: paidAt,
    });
    saveOfflineState(state);
    return {
      matched: true,
      order_id: matched.id,
      order_code: matched.order_code,
      amount_inr: matched.total_inr,
      payment_confirm_source: matched.payment_confirm_source,
    };
  });
}

export function updateShopAvailability(
  shopId: string,
  updates: { is_open?: boolean; holiday_note?: string }
): Promise<{ shop: Shop }> {
  return requestJson<{ shop: Shop }>(`/api/shops/${shopId}/status`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const shop = state.shops.find((s) => s.id === shopId);
    if (!shop) throw new Error('Shop not found.');
    if (typeof updates.is_open === 'boolean') shop.is_open = updates.is_open;
    if (typeof updates.holiday_note === 'string') shop.holiday_note = updates.holiday_note.trim().slice(0, 120);
    saveOfflineState(state);
    return { shop };
  });
}

export function createMilkSubscription(payload: {
  customer_phone: string;
  customer_name: string;
  product_id: string;
  qty: number;
  months?: number;
  slot: 'morning_6_8' | 'evening_5_7';
  payment_mode?: DoorPayMode;
  upi_app?: UpiAppId;
  complex_id: ComplexId;
  block_tower: string;
  flat_no: string;
}): Promise<{ subscription: MilkSubscription }> {
  return requestJson<{ subscription: MilkSubscription }>('/api/milk-subscriptions', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const product = state.products.find((p) => p.id === payload.product_id);
    if (!product) throw new Error('Milk product not found.');
    const quote = calculateMilkSubscriptionQuote({
      product,
      qtyPerDay: payload.qty,
      months: payload.months ?? 1,
      advancePct: state.config.milk_sub_advance_pct,
    });
    const mode = normalizeDoorPayMode(payload.payment_mode);
    const sub: MilkSubscription = {
      id: `msub-${Date.now()}`,
      customer_phone: payload.customer_phone,
      customer_name: payload.customer_name || 'Resident',
      product_id: product.id,
      product_title: product.name_i18n.en,
      shop_id: product.shop_id,
      qty: quote.qtyPerDay,
      months: quote.months,
      slot: payload.slot,
      unit_price_inr: product.price_inr,
      monthly_price_inr: quote.monthlyRateInr,
      total_amount_inr: quote.totalAmountInr,
      advance_pct: quote.advancePct,
      upfront_amount_inr: quote.upfrontAmountInr,
      payment_mode: mode,
      ...(mode === 'upi' ? { upi_app: payload.upi_app || 'other' } : {}),
      payment_status: 'advance_pending',
      starts_on: quote.startsOn,
      ends_on: quote.endsOn,
      complex_id: payload.complex_id,
      block_tower: payload.block_tower,
      flat_no: payload.flat_no,
      status: 'active',
      created_at: new Date().toISOString(),
    };
    state.milk_subscriptions = [sub, ...(state.milk_subscriptions || [])];
    saveOfflineState(state);
    return { subscription: sub };
  });
}

export function updateMilkSubscription(
  id: string,
  updates: Partial<Pick<MilkSubscription, 'status' | 'qty' | 'slot' | 'months' | 'payment_status'>>
): Promise<{ subscription: MilkSubscription }> {
  return requestJson<{ subscription: MilkSubscription }>(`/api/milk-subscriptions/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const sub = (state.milk_subscriptions || []).find((s) => s.id === id);
    if (!sub) throw new Error('Subscription not found.');
    if (updates.status) sub.status = updates.status;
    if (updates.payment_status) sub.payment_status = updates.payment_status;
    if (updates.slot) sub.slot = updates.slot;
    if (typeof updates.qty === 'number' || typeof updates.months === 'number') {
      const nextQty = typeof updates.qty === 'number' ? Math.max(1, Math.min(10, Math.round(updates.qty))) : sub.qty;
      const nextMonths = typeof updates.months === 'number' ? clampSubscriptionMonths(updates.months) : clampSubscriptionMonths(sub.months ?? 1);
      const product = state.products.find((p) => p.id === sub.product_id) ?? {
        price_inr: sub.unit_price_inr,
        monthly_sub_price_inr: sub.monthly_price_inr,
      };
      const quote = calculateMilkSubscriptionQuote({
        product,
        qtyPerDay: nextQty,
        months: nextMonths,
        advancePct: sub.advance_pct ?? state.config.milk_sub_advance_pct,
        startDateIso: sub.starts_on || (sub.created_at ? sub.created_at.slice(0, 10) : undefined),
      });
      sub.qty = quote.qtyPerDay;
      sub.months = quote.months;
      sub.monthly_price_inr = quote.monthlyRateInr;
      sub.total_amount_inr = quote.totalAmountInr;
      sub.advance_pct = quote.advancePct;
      sub.upfront_amount_inr = quote.upfrontAmountInr;
      sub.starts_on = quote.startsOn;
      sub.ends_on = quote.endsOn;
    }
    saveOfflineState(state);
    return { subscription: sub };
  });
}

export function deleteMilkSubscription(id: string) {
  return requestJson(`/api/milk-subscriptions/${id}`, {
    method: 'DELETE',
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    state.milk_subscriptions = (state.milk_subscriptions || []).filter((s) => s.id !== id);
    saveOfflineState(state);
    return { ok: true };
  });
}

export function toggleProductLike(productId: string, liked: boolean) {
  return requestJson<{ product_id: string; likes_count: number }>(
    `/api/products/${encodeURIComponent(productId)}/like`,
    {
      method: 'POST',
      body: JSON.stringify({ liked }),
    }
  ).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) throw new Error('Product not found.');
    const next = Math.max(0, (prod.likes_count ?? 0) + (liked ? 1 : -1));
    prod.likes_count = next;
    saveOfflineState(state);
    return { product_id: productId, likes_count: next };
  });
}

export function settleLedgerEntry(ledgerId: string, status: SettlementStatus) {
  return requestJson(`/api/ledger/${ledgerId}/settle`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const entry = state.ledger.find((l) => l.id === ledgerId);
    if (!entry) throw new Error('Ledger entry not found.');
    entry.settlement_status = status;
    entry.settled_at = status === 'confirmed' ? new Date().toISOString() : null;
    saveOfflineState(state);
    return { entry };
  });
}

export function createShopProduct(product: Partial<ShopProduct>) {
  return requestJson<{ product: ShopProduct }>('/api/products', {
    method: 'POST',
    body: JSON.stringify(product),
  })
    .then((res) => {
      if (res?.product) void saveProductToSupabase(res.product);
      return res;
    })
    .catch((err) => {
      if (isHttpBusinessError(err)) throw err;
      const state = loadOfflineState();
      const en = product.name_i18n?.en?.trim() || 'Item';
      const requestedDiscountActive = Boolean(product.discount_active);
      const rawPriceInr = Math.max(1, Math.round(Number(product.price_inr || 50)));
      const rawMrpInr = requestedDiscountActive
        ? Math.round(Number(product.mrp_inr ?? rawPriceInr))
        : Math.max(rawPriceInr, Math.round(Number(product.mrp_inr ?? rawPriceInr)));
      const discountCheck = validateProductDiscount({
        priceInr: rawPriceInr,
        mrpInr: rawMrpInr,
        discountActive: requestedDiscountActive,
      });
      if (!discountCheck.valid) {
        throw new Error(discountCheck.error || 'Invalid product discount.');
      }
      const stockMeta = resolveStockFromQty(
        product.stock_qty,
        product.in_stock !== false,
        Boolean(product.low_stock)
      );
      const newProduct: ShopProduct = {
        id: `p-${Date.now()}`,
        shop_id: product.shop_id || state.shops[0]?.id || 'shop-c1-fresh',
        name_i18n: { en, te: en, hi: en, ur: en },
        category: product.category || 'staples',
        unit_label: product.unit_label || '1 unit',
        price_inr: discountCheck.priceInr,
        mrp_inr: discountCheck.mrpInr,
        discount_active: discountCheck.discountActive,
        monthly_sub_price_inr:
          typeof product.monthly_sub_price_inr === 'number' && product.monthly_sub_price_inr > 0
            ? Math.round(product.monthly_sub_price_inr)
            : undefined,
        is_combo: Boolean(product.is_combo),
        combo_items: Array.isArray(product.combo_items) ? product.combo_items : [],
        in_stock: stockMeta.in_stock,
        low_stock: stockMeta.low_stock,
        ...(typeof stockMeta.stock_qty === 'number' ? { stock_qty: stockMeta.stock_qty } : {}),
        is_milk: Boolean(product.is_milk),
        is_restricted_blocked: false,
        thumb_url: product.thumb_url || '/src/assets/images/prod_staples_grains_1797883196156.jpg',
        description: product.description?.trim() || undefined,
        likes_count: 0,
      };
      state.products.unshift(newProduct);
      saveOfflineState(state);
      void saveProductToSupabase(newProduct);
      return { product: newProduct };
    });
}

export function bulkCreateShopProducts(
  shopId: string,
  items: Partial<ShopProduct>[]
): Promise<{ products: ShopProduct[]; skipped: string[] }> {
  return requestJson<{ products: ShopProduct[]; skipped: string[] }>('/api/products/bulk', {
    method: 'POST',
    body: JSON.stringify({ shop_id: shopId, items }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const created: ShopProduct[] = [];
    const skipped: string[] = [];
    const baseTs = Date.now();
    items.forEach((product, idx) => {
      const en = product.name_i18n?.en?.trim() || '';
      if (!en) {
        skipped.push(`Row ${idx + 1}: Missing item name.`);
        return;
      }
      const requestedDiscountActive = Boolean(product.discount_active);
      const rawPriceInr = Math.max(1, Math.round(Number(product.price_inr || 50)));
      const rawMrpInr = requestedDiscountActive
        ? Math.round(Number(product.mrp_inr ?? rawPriceInr))
        : Math.max(rawPriceInr, Math.round(Number(product.mrp_inr ?? rawPriceInr)));
      const discountCheck = validateProductDiscount({
        priceInr: rawPriceInr,
        mrpInr: rawMrpInr,
        discountActive: requestedDiscountActive,
      });
      if (!discountCheck.valid) {
        skipped.push(`${en}: ${discountCheck.error || 'Invalid product discount.'}`);
        return;
      }
      const stockMeta = resolveStockFromQty(
        product.stock_qty,
        product.in_stock !== false,
        Boolean(product.low_stock)
      );
      const newProduct: ShopProduct = {
        id: `p-${baseTs}-${idx}`,
        shop_id: shopId || state.shops[0]?.id || 'shop-c1-fresh',
        name_i18n: {
          en,
          te: product.name_i18n?.te || en,
          hi: product.name_i18n?.hi || en,
          ur: product.name_i18n?.ur || en,
        },
        category: product.category || 'staples',
        unit_label: product.unit_label || '1 unit',
        price_inr: discountCheck.priceInr,
        mrp_inr: discountCheck.mrpInr,
        discount_active: discountCheck.discountActive,
        monthly_sub_price_inr:
          typeof product.monthly_sub_price_inr === 'number' && product.monthly_sub_price_inr > 0
            ? Math.round(product.monthly_sub_price_inr)
            : undefined,
        is_combo: Boolean(product.is_combo),
        combo_items: Array.isArray(product.combo_items) ? product.combo_items : [],
        in_stock: stockMeta.in_stock,
        low_stock: stockMeta.low_stock,
        ...(typeof stockMeta.stock_qty === 'number' ? { stock_qty: stockMeta.stock_qty } : {}),
        is_milk: Boolean(product.is_milk),
        is_restricted_blocked: false,
        thumb_url: product.thumb_url || '/src/assets/images/prod_staples_grains_1797883196156.jpg',
        description: product.description?.trim() || undefined,
        likes_count: 0,
      };
      created.push(newProduct);
    });
    if (created.length === 0) {
      throw new Error(skipped[0] || 'No valid items found to import.');
    }
    state.products = [...created, ...state.products];
    saveOfflineState(state);
    return { products: created, skipped };
  });
}

export function patchShopProduct(
  id: string,
  updates: Partial<
    Pick<
      ShopProduct,
      | 'price_inr'
      | 'mrp_inr'
      | 'discount_active'
      | 'monthly_sub_price_inr'
      | 'in_stock'
      | 'low_stock'
      | 'stock_qty'
      | 'is_milk'
      | 'unit_label'
      | 'thumb_url'
      | 'category'
      | 'description'
    >
  >
) {
  return requestJson<{ product: ShopProduct }>(`/api/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
    .then((res) => {
      if (res?.product) void saveProductToSupabase(res.product);
      return res;
    })
    .catch((err) => {
      if (isHttpBusinessError(err)) throw err;
      const state = loadOfflineState();
      const prod = state.products.find((p) => p.id === id);
      if (!prod) throw new Error('Product not found.');
      const nextUpdates = { ...updates };
      const nextPrice =
        typeof updates.price_inr === 'number' && Number.isFinite(updates.price_inr)
          ? Math.max(1, Math.round(updates.price_inr))
          : prod.price_inr;
      const nextDiscountActive =
        typeof updates.discount_active === 'boolean'
          ? updates.discount_active
          : Boolean(prod.discount_active);
      const rawNextMrp =
        typeof updates.mrp_inr === 'number' && Number.isFinite(updates.mrp_inr)
          ? Math.max(1, Math.round(updates.mrp_inr))
          : prod.mrp_inr;
      const discountCheck = validateProductDiscount({
        priceInr: nextPrice,
        mrpInr: nextDiscountActive ? rawNextMrp : Math.max(nextPrice, rawNextMrp),
        discountActive: nextDiscountActive,
      });
      if (!discountCheck.valid) {
        throw new Error(discountCheck.error || 'Invalid product discount.');
      }
      nextUpdates.price_inr = discountCheck.priceInr;
      nextUpdates.mrp_inr = discountCheck.mrpInr;
      nextUpdates.discount_active = discountCheck.discountActive;
      if ('stock_qty' in updates) {
        if (updates.stock_qty === undefined || updates.stock_qty === null) {
          delete prod.stock_qty;
        } else {
          const stockMeta = resolveStockFromQty(updates.stock_qty, prod.in_stock, Boolean(prod.low_stock));
          nextUpdates.stock_qty = stockMeta.stock_qty;
          nextUpdates.in_stock = stockMeta.in_stock;
          nextUpdates.low_stock = stockMeta.low_stock;
        }
      }
      Object.assign(prod, nextUpdates);
      saveOfflineState(state);
      void saveProductToSupabase(prod);
      return { product: prod };
    });
}

export function deleteShopProduct(id: string) {
  return requestJson(`/api/products/${id}`, {
    method: 'DELETE',
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    state.products = state.products.filter((p) => p.id !== id);
    saveOfflineState(state);
    return { ok: true };
  });
}

export function adminAddShop(payload: {
  name: string;
  complex_id: ComplexId;
  category: string;
  owner_phone: string;
  upi_id?: string;
  upi_name?: string;
  open_time?: string;
  close_time?: string;
}) {
  return requestJson('/api/admin/shops', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    if (payload.upi_id && !isValidUpiId(payload.upi_id)) {
      throw new Error('Enter a valid UPI ID such as shopname@okicici or 9848012345@ybl.');
    }
    const state = loadOfflineState();
    const sameComplexCount = state.shops.filter((s) => s.complex_id === payload.complex_id).length;
    const coords = ensurePointInsideComplex(payload.complex_id, null, sameComplexCount);
    const shop: Shop = {
      id: `shop-c${payload.complex_id}-${Date.now()}`,
      name_i18n: { en: payload.name, te: payload.name, hi: payload.name, ur: payload.name },
      complex_id: payload.complex_id,
      lat: coords.lat,
      lng: coords.lng,
      map_x: payload.complex_id === 1 ? 24 : payload.complex_id === 2 ? 54 : 84,
      map_y: 52,
      category: payload.category || 'Daily Groceries',
      fulfillment_mode: 'shared_rider',
      is_open: true,
      is_approved: true,
      trial_ends_at: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
      commission_pct: state.config.default_commission_pct,
      sla_miss_count: 0,
      owner_phone: normalizePhone(payload.owner_phone),
      upi_id: payload.upi_id?.trim() || `${payload.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'kollurshop'}@okicici`,
      upi_name: payload.upi_name?.trim() || payload.name,
      ...(payload.open_time ? { open_time: payload.open_time } : {}),
      ...(payload.close_time ? { close_time: payload.close_time } : {}),
    };
    state.shops.push(shop);
    saveOfflineState(state);
    return { shop };
  });
}

export function adminPatchShop(
  id: string,
  updates: {
    name?: string;
    complex_id?: ComplexId;
    category?: string;
    owner_phone?: string;
    fulfillment_mode?: 'self' | 'shared_rider';
    holiday_note?: string;
    is_open?: boolean;
    is_approved?: boolean;
    commission_pct?: number;
    upi_id?: string;
    upi_name?: string;
    open_time?: string;
    close_time?: string;
  }
) {
  return requestJson(`/api/admin/shops/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    if (typeof updates.upi_id === 'string' && updates.upi_id.trim() && !isValidUpiId(updates.upi_id)) {
      throw new Error('Enter a valid UPI ID such as shopname@okicici or 9848012345@ybl.');
    }
    const state = loadOfflineState();
    const shop = state.shops.find((s) => s.id === id);
    if (!shop) throw new Error('Shop not found.');
    if (typeof updates.name === 'string' && updates.name.trim()) {
      const cleanName = updates.name.trim();
      shop.name_i18n = { en: cleanName, te: cleanName, hi: cleanName, ur: cleanName };
    }
    Object.assign(shop, updates);
    saveOfflineState(state);
    return { shop };
  });
}

export function adminSaveAllowlist(entry: Partial<StaffAllowlistEntry>): Promise<{ entry: StaffAllowlistEntry }> {
  return requestJson<{ entry: StaffAllowlistEntry }>('/api/admin/allowlist', {
    method: 'POST',
    body: JSON.stringify(entry),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const phone = normalizePhone(entry.phone_e164 || '');
    if (!phone || phone.replace(/\D/g, '').length < 10) {
      throw new Error('Valid 10-digit mobile number and role required.');
    }
    const role = entry.role || 'shop';
    const idx = state.staff_allowlist.findIndex((s) => normalizePhone(s.phone_e164) === phone);
    const prev = idx >= 0 ? state.staff_allowlist[idx] : undefined;
    const isPrimary = phone === '+919030197951';
    const cleanLabel = (entry.label || prev?.label || `${role} staff`).trim();

    let resolvedShopId: string | null = null;
    if (role === 'shop') {
      const owned = state.shops.find((s) => s.owner_phone && normalizePhone(s.owner_phone) === phone);
      resolvedShopId = entry.shop_id || prev?.shop_id || owned?.id || null;
    }

    let resolvedRiderId: string | null = null;
    if (role === 'delivery') {
      const existingRider =
        (entry.rider_id && state.riders.find((r) => r.id === entry.rider_id)) ||
        (prev?.rider_id && state.riders.find((r) => r.id === prev.rider_id)) ||
        state.riders.find((r) => r.phone_e164 && normalizePhone(r.phone_e164) === phone) ||
        state.riders.find((r) => r.name.trim().toLowerCase() === cleanLabel.toLowerCase());
      if (existingRider) {
        existingRider.name = cleanLabel;
        existingRider.phone_e164 = phone;
        if (typeof entry.is_active === 'boolean') existingRider.is_active = entry.is_active;
        resolvedRiderId = existingRider.id;
      } else {
        const slug = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'rider';
        const newRider = {
          id: `rider-${slug}-${Date.now().toString(36).slice(-4)}`,
          name: cleanLabel,
          phone_e164: phone,
          assigned_complex_ids: [1, 2, 3] as ComplexId[],
          cash_limit_inr: 5000,
          is_active: typeof entry.is_active === 'boolean' ? entry.is_active : true,
        };
        state.riders.push(newRider);
        resolvedRiderId = newRider.id;
      }
    }

    let resolvedCode = entry.login_code?.trim() || prev?.login_code || undefined;
    if (!resolvedCode && (role === 'shop' || role === 'delivery')) {
      resolvedCode = `${role === 'shop' ? 's' : 'r'}${Math.floor(1000 + Math.random() * 9000)}`;
    }
    if (resolvedCode && role !== 'admin' && resolvedCode.toLowerCase() === '9963') {
      throw new Error('This login code is reserved. Choose another partner code.');
    }
    if (resolvedCode) {
      const conflict = state.staff_allowlist.find(
        (s) =>
          normalizePhone(s.phone_e164) !== phone &&
          typeof s.login_code === 'string' &&
          s.login_code.trim().toLowerCase() === resolvedCode!.toLowerCase()
      );
      if (conflict) {
        throw new Error(`Partner code "${resolvedCode}" is already assigned to ${conflict.label}.`);
      }
    }

    const next: StaffAllowlistEntry = {
      phone_e164: phone,
      role,
      shop_id: resolvedShopId,
      rider_id: resolvedRiderId,
      label: cleanLabel,
      approved_by: '+919030197951',
      is_active: isPrimary ? true : typeof entry.is_active === 'boolean' ? entry.is_active : prev?.is_active ?? true,
      login_code: resolvedCode,
    };
    if (idx >= 0) state.staff_allowlist[idx] = { ...state.staff_allowlist[idx], ...next };
    else state.staff_allowlist.push(next);
    saveOfflineState(state);
    return { entry: next };
  });
}

export function adminAddRider(payload: {
  name: string;
  phone_e164: string;
  assigned_complex_ids?: ComplexId[];
  cash_limit_inr?: number;
  is_active?: boolean;
}) {
  return requestJson('/api/admin/riders', {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const cleanName = payload.name.trim();
    const phone = normalizePhone(payload.phone_e164);
    if (!cleanName || phone.replace(/\D/g, '').length < 10) {
      throw new Error('Driver name and valid 10-digit phone number are required.');
    }
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'rider';
    const rider = {
      id: `rider-${slug}-${Date.now().toString(36).slice(-4)}`,
      name: cleanName,
      phone_e164: phone,
      assigned_complex_ids:
        payload.assigned_complex_ids && payload.assigned_complex_ids.length > 0
          ? payload.assigned_complex_ids
          : ([1, 2, 3] as ComplexId[]),
      cash_limit_inr: Math.max(500, Math.round(Number(payload.cash_limit_inr || 5000))),
      is_active: payload.is_active !== false,
    };
    state.riders.push(rider);
    saveOfflineState(state);
    return { rider };
  });
}

export function adminPatchRider(
  id: string,
  updates: {
    name?: string;
    phone_e164?: string;
    assigned_complex_ids?: ComplexId[];
    cash_limit_inr?: number;
    is_active?: boolean;
  }
) {
  return requestJson(`/api/admin/riders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const rider = state.riders.find((r) => r.id === id);
    if (!rider) throw new Error('Rider not found.');
    if (typeof updates.name === 'string' && updates.name.trim()) rider.name = updates.name.trim();
    if (typeof updates.phone_e164 === 'string' && updates.phone_e164.trim()) {
      rider.phone_e164 = normalizePhone(updates.phone_e164);
    }
    if (Array.isArray(updates.assigned_complex_ids) && updates.assigned_complex_ids.length > 0) {
      rider.assigned_complex_ids = updates.assigned_complex_ids;
    }
    if (typeof updates.cash_limit_inr === 'number') {
      rider.cash_limit_inr = Math.max(500, Math.round(updates.cash_limit_inr));
    }
    if (typeof updates.is_active === 'boolean') rider.is_active = updates.is_active;
    saveOfflineState(state);
    return { rider };
  });
}

export function adminDeleteRider(id: string) {
  return requestJson(`/api/admin/riders/${id}`, {
    method: 'DELETE',
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    state.riders = state.riders.filter((r) => r.id !== id);
    saveOfflineState(state);
    return { ok: true };
  });
}

export function adminUpdateConfig(config: Partial<PlatformConfig>) {
  return requestJson<{ config: PlatformConfig }>('/api/admin/config', {
    method: 'PATCH',
    body: JSON.stringify(config),
  })
    .then((res) => {
      if (Array.isArray(res?.config?.categories)) {
        void saveCategoriesToSupabase(res.config.categories);
      }
      return res;
    })
    .catch((err) => {
      if (isHttpBusinessError(err)) throw err;
      const state = loadOfflineState();
      state.config = {
        ...state.config,
        ...config,
        categories: Array.isArray(config.categories)
          ? normalizeCategories(config.categories)
          : normalizeCategories(state.config.categories),
        surcharge_adjacent_inr: 0,
        surcharge_far_inr: 0,
      };
      saveOfflineState(state);
      if (Array.isArray(state.config.categories)) {
        void saveCategoriesToSupabase(state.config.categories);
      }
      return { config: state.config };
    });
}

export function adminDeleteAllowlist(phoneE164: string) {
  return requestJson(`/api/admin/allowlist/${encodeURIComponent(phoneE164)}`, {
    method: 'DELETE',
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    const target = normalizePhone(phoneE164);
    state.staff_allowlist = state.staff_allowlist.filter((s) => normalizePhone(s.phone_e164) !== target);
    saveOfflineState(state);
    return { ok: true };
  });
}

export function adminDeleteShop(id: string) {
  return requestJson(`/api/admin/shops/${id}`, {
    method: 'DELETE',
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    state.shops = state.shops.filter((s) => s.id !== id);
    state.products = state.products.filter((p) => p.shop_id !== id);
    saveOfflineState(state);
    return { ok: true };
  });
}

export function adminClearDemoData() {
  return requestJson('/api/admin/clear-demo', {
    method: 'POST',
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    const state = loadOfflineState();
    state.orders = [];
    state.ledger = [];
    saveOfflineState(state);
    return { ok: true };
  });
}

export function adminChangeCode(newCode: string, confirmCode: string) {
  return requestJson('/api/admin/change-code', {
    method: 'POST',
    body: JSON.stringify({ new_code: newCode, confirm_code: confirmCode }),
  }).catch((err) => {
    if (isHttpBusinessError(err)) throw err;
    if (!/^\d{4,12}$/.test(newCode.trim())) throw new Error('Admin code must be 4 to 12 digits.');
    if (newCode.trim() !== confirmCode.trim()) throw new Error('Admin codes do not match.');
    setOfflineAdminCode(newCode.trim());
    return { ok: true };
  });
}

export function updateRiderLocation(payload: {
  lat: number;
  lng: number;
  heading?: number;
  accuracy?: number;
  rider_id?: string;
}): Promise<{
  ok: boolean;
  rider_id: string;
  location: { lat: number; lng: number; heading?: number; accuracy?: number; updated_at: string };
}> {
  return requestJson('/api/rider/location', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminDownloadExport(format: ExportFormat, fallbackState: AppStatePayload): Promise<string> {
  const meta = getExportMeta(format);
  try {
    const headers: Record<string, string> = {};
    if (inMemoryAuthToken) {
      headers.Authorization = `Bearer ${inMemoryAuthToken}`;
    }
    const res = await fetch(resolveApiUrl(`/api/admin/export?format=${encodeURIComponent(format)}`), {
      method: 'GET',
      headers,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('Admin verification required to download exports.');
    }
    if (!res.ok) {
      throw new Error(`Export failed (${res.status}).`);
    }
    const text = await res.text();
    triggerFileDownload(meta.filename, text, meta.mime);
    return meta.filename;
  } catch (err) {
    if (err instanceof Error && /verification required/i.test(err.message)) {
      throw err;
    }
    const content = generateExportContent(format, fallbackState);
    triggerFileDownload(meta.filename, content, meta.mime);
    return meta.filename;
  }
}

export interface WeeklyExportArchiveMeta {
  filename: string;
  format: 'json' | 'csv';
  size_bytes: number;
  created_at: string;
  summary?: {
    total_orders: number;
    delivered_orders: number;
    gross_revenue_inr: number;
    delivery_fees_inr: number;
    shop_payout_inr: number;
    low_stock_products: number;
    out_of_stock_products: number;
  };
}

export interface WeeklyExportStatusResponse {
  schedule: {
    next_run_iso: string;
    next_run_label: string;
    schedule_desc: string;
    webhook_configured: boolean;
    email_configured: boolean;
  };
  archives: WeeklyExportArchiveMeta[];
}

export function adminListWeeklyExports(): Promise<WeeklyExportStatusResponse> {
  return requestJson('/api/admin/weekly-exports', { method: 'GET' });
}

export function adminRunWeeklyExport(): Promise<
  WeeklyExportStatusResponse & {
    ok: boolean;
    json_file: string;
    csv_file: string;
    delivered_webhook: boolean;
    delivered_email: boolean;
  }
> {
  return requestJson('/api/admin/weekly-exports/run', { method: 'POST' });
}

export async function adminDownloadWeeklyExportFile(filename: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const res = await fetch(
    resolveApiUrl(`/api/admin/weekly-exports/${encodeURIComponent(filename)}`),
    { method: 'GET', headers }
  );
  if (!res.ok) {
    throw new Error(`Unable to download ${filename} (${res.status}).`);
  }
  const text = await res.text();
  const mime = filename.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
  triggerFileDownload(filename, text, mime);
}

