import type {
  AppStatePayload,
  ComplexId,
  DoorPayMode,
  Language,
  Order,
  OrderStatus,
  PlatformConfig,
  PortalRole,
  SavedUserProfile,
  SettlementStatus,
  ShopProduct,
  StaffAllowlistEntry,
} from '../types/schema';

const API_BASE = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return API_BASE ? `${API_BASE}${url}` : url;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const res = await fetch(resolveApiUrl(url), {
    ...options,
    headers,
  });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error(`Unexpected response from server (${res.status})`);
  }
  const body = await res.json();
  if (!res.ok) {
    throw new Error((body as { error?: string }).error || `Request failed (${res.status})`);
  }
  return body as T;
}

export async function fetchAppState(): Promise<AppStatePayload> {
  const data = await requestJson<AppStatePayload>('/api/state');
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
  return data;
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

export function verifyOtpLogin(
  phone: string,
  otp: string,
  adminCode?: string
): Promise<OtpLoginResponse> {
  return requestJson('/api/auth/otp', {
    method: 'POST',
    body: JSON.stringify({ phone, otp, ...(adminCode ? { admin_code: adminCode } : {}) }),
  });
}

export function claimInitialAdminCode(
  phone: string,
  otp: string,
  newCode: string,
  confirmCode: string
): Promise<Extract<OtpLoginResponse, { status: 'authenticated' }>> {
  return requestJson('/api/auth/admin/setup', {
    method: 'POST',
    body: JSON.stringify({ phone, otp, new_code: newCode, confirm_code: confirmCode }),
  });
}

export function fetchCurrentSession(): Promise<CurrentSessionResponse> {
  return requestJson<CurrentSessionResponse>('/api/auth/me');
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
  booked_note_inr: number | null;
}): Promise<{ order: Order; duplicate: boolean }> {
  return requestJson('/api/orders/place', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateOrderStatus(orderId: string, status: OrderStatus, note?: string): Promise<{ order: Order }> {
  return requestJson(`/api/orders/${orderId}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, note }),
  });
}

export function markOrderItemOOS(orderId: string, itemId: string): Promise<{ order: Order }> {
  return requestJson(`/api/orders/${orderId}/item-oos`, {
    method: 'POST',
    body: JSON.stringify({ item_id: itemId }),
  });
}

export function toggleRiderNoChangeQr(orderId: string, requested: boolean): Promise<{ order: Order }> {
  return requestJson(`/api/orders/${orderId}/no-change-qr`, {
    method: 'POST',
    body: JSON.stringify({ requested }),
  });
}

export function settleLedgerEntry(ledgerId: string, status: SettlementStatus) {
  return requestJson(`/api/ledger/${ledgerId}/settle`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
}

export function createShopProduct(product: Partial<ShopProduct>) {
  return requestJson('/api/products', {
    method: 'POST',
    body: JSON.stringify(product),
  });
}

export function patchShopProduct(id: string, updates: Partial<Pick<ShopProduct, 'price_inr' | 'in_stock' | 'unit_label'>>) {
  return requestJson(`/api/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export function deleteShopProduct(id: string) {
  return requestJson(`/api/products/${id}`, {
    method: 'DELETE',
  });
}

export function adminAddShop(payload: { name: string; complex_id: ComplexId; category: string; owner_phone: string }) {
  return requestJson('/api/admin/shops', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function adminPatchShop(id: string, updates: { is_open?: boolean; is_approved?: boolean; commission_pct?: number }) {
  return requestJson(`/api/admin/shops/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export function adminSaveAllowlist(entry: Partial<StaffAllowlistEntry>) {
  return requestJson('/api/admin/allowlist', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export function adminPatchRider(id: string, updates: { cash_limit_inr?: number; is_active?: boolean }) {
  return requestJson(`/api/admin/riders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export function adminUpdateConfig(config: Partial<PlatformConfig>) {
  return requestJson('/api/admin/config', {
    method: 'PATCH',
    body: JSON.stringify(config),
  });
}

export function adminDeleteAllowlist(phoneE164: string) {
  return requestJson(`/api/admin/allowlist/${encodeURIComponent(phoneE164)}`, {
    method: 'DELETE',
  });
}

export function adminDeleteShop(id: string) {
  return requestJson(`/api/admin/shops/${id}`, {
    method: 'DELETE',
  });
}

export function adminClearDemoData() {
  return requestJson('/api/admin/clear-demo', {
    method: 'POST',
  });
}

export function adminChangeCode(newCode: string, confirmCode: string) {
  return requestJson('/api/admin/change-code', {
    method: 'POST',
    body: JSON.stringify({ new_code: newCode, confirm_code: confirmCode }),
  });
}

