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
  return upsertSupabaseRows('kk_products', [
    {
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
    },
  ]);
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
