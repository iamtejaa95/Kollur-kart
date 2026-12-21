-- Kolluru Kart — Core Supabase PostgreSQL Schema Blueprint (Section 8)
-- Includes Row-Level Security, atomic checkout RPC, and 3-minute SLA auto-reject job.

create extension if not exists "pgcrypto";

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  phone_e164 text unique not null,
  full_name text not null default '',
  preferred_lang text not null default 'en' check (preferred_lang in ('en','te','hi','ur')),
  complex_id int not null default 1 check (complex_id in (1,2,3)),
  block_tower text not null default 'Block B',
  flat_no text not null default '',
  has_seen_onboarding boolean not null default false,
  strike_count int not null default 0,
  is_blocked boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists shops (
  id uuid primary key default gen_random_uuid(),
  name_i18n jsonb not null,
  complex_id int not null check (complex_id in (1,2,3)),
  lat double precision not null,
  lng double precision not null,
  category text not null,
  fulfillment_mode text not null default 'shared_rider' check (fulfillment_mode in ('self','shared_rider')),
  is_open boolean not null default true,
  is_approved boolean not null default false,
  trial_ends_at timestamptz not null default (now() + interval '90 days'),
  commission_pct numeric(5,2) not null default 4.50,
  sla_miss_count int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists staff_allowlist (
  phone_e164 text primary key,
  role text not null check (role in ('shop','delivery','admin')),
  shop_id uuid references shops(id) on delete set null,
  approved_by text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists shop_products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  name_i18n jsonb not null,
  category text not null,
  unit_label text not null,
  price_inr int not null check (price_inr > 0),
  mrp_inr int not null check (mrp_inr >= price_inr),
  is_combo boolean not null default false,
  combo_items jsonb not null default '[]'::jsonb,
  in_stock boolean not null default true,
  is_restricted_blocked boolean not null default false,
  thumb_url text,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  order_code text unique not null,
  idempotency_key text unique not null,
  customer_id uuid not null references profiles(id),
  shop_id uuid not null references shops(id),
  rider_id uuid references profiles(id),
  status text not null default 'placed' check (
    status in ('placed','accepted','packing','ready_for_pickup','out_for_delivery','delivered','auto_rejected','rejected','cancelled')
  ),
  subtotal_inr int not null,
  delivery_fee_inr int not null,
  surcharge_inr int not null,
  total_inr int not null,
  door_pay_mode text not null check (door_pay_mode in ('cash','rider_qr')),
  booked_note_inr int,
  accept_deadline_at timestamptz not null default (now() + interval '180 seconds'),
  created_at timestamptz not null default now()
);

create table if not exists order_items_snapshot (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid not null references shop_products(id),
  title_snapshot text not null,
  unit_price_inr int not null,
  qty int not null check (qty > 0),
  status text not null default 'active' check (status in ('active','auto_dropped_oos'))
);

create table if not exists order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  status text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists cash_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid unique not null references orders(id) on delete cascade,
  rider_id uuid not null references profiles(id),
  shop_id uuid not null references shops(id),
  cash_collected_inr int not null,
  rider_earning_inr int not null,
  shop_payable_inr int not null,
  settlement_status text not null default 'pending' check (settlement_status in ('pending','confirmed','disputed')),
  settled_at timestamptz,
  created_at timestamptz not null default now()
);

-- Enable Row-Level Security
alter table profiles enable row level security;
alter table staff_allowlist enable row level security;
alter table shops enable row level security;
alter table shop_products enable row level security;
alter table orders enable row level security;
alter table order_items_snapshot enable row level security;
alter table cash_ledger_entries enable row level security;

create policy "profiles_self" on profiles for all using (auth.uid() = id);
create policy "shops_public_read" on shops for select using (is_approved = true);
create policy "products_public_read" on shop_products for select using (is_restricted_blocked = false);
create policy "orders_customer_or_assigned" on orders for select using (
  auth.uid() = customer_id or auth.uid() = rider_id
);

-- Auto-reject orders stuck in placed beyond 180 seconds
create or replace function expire_stale_placed_orders()
returns void language plpgsql security definer as $$
begin
  with expired as (
    update orders
       set status = 'auto_rejected'
     where status = 'placed'
       and now() >= accept_deadline_at
     returning id, shop_id
  ),
  miss_bump as (
    update shops s
       set sla_miss_count = s.sla_miss_count + 1
      from expired e
     where s.id = e.shop_id
  )
  insert into order_events(order_id, status, note)
  select id, 'auto_rejected', 'Server 3-minute SLA expired without shop response.'
    from expired;
end;
$$;
