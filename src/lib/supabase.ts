import type { CategoryItem, Order, SavedUserProfile, ShopProduct } from '../types/schema';

export const SUPABASE_URL = (
  import.meta.env?.VITE_SUPABASE_URL || 'https://gopneeeggqqsyahbrgvr.supabase.co'
).replace(/\/$/, '');

export const SUPABASE_ANON_KEY =
  import.meta.env?.VITE_SUPABASE_ANON_KEY ||
  import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_Fz0qKUZBbP_o3sqjU94jmA_oQq-yydP';

export const CLOUDINARY_CLOUD_NAME =
  (import.meta.env?.VITE_CLOUDINARY_CLOUD_NAME || 'bda6geek').trim();

export const CLOUDINARY_UPLOAD_PRESET =
  (import.meta.env?.VITE_CLOUDINARY_UPLOAD_PRESET || 'app_uploads').trim();

export const SUPABASE_STORAGE_BUCKET =
  (import.meta.env?.VITE_SUPABASE_STORAGE_BUCKET || '').trim();

async function fetchSupabaseRows<T = Record<string, unknown>>(
  table: string,
  queryString: string,
  timeoutMs = 4000
): Promise<T[] | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || typeof fetch === 'undefined') {
    return null;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?${queryString}`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          Accept: 'application/json',
        },
        ...(controller ? { signal: controller.signal } : {}),
      }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as unknown;
    return Array.isArray(rows) ? (rows as T[]) : null;
  } catch {
    return null;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

export type SupabaseProductPatch = Pick<
  ShopProduct,
  'id' | 'shop_id' | 'name_i18n' | 'category' | 'unit_label' | 'price_inr' | 'mrp_inr' | 'in_stock' | 'thumb_url'
> &
  Partial<Pick<ShopProduct, 'description' | 'discount_active'>>;

let kkProductsSupportsDiscountColumn: boolean | null = null;

export async function fetchProductsFromSupabase(): Promise<SupabaseProductPatch[] | null> {
  const rows = await fetchSupabaseRows<Record<string, unknown>>(
    'kk_products',
    'select=*&order=updated_at.desc'
  );
  if (!rows || rows.length === 0) return null;
  if (kkProductsSupportsDiscountColumn === null) {
    kkProductsSupportsDiscountColumn = rows.some((r) => typeof r.discount_active === 'boolean');
  }
  const mapped: SupabaseProductPatch[] = [];
  for (const r of rows) {
    if (typeof r.id !== 'string' || typeof r.shop_id !== 'string') continue;
    const rawI18n =
      r.name_i18n && typeof r.name_i18n === 'object'
        ? (r.name_i18n as Record<string, string>)
        : {};
    const fallbackName = typeof r.name_en === 'string' && r.name_en.trim() ? r.name_en.trim() : 'Item';
    mapped.push({
      id: r.id,
      shop_id: r.shop_id,
      name_i18n: {
        en: rawI18n.en || fallbackName,
        te: rawI18n.te || rawI18n.en || fallbackName,
        hi: rawI18n.hi || rawI18n.en || fallbackName,
        ur: rawI18n.ur || rawI18n.en || fallbackName,
      },
      category: (typeof r.category === 'string' ? r.category : 'staples') as ShopProduct['category'],
      unit_label: typeof r.unit_label === 'string' ? r.unit_label : '1 pc',
      price_inr: Number(r.price_inr) || 0,
      mrp_inr: Number(r.mrp_inr) || Number(r.price_inr) || 0,
      in_stock: Boolean(r.in_stock),
      thumb_url: typeof r.thumb_url === 'string' ? r.thumb_url : '',
      ...(typeof r.discount_active === 'boolean' ? { discount_active: r.discount_active } : {}),
      ...(typeof r.description === 'string' ? { description: r.description } : {}),
    });
  }
  return mapped.length > 0 ? mapped : null;
}

export async function fetchCategoriesFromSupabase(): Promise<CategoryItem[] | null> {
  const rows = await fetchSupabaseRows<Record<string, unknown>>(
    'kk_categories',
    'select=*&order=sort_order.asc'
  );
  if (!rows || rows.length === 0) return null;
  const mapped: CategoryItem[] = [];
  for (const r of rows) {
    if (typeof r.id !== 'string' || typeof r.label !== 'string') continue;
    mapped.push({
      id: r.id,
      label: r.label,
      ...(typeof r.image_url === 'string' && r.image_url.trim() ? { image: r.image_url } : {}),
    });
  }
  return mapped.length > 0 ? mapped : null;
}

export type SupabaseOrderPatch = Pick<
  Order,
  | 'id'
  | 'order_code'
  | 'idempotency_key'
  | 'customer_id'
  | 'customer_name'
  | 'customer_phone'
  | 'complex_id'
  | 'block_tower'
  | 'flat_no'
  | 'shop_id'
  | 'status'
  | 'subtotal_inr'
  | 'delivery_fee_inr'
  | 'total_inr'
  | 'door_pay_mode'
  | 'items'
  | 'created_at'
> &
  Partial<Pick<Order, 'payment_status' | 'upi_app' | 'payment_screenshot_url' | 'payment_screenshot_at'>>;

export async function fetchOrdersFromSupabase(options?: {
  customerPhone?: string | null;
  includeAll?: boolean;
  limit?: number;
}): Promise<SupabaseOrderPatch[] | null> {
  const limit = Math.max(1, Math.min(200, Math.round(options?.limit ?? 100)));
  const cleanPhone = (options?.customerPhone || '').trim();
  if (!options?.includeAll && !cleanPhone) {
    // Avoid fetching other customers' orders when unauthenticated
    return null;
  }
  const params = new URLSearchParams({
    select: '*',
    order: 'created_at.desc',
    limit: String(limit),
  });
  if (!options?.includeAll && cleanPhone) {
    params.set('customer_phone', `eq.${cleanPhone}`);
  }
  const rows = await fetchSupabaseRows<Record<string, unknown>>('kk_orders', params.toString());
  if (!rows || rows.length === 0) return null;
  const mapped: SupabaseOrderPatch[] = [];
  for (const r of rows) {
    if (typeof r.id !== 'string' || typeof r.shop_id !== 'string') continue;
    mapped.push({
      id: r.id,
      order_code: typeof r.order_code === 'string' ? r.order_code : r.id,
      idempotency_key: typeof r.idempotency_key === 'string' ? r.idempotency_key : r.id,
      customer_id: typeof r.customer_phone === 'string' ? r.customer_phone : '',
      customer_name: typeof r.customer_name === 'string' ? r.customer_name : '',
      customer_phone: typeof r.customer_phone === 'string' ? r.customer_phone : '',
      complex_id: (Number(r.complex_id) || 1) as Order['complex_id'],
      block_tower: typeof r.block_tower === 'string' ? r.block_tower : '',
      flat_no: typeof r.flat_no === 'string' ? r.flat_no : '',
      shop_id: r.shop_id,
      status: (typeof r.status === 'string' ? r.status : 'placed') as Order['status'],
      subtotal_inr: Number(r.subtotal_inr) || 0,
      delivery_fee_inr: Number(r.delivery_fee_inr) || 0,
      total_inr: Number(r.total_inr) || 0,
      door_pay_mode: (typeof r.door_pay_mode === 'string' ? r.door_pay_mode : 'cash') as Order['door_pay_mode'],
      payment_status: (typeof r.payment_status === 'string' ? r.payment_status : undefined) as Order['payment_status'],
      upi_app: (typeof r.upi_app === 'string' ? r.upi_app : undefined) as Order['upi_app'],
      payment_screenshot_url:
        typeof r.payment_screenshot_url === 'string' ? r.payment_screenshot_url : undefined,
      payment_screenshot_at:
        typeof r.payment_screenshot_at === 'string' ? r.payment_screenshot_at : undefined,
      items: Array.isArray(r.items) ? (r.items as Order['items']) : [],
      created_at: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
    });
  }
  return mapped.length > 0 ? mapped : null;
}

export interface SupabaseDirectSnapshot {
  products: SupabaseProductPatch[] | null;
  categories: CategoryItem[] | null;
  orders: SupabaseOrderPatch[] | null;
}

export async function fetchSupabaseDirectSnapshot(options?: {
  customerPhone?: string | null;
  includeAllOrders?: boolean;
}): Promise<SupabaseDirectSnapshot> {
  const [products, categories, orders] = await Promise.all([
    fetchProductsFromSupabase(),
    fetchCategoriesFromSupabase(),
    fetchOrdersFromSupabase({
      customerPhone: options?.customerPhone,
      includeAll: options?.includeAllOrders,
    }),
  ]);
  return { products, categories, orders };
}

async function upsertSupabaseRows(
  table: string,
  rows: Array<Record<string, unknown>>,
  onConflict = 'id'
): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || rows.length === 0 || typeof fetch === 'undefined') {
    return false;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 7000)
      : null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?on_conflict=${encodeURIComponent(onConflict)}`,
      {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
        ...(controller ? { signal: controller.signal } : {}),
      }
    );
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

