-- Kollur Kart Supabase PostgreSQL schema for persistent form records & Cloudinary image URLs
-- Run this once in your Supabase SQL Editor (https://supabase.com/dashboard/project/_/sql)

CREATE TABLE IF NOT EXISTS public.kk_image_uploads (
  id TEXT PRIMARY KEY,
  secure_url TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT 'products',
  uploaded_by TEXT,
  ref_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kk_image_uploads_folder ON public.kk_image_uploads(folder, created_at DESC);

CREATE TABLE IF NOT EXISTS public.kk_orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL,
  idempotency_key TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  complex_id SMALLINT NOT NULL DEFAULT 1,
  block_tower TEXT NOT NULL DEFAULT '',
  flat_no TEXT NOT NULL DEFAULT '',
  shop_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed',
  subtotal_inr INTEGER NOT NULL DEFAULT 0,
  delivery_fee_inr INTEGER NOT NULL DEFAULT 0,
  total_inr INTEGER NOT NULL DEFAULT 0,
  door_pay_mode TEXT NOT NULL DEFAULT 'cash',
  payment_status TEXT,
  upi_app TEXT,
  payment_screenshot_url TEXT,
  payment_screenshot_at TIMESTAMPTZ,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kk_orders_created ON public.kk_orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kk_orders_phone ON public.kk_orders(customer_phone);

CREATE TABLE IF NOT EXISTS public.kk_products (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_i18n JSONB NOT NULL DEFAULT '{}'::jsonb,
  category TEXT NOT NULL DEFAULT 'staples',
  unit_label TEXT NOT NULL DEFAULT '1 unit',
  price_inr INTEGER NOT NULL DEFAULT 0,
  mrp_inr INTEGER NOT NULL DEFAULT 0,
  discount_active BOOLEAN NOT NULL DEFAULT FALSE,
  in_stock BOOLEAN NOT NULL DEFAULT TRUE,
  thumb_url TEXT NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kk_products_shop ON public.kk_products(shop_id);

CREATE TABLE IF NOT EXISTS public.kk_categories (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  image_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.kk_profiles (
  phone_e164 TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  complex_id SMALLINT NOT NULL DEFAULT 1,
  block_tower TEXT NOT NULL DEFAULT '',
  flat_no TEXT NOT NULL DEFAULT '',
  preferred_lang TEXT NOT NULL DEFAULT 'en',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security (RLS) with clean public API access policies for the APK & web app
ALTER TABLE public.kk_image_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kk_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kk_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kk_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kk_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kk_image_uploads_all" ON public.kk_image_uploads;
CREATE POLICY "kk_image_uploads_all" ON public.kk_image_uploads
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "kk_orders_all" ON public.kk_orders;
CREATE POLICY "kk_orders_all" ON public.kk_orders
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "kk_products_all" ON public.kk_products;
CREATE POLICY "kk_products_all" ON public.kk_products
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "kk_categories_all" ON public.kk_categories;
CREATE POLICY "kk_categories_all" ON public.kk_categories
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "kk_profiles_all" ON public.kk_profiles;
CREATE POLICY "kk_profiles_all" ON public.kk_profiles
  FOR ALL USING (true) WITH CHECK (true);

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.kk_image_uploads TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.kk_orders TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.kk_products TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.kk_categories TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.kk_profiles TO anon, authenticated, service_role;
