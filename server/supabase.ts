import type { CategoryItem, Order, SavedUserProfile, ShopProduct } from '../src/types/schema.ts';

const DEFAULT_SUPABASE_URL = 'https://gopneeeggqqsyahbrgvr.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Fz0qKUZBbP_o3sqjU94jmA_oQq-yydP';

function getSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\/$/, '');
}

function getSupabaseApiKey(): string {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    DEFAULT_SUPABASE_PUBLISHABLE_KEY
  ).trim();
}

async function upsertRows(
  table: string,
  rows: Array<Record<string, unknown>>,
  onConflict = 'id'
): Promise<boolean> {
  const url = getSupabaseUrl();
  const apiKey = getSupabaseApiKey();
  if (!url || !apiKey || rows.length === 0) return false;
  try {
    const res = await fetch(
      `${url}/rest/v1/${encodeURIComponent(table)}?on_conflict=${encodeURIComponent(onConflict)}`,
      {
        method: 'POST',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
        signal: AbortSignal.timeout(6000),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

let kkProductsSupportsDiscountColumn: boolean | null = null;

export const supabaseMirror = {
  isConfigured(): boolean {
    return Boolean(getSupabaseUrl() && getSupabaseApiKey());
  },

  recordImageUpload(params: {
    secureUrl: string;
    folder: string;
    uploadedBy?: string | null;
    refId?: string | null;
  }): Promise<boolean> {
    if (!params.secureUrl || params.secureUrl.startsWith('data:')) {
      return Promise.resolve(false);
    }
    return upsertRows('kk_image_uploads', [
      {
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        secure_url: params.secureUrl,
        folder: params.folder,
        uploaded_by: params.uploadedBy || null,
        ref_id: params.refId || null,
        created_at: new Date().toISOString(),
      },
    ]);
  },

  syncOrder(order: Order): Promise<boolean> {
    return upsertRows('kk_orders', [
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
  },

  async syncProduct(product: ShopProduct): Promise<boolean> {
    return this.syncProductsBatch([product]);
  },

  async syncProductsBatch(products: ShopProduct[]): Promise<boolean> {
    if (!Array.isArray(products) || products.length === 0) return false;
    const nowIso = new Date().toISOString();
    const baseRows = products.map((product) => ({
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
      updated_at: nowIso,
    }));
    if (kkProductsSupportsDiscountColumn === false) {
      return upsertRows('kk_products', baseRows);
    }
    const okWithDiscount = await upsertRows(
      'kk_products',
      baseRows.map((row, idx) => ({ ...row, discount_active: Boolean(products[idx].discount_active) }))
    );
    if (okWithDiscount) {
      kkProductsSupportsDiscountColumn = true;
      return true;
    }
    kkProductsSupportsDiscountColumn = false;
    return upsertRows('kk_products', baseRows);
  },

  syncCategories(categories: CategoryItem[]): Promise<boolean> {
    if (!Array.isArray(categories) || categories.length === 0) {
      return Promise.resolve(false);
    }
    return upsertRows(
      'kk_categories',
      categories.map((cat, idx) => ({
        id: cat.id,
        label: cat.label,
        image_url: cat.image ?? null,
        sort_order: idx,
        updated_at: new Date().toISOString(),
      }))
    );
  },

  syncProfile(profile: SavedUserProfile): Promise<boolean> {
    return upsertRows(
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
  },
};