export async function recordCloudinaryUploadToSupabase(params: {
  secureUrl: string;
  folder: 'products' | 'proofs' | 'categories';
  uploadedBy?: string | null;
  refId?: string | null;
}): Promise<boolean> {
  const cleanUrl = (params.secureUrl || '').trim();
  if (!cleanUrl || cleanUrl.startsWith('data:')) return false;
  const id = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return upsertSupabaseRows('kk_image_uploads', [
    {
      id,
      secure_url: cleanUrl,
      folder: params.folder,
      uploaded_by: params.uploadedBy || null,
      ref_id: params.refId || null,
      created_at: new Date().toISOString(),
    },
  ]);
}

export async function saveOrderToSupabase(order: Order): Promise<boolean> {
  if (!order?.id) return false;
  return upsertSupabaseRows('kk_orders', [
    {
      id: order.id,
      order_code: order.order_code,
      idempotency_key: order.idempotency_key,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      complex_id: order.complex_id,
      block_tower: order.block_tower,
      flat_no: order.flat_no,
      shop_id: order.shop_id,
      status: order.status,
      subtotal_inr: order.subtotal_inr,
      delivery_fee_inr: order.delivery_fee_inr,
      total_inr: order.total_inr,
      door_pay_mode: order.door_pay_mode,
      payment_status: order.payment_status ?? null,
      upi_app: order.upi_app ?? null,
      payment_screenshot_url: order.payment_screenshot_url ?? null,
      payment_screenshot_at: order.payment_screenshot_at ?? null,
      items: order.items,
      created_at: order.created_at,
      updated_at: new Date().toISOString(),
    },
  ]);
}

export async function saveProductToSupabase(product: ShopProduct): Promise<boolean> {
  if (!product?.id) return false;
  const baseRow = {
    id: product.id,
    shop_id: product.shop_id,
    name_en: product.name_i18n?.en || 'Item',
    name_i18n: product.name_i18n,
    category: product.category,
    unit_label: product.unit_label,
    price_inr: product.price_inr,
    mrp_inr: product.mrp_inr,
    in_stock: product.in_stock,
    thumb_url: product.thumb_url,
    description: product.description ?? null,
    updated_at: new Date().toISOString(),
  };
  if (kkProductsSupportsDiscountColumn === false) {
    return upsertSupabaseRows('kk_products', [baseRow]);
  }
  if (kkProductsSupportsDiscountColumn === null) {
    const probe = await fetchSupabaseRows<Record<string, unknown>>('kk_products', 'select=*&limit=1');
    if (probe && probe.length > 0 && typeof probe[0]?.discount_active === 'boolean') {
      kkProductsSupportsDiscountColumn = true;
    } else {
      kkProductsSupportsDiscountColumn = false;
      return upsertSupabaseRows('kk_products', [baseRow]);
    }
  }
  const okWithDiscount = await upsertSupabaseRows('kk_products', [
    { ...baseRow, discount_active: Boolean(product.discount_active) },
  ]);
  if (okWithDiscount) {
    kkProductsSupportsDiscountColumn = true;
    return true;
  }
  kkProductsSupportsDiscountColumn = false;
  return upsertSupabaseRows('kk_products', [baseRow]);
}

export async function saveCategoriesToSupabase(categories: CategoryItem[]): Promise<boolean> {
  if (!Array.isArray(categories) || categories.length === 0) return false;
  return upsertSupabaseRows(
    'kk_categories',
    categories.map((cat, idx) => ({
      id: cat.id,
      label: cat.label,
      image_url: cat.image ?? null,
      sort_order: idx,
      updated_at: new Date().toISOString(),
    }))
  );
}

export async function saveProfileToSupabase(profile: SavedUserProfile): Promise<boolean> {
  if (!profile?.phone_e164) return false;
  return upsertSupabaseRows(
    'kk_profiles',
    [
      {
        phone_e164: profile.phone_e164,
        full_name: profile.full_name || '',
        complex_id: profile.complex_id,
        block_tower: profile.block_tower || '',
        flat_no: profile.flat_no || '',
        preferred_lang: profile.preferred_lang || 'en',
        updated_at: profile.updated_at || new Date().toISOString(),
      },
    ],
    'phone_e164'
  );
}
