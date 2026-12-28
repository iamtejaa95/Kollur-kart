import pg from 'pg';
import { createSeedState } from '../src/data/seed.ts';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_CONFIG,
  DEFAULT_COUPONS,
  isValidTimeHHMM,
  normalizeCategories,
  normalizeLayoutConfig,
} from '../src/lib/economics.ts';
import { ensurePointInsideComplex } from '../src/lib/mapCoords.ts';
import { buildPgPoolOptions } from '../src/lib/supabasePool.ts';
import { isValidUpiId, normalizeDoorPayMode } from '../src/lib/upi.ts';
import {
  CircuitBreaker,
  decryptText,
  encryptText,
  hashSecretCode,
  logJson,
  verifySecretCode,
} from './security.ts';
import type {
  AppStatePayload,
  CashLedgerEntry,
  ComplexId,
  MilkSubscription,
  Order,
  OrderEvent,
  OrderItemSnapshot,
  PlatformConfig,
  PortalRole,
  RiderProfile,
  SavedUserProfile,
  Shop,
  ShopProduct,
  StaffAllowlistEntry,
} from '../src/types/schema.ts';

const { Pool } = pg;

export interface RefreshTokenRow {
  token_hash: string;
  phone_e164: string;
  role: PortalRole;
  expires_at: number;
  created_at: string;
}

export interface AdminSecretRow {
  id: string;
  hash: string;
  updated_at: string;
}

export class NeonDatabase {
  private pool: pg.Pool | null = null;
  private ready = false;
  private lastError: string | null = null;
  private breaker = new CircuitBreaker(4, 15_000);
  private readonly connectionString: string;
  private readonly masterSecret: string;

  constructor(connectionString: string | undefined, masterSecret: string) {
    this.connectionString = (connectionString || '').trim();
    this.masterSecret = masterSecret;
  }

  isConfigured(): boolean {
    return /^postgres(ql)?:\/\//i.test(this.connectionString);
  }

  isConnected(): boolean {
    return this.ready && this.pool !== null && !this.breaker.isOpen();
  }

  getPool(): pg.Pool | null {
    return this.pool;
  }

  getStatus(): {
    configured: boolean;
    connected: boolean;
    circuit_open: boolean;
    last_error: string | null;
  } {
    return {
      configured: this.isConfigured(),
      connected: this.isConnected(),
      circuit_open: this.breaker.isOpen(),
      last_error: this.lastError,
    };
  }

  async init(): Promise<boolean> {
    if (!this.isConfigured()) {
      this.lastError = 'DATABASE_URL not configured';
      logJson('warn', 'db_not_configured', { fallback: 'local_file' });
      return false;
    }
    try {
      const poolCfg = buildPgPoolOptions(this.connectionString, {
        PGSSLMODE: process.env.PGSSLMODE,
        PGSSL_REJECT_UNAUTHORIZED: process.env.PGSSL_REJECT_UNAUTHORIZED,
      });
      this.pool = new Pool({
        connectionString: this.connectionString,
        ssl: poolCfg.ssl,
        max: poolCfg.max,
        idleTimeoutMillis: poolCfg.idleTimeoutMillis,
        connectionTimeoutMillis: poolCfg.connectionTimeoutMillis,
        query_timeout: poolCfg.query_timeout,
        ...(poolCfg.statement_timeout !== undefined
          ? { statement_timeout: poolCfg.statement_timeout }
          : {}),
      });

      this.pool.on('error', (err) => {
        this.breaker.recordFailure();
        this.lastError = err.message;
        logJson('error', 'db_pool_error', { error: err.message });
      });

      await this.pool.query('SELECT 1');
      await this.runMigrations();
      await this.seedIfEmpty();
      this.ready = true;
      this.lastError = null;
      this.breaker.recordSuccess();
      logJson('info', 'db_connected', { engine: poolCfg.poolMode });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.ready = false;
      this.lastError = msg;
      this.breaker.recordFailure();
      logJson('error', 'db_init_failed', { error: msg });
      return false;
    }
  }

  async ping(): Promise<boolean> {
    if (!this.pool || this.breaker.isOpen()) return false;
    try {
      await this.pool.query('SELECT 1');
      this.breaker.recordSuccess();
      this.ready = true;
      this.lastError = null;
      return true;
    } catch (err) {
      this.breaker.recordFailure();
      this.lastError = err instanceof Error ? err.message : String(err);
      return false;
    }
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end().catch(() => {});
      this.pool = null;
      this.ready = false;
    }
  }

  private async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params: unknown[] = []
  ): Promise<pg.QueryResult<T>> {
    if (!this.pool) throw new Error('Database pool not initialized.');
    if (this.breaker.isOpen()) throw new Error('Database temporarily unavailable (circuit open).');
    try {
      const res = await this.pool.query<T>(text, params);
      this.breaker.recordSuccess();
      return res;
    } catch (err) {
      this.breaker.recordFailure();
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  async withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool) throw new Error('Database pool not initialized.');
    if (this.breaker.isOpen()) throw new Error('Database temporarily unavailable (circuit open).');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      this.breaker.recordSuccess();
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      this.breaker.recordFailure();
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      client.release();
    }
  }

  private async runMigrations(): Promise<void> {
    await this.query(`
      CREATE SEQUENCE IF NOT EXISTS kk_order_code_seq START WITH 1042;

      CREATE TABLE IF NOT EXISTS platform_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS shops (
        id TEXT PRIMARY KEY,
        name_i18n JSONB NOT NULL,
        complex_id SMALLINT NOT NULL CHECK (complex_id IN (1, 2, 3)),
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        map_x DOUBLE PRECISION NOT NULL DEFAULT 24,
        map_y DOUBLE PRECISION NOT NULL DEFAULT 52,
        category TEXT NOT NULL DEFAULT 'Daily Groceries',
        fulfillment_mode TEXT NOT NULL DEFAULT 'shared_rider',
        is_open BOOLEAN NOT NULL DEFAULT TRUE,
        is_approved BOOLEAN NOT NULL DEFAULT TRUE,
        trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '90 days',
        commission_pct NUMERIC(5,2) NOT NULL DEFAULT 5,
        sla_miss_count INTEGER NOT NULL DEFAULT 0,
        owner_phone TEXT NOT NULL,
        upi_id TEXT,
        upi_name TEXT,
        holiday_note TEXT,
        open_time TEXT,
        close_time TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS riders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone_e164 TEXT NOT NULL,
        assigned_complex_ids JSONB NOT NULL DEFAULT '[1,2,3]'::jsonb,
        cash_limit_inr INTEGER NOT NULL DEFAULT 5000,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_lat DOUBLE PRECISION,
        last_lng DOUBLE PRECISION,
        last_location_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name_i18n JSONB NOT NULL,
        category TEXT NOT NULL,
        unit_label TEXT NOT NULL,
        price_inr INTEGER NOT NULL CHECK (price_inr > 0),
        mrp_inr INTEGER NOT NULL CHECK (mrp_inr > 0),
        is_combo BOOLEAN NOT NULL DEFAULT FALSE,
        combo_items JSONB NOT NULL DEFAULT '[]'::jsonb,
        in_stock BOOLEAN NOT NULL DEFAULT TRUE,
        low_stock BOOLEAN NOT NULL DEFAULT FALSE,
        stock_qty INTEGER,
        is_milk BOOLEAN NOT NULL DEFAULT FALSE,
        monthly_sub_price_inr INTEGER,
        is_restricted_blocked BOOLEAN NOT NULL DEFAULT FALSE,
        thumb_url TEXT NOT NULL,
        description TEXT,
        likes_count INTEGER NOT NULL DEFAULT 0,
        sort_order BIGSERIAL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE products ADD COLUMN IF NOT EXISTS stock_qty INTEGER;
      ALTER TABLE products ADD COLUMN IF NOT EXISTS discount_active BOOLEAN NOT NULL DEFAULT FALSE;
      CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);
      CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category);
      CREATE INDEX IF NOT EXISTS idx_products_shop_cat_stock ON products(shop_id, category, in_stock);

      CREATE TABLE IF NOT EXISTS staff_allowlist (
        phone_e164 TEXT PRIMARY KEY,
        role TEXT NOT NULL CHECK (role IN ('shop', 'delivery', 'admin')),
        shop_id TEXT,
        rider_id TEXT,
        label TEXT NOT NULL,
        approved_by TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        login_code_hash TEXT,
        login_code_enc TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        order_code TEXT NOT NULL UNIQUE,
        idempotency_key TEXT NOT NULL UNIQUE,
        customer_id TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        complex_id SMALLINT NOT NULL,
        block_tower TEXT NOT NULL,
        flat_no TEXT NOT NULL,
        shop_id TEXT NOT NULL,
        rider_id TEXT,
        rider_location JSONB,
        status TEXT NOT NULL,
        subtotal_inr INTEGER NOT NULL,
        delivery_fee_inr INTEGER NOT NULL,
        surcharge_inr INTEGER NOT NULL DEFAULT 0,
        surge_fee_inr INTEGER NOT NULL DEFAULT 0,
        discount_inr INTEGER NOT NULL DEFAULT 0,
        coupon_code TEXT,
        total_inr INTEGER NOT NULL,
        door_pay_mode TEXT NOT NULL,
        payment_status TEXT,
        payment_confirm_source TEXT,
        payment_screenshot_url TEXT,
        payment_screenshot_at TIMESTAMPTZ,
        upi_app TEXT,
        paid_at TIMESTAMPTZ,
        payment_ref TEXT,
        booked_note_inr INTEGER,
        rider_no_change_qr_requested BOOLEAN NOT NULL DEFAULT FALSE,
        delivery_pin TEXT,
        delivery_slot TEXT,
        delivery_instructions JSONB NOT NULL DEFAULT '[]'::jsonb,
        delivery_note TEXT,
        rating JSONB,
        accept_deadline_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone);
      CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders(customer_phone, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_orders_shop ON orders(shop_id);
      CREATE INDEX IF NOT EXISTS idx_orders_shop_status ON orders(shop_id, status);
      CREATE INDEX IF NOT EXISTS idx_orders_rider ON orders(rider_id);
      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
      CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at DESC);

      CREATE TABLE IF NOT EXISTS order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL,
        title_snapshot TEXT NOT NULL,
        unit_label TEXT NOT NULL,
        unit_price_inr INTEGER NOT NULL,
        qty INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
      );
      CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

      CREATE TABLE IF NOT EXISTS order_events (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        note TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id);

      CREATE TABLE IF NOT EXISTS cash_ledger (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL UNIQUE,
        order_code TEXT NOT NULL,
        rider_id TEXT NOT NULL,
        shop_id TEXT NOT NULL,
        cash_collected_inr INTEGER NOT NULL,
        rider_earning_inr INTEGER NOT NULL,
        shop_payable_inr INTEGER NOT NULL,
        settlement_status TEXT NOT NULL DEFAULT 'pending',
        settled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_ledger_created ON cash_ledger(created_at DESC);

      CREATE TABLE IF NOT EXISTS milk_subscriptions (
        id TEXT PRIMARY KEY,
        customer_phone TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_title TEXT NOT NULL,
        shop_id TEXT NOT NULL,
        qty INTEGER NOT NULL,
        months INTEGER NOT NULL DEFAULT 1,
        slot TEXT NOT NULL,
        unit_price_inr INTEGER NOT NULL,
        monthly_price_inr INTEGER,
        total_amount_inr INTEGER,
        advance_pct INTEGER,
        upfront_amount_inr INTEGER,
        payment_mode TEXT,
        payment_status TEXT,
        upi_app TEXT,
        payment_ref TEXT,
        starts_on TEXT,
        ends_on TEXT,
        complex_id SMALLINT NOT NULL,
        block_tower TEXT NOT NULL,
        flat_no TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS user_profiles (
        phone_e164 TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        preferred_lang TEXT NOT NULL DEFAULT 'en',
        complex_id SMALLINT NOT NULL DEFAULT 1,
        block_tower TEXT NOT NULL DEFAULT 'Block 1',
        flat_no TEXT NOT NULL DEFAULT '',
        is_inside_kolluru_2bhk BOOLEAN NOT NULL DEFAULT TRUE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS admin_secrets (
        id TEXT PRIMARY KEY,
        hash TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        token_hash TEXT PRIMARY KEY,
        phone_e164 TEXT NOT NULL,
        role TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_refresh_expires ON refresh_tokens(expires_at);

      CREATE TABLE IF NOT EXISTS revoked_tokens (
        token_hash TEXT PRIMARY KEY,
        expires_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS otp_codes (
        phone_e164 TEXT PRIMARY KEY,
        code_hash TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  private async seedIfEmpty(): Promise<void> {
    const countRes = await this.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM shops');
    const cfgRes = await this.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM platform_config');
    const allowRes = await this.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM staff_allowlist');

    const seed = createSeedState();

    if (Number(cfgRes.rows[0]?.cnt || 0) === 0) {
      const normalizedConfig: PlatformConfig = {
        ...DEFAULT_CONFIG,
        ...seed.config,
        surcharge_adjacent_inr: 0,
        surcharge_far_inr: 0,
        coupons: Array.isArray(seed.config.coupons) ? seed.config.coupons : [...DEFAULT_COUPONS],
        categories: normalizeCategories(seed.config.categories || DEFAULT_CATEGORIES),
        layout: normalizeLayoutConfig(seed.config.layout),
      };
      await this.query(
        'INSERT INTO platform_config (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO NOTHING',
        [JSON.stringify(normalizedConfig)]
      );
    }

    if (Number(countRes.rows[0]?.cnt || 0) === 0) {
      await this.withTransaction(async (client) => {
        if (seed.shops.length > 0) {
          const cols = 20;
          const shopValues: unknown[] = [];
          const shopPlaceholders = seed.shops.map((shop, i) => {
            const inside = ensurePointInsideComplex(shop.complex_id, { lat: shop.lat, lng: shop.lng }, i);
            const upiId = isValidUpiId(shop.upi_id)
              ? shop.upi_id
              : `${shop.id.replace(/[^a-z0-9]/gi, '').toLowerCase()}@okicici`;
            const base = i * cols;
            shopValues.push(
              shop.id,
              JSON.stringify(shop.name_i18n),
              shop.complex_id,
              inside.lat,
              inside.lng,
              shop.map_x,
              shop.map_y,
              shop.category,
              shop.fulfillment_mode,
              shop.is_open,
              shop.is_approved,
              shop.trial_ends_at,
              shop.commission_pct,
              shop.sla_miss_count,
              shop.owner_phone,
              upiId,
              shop.upi_name || shop.name_i18n.en,
              shop.holiday_note || null,
              isValidTimeHHMM(shop.open_time) ? shop.open_time : null,
              isValidTimeHHMM(shop.close_time) ? shop.close_time : null
            );
            return `($${base + 1},$${base + 2}::jsonb,$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11},$${base + 12},$${base + 13},$${base + 14},$${base + 15},$${base + 16},$${base + 17},$${base + 18},$${base + 19},$${base + 20})`;
          });
          await client.query(
            `INSERT INTO shops (
              id, name_i18n, complex_id, lat, lng, map_x, map_y, category, fulfillment_mode,
              is_open, is_approved, trial_ends_at, commission_pct, sla_miss_count,
              owner_phone, upi_id, upi_name, holiday_note, open_time, close_time
            ) VALUES ${shopPlaceholders.join(',')} ON CONFLICT (id) DO NOTHING`,
            shopValues
          );
        }

        if (seed.riders.length > 0) {
          const cols = 6;
          const riderValues: unknown[] = [];
          const riderPlaceholders = seed.riders.map((r, i) => {
            const base = i * cols;
            riderValues.push(
              r.id,
              r.name,
              r.phone_e164,
              JSON.stringify(r.assigned_complex_ids),
              r.cash_limit_inr,
              r.is_active
            );
            return `($${base + 1},$${base + 2},$${base + 3},$${base + 4}::jsonb,$${base + 5},$${base + 6})`;
          });
          await client.query(
            `INSERT INTO riders (id, name, phone_e164, assigned_complex_ids, cash_limit_inr, is_active)
             VALUES ${riderPlaceholders.join(',')}
             ON CONFLICT (id) DO NOTHING`,
            riderValues
          );
        }

        if (seed.products.length > 0) {
          const cols = 17;
          const prodValues: unknown[] = [];
          const prodPlaceholders = seed.products.map((p, i) => {
            const base = i * cols;
            prodValues.push(
              p.id,
              p.shop_id,
              JSON.stringify(p.name_i18n),
              p.category,
              p.unit_label,
              p.price_inr,
              p.mrp_inr,
              Boolean(p.is_combo),
              JSON.stringify(p.combo_items || []),
              p.in_stock !== false,
              Boolean(p.low_stock),
              Boolean(p.is_milk),
              p.monthly_sub_price_inr ?? null,
              Boolean(p.is_restricted_blocked),
              p.thumb_url,
              p.description ?? null,
              p.likes_count ?? 0
            );
            return `($${base + 1},$${base + 2},$${base + 3}::jsonb,$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9}::jsonb,$${base + 10},$${base + 11},$${base + 12},$${base + 13},$${base + 14},$${base + 15},$${base + 16},$${base + 17})`;
          });
          await client.query(
            `INSERT INTO products (
              id, shop_id, name_i18n, category, unit_label, price_inr, mrp_inr,
              is_combo, combo_items, in_stock, low_stock, is_milk, monthly_sub_price_inr,
              is_restricted_blocked, thumb_url, description, likes_count
            ) VALUES ${prodPlaceholders.join(',')} ON CONFLICT (id) DO NOTHING`,
            prodValues
          );
        }
      });
    }

    if (Number(allowRes.rows[0]?.cnt || 0) === 0 && seed.staff_allowlist.length > 0) {
      const defaultCodes: Record<string, string> = {
        '+919030197951': '9963',
        '+919848022334': 'shop1',
        '+919848022336': 'shop2',
        '+919848033445': 'rider1',
        '+919848033446': 'rider2',
      };
      const cols = 9;
      const allowValues: unknown[] = [];
      const allowPlaceholders = seed.staff_allowlist.map((entry, i) => {
        const rawCode = (entry.login_code || defaultCodes[entry.phone_e164] || '').trim();
        const base = i * cols;
        allowValues.push(
          entry.phone_e164,
          entry.role,
          entry.shop_id ?? null,
          entry.rider_id ?? null,
          entry.label,
          entry.approved_by,
          entry.is_active,
          rawCode ? hashSecretCode(rawCode) : null,
          rawCode ? encryptText(rawCode, this.masterSecret) : null
        );
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},NOW())`;
      });
      await this.query(
        `INSERT INTO staff_allowlist (
          phone_e164, role, shop_id, rider_id, label, approved_by, is_active,
          login_code_hash, login_code_enc, updated_at
        ) VALUES ${allowPlaceholders.join(',')}
        ON CONFLICT (phone_e164) DO UPDATE SET
          role = EXCLUDED.role,
          shop_id = EXCLUDED.shop_id,
          rider_id = EXCLUDED.rider_id,
          label = EXCLUDED.label,
          is_active = EXCLUDED.is_active,
          login_code_hash = COALESCE(EXCLUDED.login_code_hash, staff_allowlist.login_code_hash),
          login_code_enc = COALESCE(EXCLUDED.login_code_enc, staff_allowlist.login_code_enc),
          updated_at = NOW()`,
        allowValues
      );
    }
  }

  // -------------------------------------------------------------------------
  // Full batched AppState snapshot (ZERO N+1 queries)
  // -------------------------------------------------------------------------

  async loadState(opts: { includePartnerCodes?: boolean } = {}): Promise<AppStatePayload> {
    const [cfgRes, shopsRes, ridersRes, prodRes, allowRes, ordersRes, ledgerRes, milkRes] =
      await Promise.all([
        this.query<{ data: PlatformConfig }>('SELECT data FROM platform_config WHERE id = 1'),
        this.query('SELECT * FROM shops ORDER BY complex_id ASC, id ASC'),
        this.query('SELECT * FROM riders ORDER BY id ASC'),
        this.query('SELECT * FROM products ORDER BY sort_order DESC, created_at DESC'),
        this.query('SELECT * FROM staff_allowlist ORDER BY role ASC, label ASC'),
        this.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 250'),
        this.query('SELECT * FROM cash_ledger ORDER BY created_at DESC LIMIT 250'),
        this.query('SELECT * FROM milk_subscriptions ORDER BY created_at DESC LIMIT 200'),
      ]);

    const orderIds = ordersRes.rows.map((r) => String(r.id));
    if (orderIds.length > 0) {
      const [itemsRes, eventsRes] = await Promise.all([
        this.query(
          'SELECT * FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY id ASC',
          [orderIds]
        ),
        this.query(
          'SELECT * FROM order_events WHERE order_id = ANY($1::text[]) ORDER BY created_at ASC, id ASC',
          [orderIds]
        ),
      ]);
      const itemsByOrder = new Map<string, pg.QueryResultRow[]>();
      for (const row of itemsRes.rows) {
        const oid = String(row.order_id);
        const list = itemsByOrder.get(oid);
        if (list) list.push(row);
        else itemsByOrder.set(oid, [row]);
      }
      const eventsByOrder = new Map<string, pg.QueryResultRow[]>();
      for (const row of eventsRes.rows) {
        const oid = String(row.order_id);
        const list = eventsByOrder.get(oid);
        if (list) list.push(row);
        else eventsByOrder.set(oid, [row]);
      }
      for (const orderRow of ordersRes.rows) {
        const oid = String(orderRow.id);
        orderRow.items = itemsByOrder.get(oid) ?? [];
        orderRow.events = eventsByOrder.get(oid) ?? [];
      }
    }

    const rawCfg = cfgRes.rows[0]?.data || DEFAULT_CONFIG;
    const config: PlatformConfig = {
      ...DEFAULT_CONFIG,
      ...rawCfg,
      surcharge_adjacent_inr: 0,
      surcharge_far_inr: 0,
      coupons: Array.isArray(rawCfg.coupons) ? rawCfg.coupons : [...DEFAULT_COUPONS],
      blocked_phones: Array.isArray(rawCfg.blocked_phones) ? rawCfg.blocked_phones : [],
      categories: normalizeCategories(rawCfg.categories || DEFAULT_CATEGORIES),
      layout: normalizeLayoutConfig(rawCfg.layout),
    };

    const shops: Shop[] = shopsRes.rows.map((r) => ({
      id: r.id,
      name_i18n: r.name_i18n,
      complex_id: (r.complex_id === 2 ? 2 : r.complex_id === 3 ? 3 : 1) as ComplexId,
      lat: Number(r.lat),
      lng: Number(r.lng),
      map_x: Number(r.map_x),
      map_y: Number(r.map_y),
      category: r.category,
      fulfillment_mode: r.fulfillment_mode === 'self' ? 'self' : 'shared_rider',
      is_open: Boolean(r.is_open),
      is_approved: Boolean(r.is_approved),
      trial_ends_at: new Date(r.trial_ends_at).toISOString(),
      commission_pct: Number(r.commission_pct),
      sla_miss_count: Number(r.sla_miss_count || 0),
      owner_phone: r.owner_phone,
      ...(r.upi_id ? { upi_id: r.upi_id } : {}),
      ...(r.upi_name ? { upi_name: r.upi_name } : {}),
      ...(r.holiday_note ? { holiday_note: r.holiday_note } : {}),
      ...(r.open_time ? { open_time: r.open_time } : {}),
      ...(r.close_time ? { close_time: r.close_time } : {}),
    }));

    const riders: RiderProfile[] = ridersRes.rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone_e164: r.phone_e164,
      assigned_complex_ids: Array.isArray(r.assigned_complex_ids) ? r.assigned_complex_ids : [1, 2, 3],
      cash_limit_inr: Number(r.cash_limit_inr || 5000),
      is_active: Boolean(r.is_active),
      ...(r.last_lat !== null && r.last_lat !== undefined ? { last_lat: Number(r.last_lat) } : {}),
      ...(r.last_lng !== null && r.last_lng !== undefined ? { last_lng: Number(r.last_lng) } : {}),
      ...(r.last_location_at ? { last_location_at: new Date(r.last_location_at).toISOString() } : {}),
    }));

    const products: ShopProduct[] = prodRes.rows.map((r) => ({
      id: r.id,
      shop_id: r.shop_id,
      name_i18n: r.name_i18n,
      category: r.category,
      unit_label: r.unit_label,
      price_inr: Number(r.price_inr),
      mrp_inr: Number(r.mrp_inr),
      discount_active: Boolean(r.discount_active),
      is_combo: Boolean(r.is_combo),
      combo_items: Array.isArray(r.combo_items) ? r.combo_items : [],
      in_stock: Boolean(r.in_stock),
      low_stock: Boolean(r.low_stock),
      ...(r.stock_qty !== null && r.stock_qty !== undefined ? { stock_qty: Number(r.stock_qty) } : {}),
      is_milk: Boolean(r.is_milk),
      ...(r.monthly_sub_price_inr ? { monthly_sub_price_inr: Number(r.monthly_sub_price_inr) } : {}),
      is_restricted_blocked: Boolean(r.is_restricted_blocked),
      thumb_url: r.thumb_url,
      ...(r.description ? { description: r.description } : {}),
      likes_count: Number(r.likes_count || 0),
    }));

    const staff_allowlist: StaffAllowlistEntry[] = allowRes.rows.map((r) => {
      const base: StaffAllowlistEntry = {
        phone_e164: r.phone_e164,
        role: r.role,
        shop_id: r.shop_id ?? null,
        rider_id: r.rider_id ?? null,
        label: r.label,
        approved_by: r.approved_by,
        is_active: Boolean(r.is_active),
      };
      if (opts.includePartnerCodes) {
        const dec = decryptText(r.login_code_enc, this.masterSecret);
        if (dec) base.login_code = dec;
      }
      return base;
    });

    const orders: Order[] = ordersRes.rows.map((r) => this.mapOrderRow(r));

    const ledger: CashLedgerEntry[] = ledgerRes.rows.map((r) => ({
      id: r.id,
      order_id: r.order_id,
      order_code: r.order_code,
      rider_id: r.rider_id,
      shop_id: r.shop_id,
      cash_collected_inr: Number(r.cash_collected_inr),
      rider_earning_inr: Number(r.rider_earning_inr),
      shop_payable_inr: Number(r.shop_payable_inr),
      settlement_status: r.settlement_status,
      settled_at: r.settled_at ? new Date(r.settled_at).toISOString() : null,
      created_at: new Date(r.created_at).toISOString(),
    }));

    const milk_subscriptions: MilkSubscription[] = milkRes.rows.map((r) => ({
      id: r.id,
      customer_phone: r.customer_phone,
      customer_name: r.customer_name,
      product_id: r.product_id,
      product_title: r.product_title,
      shop_id: r.shop_id,
      qty: Number(r.qty),
      months: Number(r.months || 1),
      slot: r.slot === 'evening_5_7' ? 'evening_5_7' : 'morning_6_8',
      unit_price_inr: Number(r.unit_price_inr),
      ...(r.monthly_price_inr ? { monthly_price_inr: Number(r.monthly_price_inr) } : {}),
      ...(r.total_amount_inr ? { total_amount_inr: Number(r.total_amount_inr) } : {}),
      ...(r.advance_pct ? { advance_pct: Number(r.advance_pct) } : {}),
      ...(r.upfront_amount_inr ? { upfront_amount_inr: Number(r.upfront_amount_inr) } : {}),
      ...(r.payment_mode ? { payment_mode: normalizeDoorPayMode(r.payment_mode) } : {}),
      ...(r.payment_status ? { payment_status: r.payment_status } : {}),
      ...(r.upi_app ? { upi_app: r.upi_app } : {}),
      ...(r.payment_ref ? { payment_ref: r.payment_ref } : {}),
      ...(r.starts_on ? { starts_on: r.starts_on } : {}),
      ...(r.ends_on ? { ends_on: r.ends_on } : {}),
      complex_id: (r.complex_id === 2 ? 2 : r.complex_id === 3 ? 3 : 1) as ComplexId,
      block_tower: r.block_tower,
      flat_no: r.flat_no,
      status: r.status === 'paused' ? 'paused' : 'active',
      created_at: new Date(r.created_at).toISOString(),
    }));

    return {
      shops,
      products,
      orders,
      ledger,
      staff_allowlist,
      riders,
      milk_subscriptions,
      config,
      server_time: new Date().toISOString(),
    };
  }

  private mapOrderRow(r: pg.QueryResultRow): Order {
    const items: OrderItemSnapshot[] = Array.isArray(r.items)
      ? r.items.map((i: Record<string, unknown>) => ({
          id: String(i.id),
          order_id: String(i.order_id),
          product_id: String(i.product_id),
          title_snapshot: String(i.title_snapshot),
          unit_label: String(i.unit_label),
          unit_price_inr: Number(i.unit_price_inr),
          qty: Number(i.qty),
          status: i.status === 'auto_dropped_oos' ? 'auto_dropped_oos' : 'active',
        }))
      : [];
    const events: OrderEvent[] = Array.isArray(r.events)
      ? r.events.map((e: Record<string, unknown>) => ({
          id: String(e.id),
          order_id: String(e.order_id),
          status: e.status as OrderEvent['status'],
          note: String(e.note),
          created_at: new Date(String(e.created_at)).toISOString(),
        }))
      : [];

    return {
      id: r.id,
      order_code: r.order_code,
      idempotency_key: r.idempotency_key,
      customer_id: r.customer_id,
      customer_name: r.customer_name,
      customer_phone: r.customer_phone,
      complex_id: (r.complex_id === 2 ? 2 : r.complex_id === 3 ? 3 : 1) as ComplexId,
      block_tower: r.block_tower,
      flat_no: r.flat_no,
      shop_id: r.shop_id,
      rider_id: r.rider_id ?? null,
      ...(r.rider_location ? { rider_location: r.rider_location } : {}),
      status: r.status,
      subtotal_inr: Number(r.subtotal_inr),
      delivery_fee_inr: Number(r.delivery_fee_inr),
      surcharge_inr: Number(r.surcharge_inr || 0),
      surge_fee_inr: Number(r.surge_fee_inr || 0),
      discount_inr: Number(r.discount_inr || 0),
      coupon_code: r.coupon_code ?? null,
      total_inr: Number(r.total_inr),
      door_pay_mode: normalizeDoorPayMode(r.door_pay_mode),
      ...(r.payment_status ? { payment_status: r.payment_status } : {}),
      ...(r.payment_confirm_source ? { payment_confirm_source: r.payment_confirm_source } : {}),
      ...(r.payment_screenshot_url ? { payment_screenshot_url: r.payment_screenshot_url } : {}),
      ...(r.payment_screenshot_at ? { payment_screenshot_at: new Date(r.payment_screenshot_at).toISOString() } : {}),
      ...(r.upi_app ? { upi_app: r.upi_app } : {}),
      ...(r.paid_at ? { paid_at: new Date(r.paid_at).toISOString() } : {}),
      ...(r.payment_ref ? { payment_ref: r.payment_ref } : {}),
      booked_note_inr: r.booked_note_inr === null || r.booked_note_inr === undefined ? null : Number(r.booked_note_inr),
      rider_no_change_qr_requested: Boolean(r.rider_no_change_qr_requested),
      ...(r.delivery_pin ? { delivery_pin: r.delivery_pin } : {}),
      ...(r.delivery_slot ? { delivery_slot: r.delivery_slot } : {}),
      delivery_instructions: Array.isArray(r.delivery_instructions) ? r.delivery_instructions : [],
      delivery_note: r.delivery_note ?? '',
      rating: r.rating ?? null,
      accept_deadline_at: new Date(r.accept_deadline_at).toISOString(),
      created_at: new Date(r.created_at).toISOString(),
      items,
      events,
    };
  }

  // -------------------------------------------------------------------------
  // Atomic writes (Orders, Shops, Riders, Products, Config, Allowlist, Ledger)
  // -------------------------------------------------------------------------

  async nextOrderCode(): Promise<string> {
    const res = await this.query<{ code: string }>("SELECT nextval('kk_order_code_seq')::text AS code");
    return `KK-${res.rows[0].code}`;
  }

  async findOrderByIdempotency(key: string): Promise<Order | null> {
    const res = await this.query('SELECT * FROM orders WHERE idempotency_key = $1 LIMIT 1', [key]);
    const row = res.rows[0];
    if (!row) return null;
    const [itemsRes, eventsRes] = await Promise.all([
      this.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC', [row.id]),
      this.query('SELECT * FROM order_events WHERE order_id = $1 ORDER BY created_at ASC, id ASC', [row.id]),
    ]);
    row.items = itemsRes.rows;
    row.events = eventsRes.rows;
    return this.mapOrderRow(row);
  }

  async insertOrderAtomic(order: Order): Promise<void> {
    await this.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO orders (
          id, order_code, idempotency_key, customer_id, customer_name, customer_phone,
          complex_id, block_tower, flat_no, shop_id, rider_id, status,
          subtotal_inr, delivery_fee_inr, surcharge_inr, surge_fee_inr, discount_inr,
          coupon_code, total_inr, door_pay_mode, payment_status,
          payment_screenshot_url, payment_screenshot_at, upi_app,
          booked_note_inr, rider_no_change_qr_requested, delivery_pin, delivery_slot,
          delivery_instructions, delivery_note, rating, accept_deadline_at, created_at
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
          $21,$22,$23,$24,$25,$26,$27,$28,$29::jsonb,$30,$31::jsonb,$32,$33
        )`,
        [
          order.id,
          order.order_code,
          order.idempotency_key,
          order.customer_id,
          order.customer_name,
          order.customer_phone,
          order.complex_id,
          order.block_tower,
          order.flat_no,
          order.shop_id,
          order.rider_id,
          order.status,
          order.subtotal_inr,
          order.delivery_fee_inr,
          order.surcharge_inr,
          order.surge_fee_inr ?? 0,
          order.discount_inr ?? 0,
          order.coupon_code ?? null,
          order.total_inr,
          order.door_pay_mode,
          order.payment_status ?? null,
          order.payment_screenshot_url ?? null,
          order.payment_screenshot_at ?? null,
          order.upi_app ?? null,
          order.booked_note_inr ?? null,
          Boolean(order.rider_no_change_qr_requested),
          order.delivery_pin ?? null,
          order.delivery_slot ?? 'now',
          JSON.stringify(order.delivery_instructions || []),
          order.delivery_note ?? '',
          order.rating ? JSON.stringify(order.rating) : null,
          order.accept_deadline_at,
          order.created_at,
        ]
      );
      if (order.items.length > 0) {
        const cols = 8;
        const itemValues: unknown[] = [];
        const itemPlaceholders = order.items.map((item, i) => {
          const base = i * cols;
          itemValues.push(
            item.id,
            order.id,
            item.product_id,
            item.title_snapshot,
            item.unit_label,
            item.unit_price_inr,
            item.qty,
            item.status
          );
          return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8})`;
        });
        await client.query(
          `INSERT INTO order_items (id, order_id, product_id, title_snapshot, unit_label, unit_price_inr, qty, status)
           VALUES ${itemPlaceholders.join(',')}`,
          itemValues
        );
      }
      if (order.events.length > 0) {
        const cols = 5;
        const evValues: unknown[] = [];
        const evPlaceholders = order.events.map((ev, i) => {
          const base = i * cols;
          evValues.push(ev.id, order.id, ev.status, ev.note, ev.created_at);
          return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5})`;
        });
        await client.query(
          `INSERT INTO order_events (id, order_id, status, note, created_at)
           VALUES ${evPlaceholders.join(',')}`,
          evValues
        );
      }
    });
  }

  async syncOrderSnapshot(order: Order, ledgerEntry?: CashLedgerEntry | null): Promise<void> {
    await this.withTransaction(async (client) => {
      await client.query(
        `UPDATE orders SET
          status = $2,
          subtotal_inr = $3,
          delivery_fee_inr = $4,
          surcharge_inr = $5,
          surge_fee_inr = $6,
          discount_inr = $7,
          total_inr = $8,
          door_pay_mode = $9,
          payment_status = $10,
          payment_confirm_source = $11,
          payment_screenshot_url = $12,
          payment_screenshot_at = $13,
          upi_app = $14,
          paid_at = $15,
          payment_ref = $16,
          booked_note_inr = $17,
          rider_no_change_qr_requested = $18,
          rider_location = $19::jsonb,
          rating = $20::jsonb
         WHERE id = $1`,
        [
          order.id,
          order.status,
          order.subtotal_inr,
          order.delivery_fee_inr,
          order.surcharge_inr,
          order.surge_fee_inr ?? 0,
          order.discount_inr ?? 0,
          order.total_inr,
          order.door_pay_mode,
          order.payment_status ?? null,
          order.payment_confirm_source ?? null,
          order.payment_screenshot_url ?? null,
          order.payment_screenshot_at ?? null,
          order.upi_app ?? null,
          order.paid_at ?? null,
          order.payment_ref ?? null,
          order.booked_note_inr ?? null,
          Boolean(order.rider_no_change_qr_requested),
          order.rider_location ? JSON.stringify(order.rider_location) : null,
          order.rating ? JSON.stringify(order.rating) : null,
        ]
      );
      if (order.items.length > 0) {
        const itemValues: unknown[] = [];
        const itemTuples = order.items.map((item, i) => {
          const base = i * 2;
          itemValues.push(item.id, item.status);
          return `($${base + 1}, $${base + 2})`;
        });
        await client.query(
          `UPDATE order_items AS oi
           SET status = v.status
           FROM (VALUES ${itemTuples.join(',')}) AS v(id, status)
           WHERE oi.id = v.id`,
          itemValues
        );
      }
      if (order.events.length > 0) {
        const evValues: unknown[] = [];
        const evPlaceholders = order.events.map((ev, i) => {
          const base = i * 5;
          evValues.push(ev.id, order.id, ev.status, ev.note, ev.created_at);
          return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5})`;
        });
        await client.query(
          `INSERT INTO order_events (id, order_id, status, note, created_at)
           VALUES ${evPlaceholders.join(',')} ON CONFLICT (id) DO NOTHING`,
          evValues
        );
      }
      if (ledgerEntry) {
        await client.query(
          `INSERT INTO cash_ledger (
            id, order_id, order_code, rider_id, shop_id, cash_collected_inr,
            rider_earning_inr, shop_payable_inr, settlement_status, settled_at, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          ON CONFLICT (order_id) DO NOTHING`,
          [
            ledgerEntry.id,
            ledgerEntry.order_id,
            ledgerEntry.order_code,
            ledgerEntry.rider_id,
            ledgerEntry.shop_id,
            ledgerEntry.cash_collected_inr,
            ledgerEntry.rider_earning_inr,
            ledgerEntry.shop_payable_inr,
            ledgerEntry.settlement_status,
            ledgerEntry.settled_at,
            ledgerEntry.created_at,
          ]
        );
      }
    });
  }

  async upsertShop(shop: Shop): Promise<void> {
    await this.upsertShopsBatch([shop]);
  }

  async upsertShopsBatch(shops: Shop[]): Promise<void> {
    if (shops.length === 0) return;
    const cols = 20;
    const values: unknown[] = [];
    const placeholders = shops.map((shop, i) => {
      const base = i * cols;
      values.push(
        shop.id,
        JSON.stringify(shop.name_i18n),
        shop.complex_id,
        shop.lat,
        shop.lng,
        shop.map_x,
        shop.map_y,
        shop.category,
        shop.fulfillment_mode,
        shop.is_open,
        shop.is_approved,
        shop.trial_ends_at,
        shop.commission_pct,
        shop.sla_miss_count,
        shop.owner_phone,
        shop.upi_id ?? null,
        shop.upi_name ?? null,
        shop.holiday_note ?? null,
        shop.open_time ?? null,
        shop.close_time ?? null
      );
      return `($${base + 1},$${base + 2}::jsonb,$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11},$${base + 12},$${base + 13},$${base + 14},$${base + 15},$${base + 16},$${base + 17},$${base + 18},$${base + 19},$${base + 20},NOW())`;
    });
    await this.query(
      `INSERT INTO shops (
        id, name_i18n, complex_id, lat, lng, map_x, map_y, category, fulfillment_mode,
        is_open, is_approved, trial_ends_at, commission_pct, sla_miss_count,
        owner_phone, upi_id, upi_name, holiday_note, open_time, close_time, updated_at
      ) VALUES ${placeholders.join(',')}
      ON CONFLICT (id) DO UPDATE SET
        name_i18n = EXCLUDED.name_i18n,
        complex_id = EXCLUDED.complex_id,
        lat = EXCLUDED.lat,
        lng = EXCLUDED.lng,
        map_x = EXCLUDED.map_x,
        map_y = EXCLUDED.map_y,
        category = EXCLUDED.category,
        fulfillment_mode = EXCLUDED.fulfillment_mode,
        is_open = EXCLUDED.is_open,
        is_approved = EXCLUDED.is_approved,
        commission_pct = EXCLUDED.commission_pct,
        sla_miss_count = EXCLUDED.sla_miss_count,
        owner_phone = EXCLUDED.owner_phone,
        upi_id = EXCLUDED.upi_id,
        upi_name = EXCLUDED.upi_name,
        holiday_note = EXCLUDED.holiday_note,
        open_time = EXCLUDED.open_time,
        close_time = EXCLUDED.close_time,
        updated_at = NOW()`,
      values
    );
  }

  async updateOrdersRiderLocationBatch(
    orderIds: string[],
    riderLocation: NonNullable<Order['rider_location']>
  ): Promise<void> {
    if (orderIds.length === 0) return;
    await this.query(
      `UPDATE orders SET rider_location = $2::jsonb WHERE id = ANY($1::text[])`,
      [orderIds, JSON.stringify(riderLocation)]
    );
  }

  async syncOrdersStatusBatch(orders: Order[]): Promise<void> {
    if (orders.length === 0) return;
    await this.withTransaction(async (client) => {
      const statusValues: unknown[] = [];
      const statusTuples = orders.map((order, i) => {
        const base = i * 2;
        statusValues.push(order.id, order.status);
        return `($${base + 1}, $${base + 2})`;
      });
      await client.query(
        `UPDATE orders AS o
         SET status = v.status
         FROM (VALUES ${statusTuples.join(',')}) AS v(id, status)
         WHERE o.id = v.id`,
        statusValues
      );

      const evRows: Array<{ orderId: string; ev: OrderEvent }> = [];
      for (const order of orders) {
        for (const ev of order.events) {
          evRows.push({ orderId: order.id, ev });
        }
      }
      if (evRows.length > 0) {
        const evValues: unknown[] = [];
        const evPlaceholders = evRows.map(({ orderId, ev }, i) => {
          const base = i * 5;
          evValues.push(ev.id, orderId, ev.status, ev.note, ev.created_at);
          return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5})`;
        });
        await client.query(
          `INSERT INTO order_events (id, order_id, status, note, created_at)
           VALUES ${evPlaceholders.join(',')} ON CONFLICT (id) DO NOTHING`,
          evValues
        );
      }
    });
  }

  async deleteShop(id: string): Promise<void> {
    await this.query('DELETE FROM shops WHERE id = $1', [id]);
  }

  async upsertRider(rider: RiderProfile): Promise<void> {
    await this.query(
      `INSERT INTO riders (
        id, name, phone_e164, assigned_complex_ids, cash_limit_inr, is_active,
        last_lat, last_lng, last_location_at, updated_at
      ) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,NOW())
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        phone_e164 = EXCLUDED.phone_e164,
        assigned_complex_ids = EXCLUDED.assigned_complex_ids,
        cash_limit_inr = EXCLUDED.cash_limit_inr,
        is_active = EXCLUDED.is_active,
        last_lat = EXCLUDED.last_lat,
        last_lng = EXCLUDED.last_lng,
        last_location_at = EXCLUDED.last_location_at,
        updated_at = NOW()`,
      [
        rider.id,
        rider.name,
        rider.phone_e164,
        JSON.stringify(rider.assigned_complex_ids),
        rider.cash_limit_inr,
        rider.is_active,
        rider.last_lat ?? null,
        rider.last_lng ?? null,
        rider.last_location_at ?? null,
      ]
    );
  }

  async deleteRider(id: string): Promise<void> {
    await this.query('DELETE FROM riders WHERE id = $1', [id]);
  }

  async upsertProduct(p: ShopProduct): Promise<void> {
    await this.upsertProductsBatch([p]);
  }

  async upsertProductsBatch(products: ShopProduct[]): Promise<void> {
    if (products.length === 0) return;
    const cols = 19;
    const values: unknown[] = [];
    const placeholders = products.map((p, i) => {
      const base = i * cols;
      values.push(
        p.id,
        p.shop_id,
        JSON.stringify(p.name_i18n),
        p.category,
        p.unit_label,
        p.price_inr,
        p.mrp_inr,
        Boolean(p.discount_active),
        Boolean(p.is_combo),
        JSON.stringify(p.combo_items || []),
        p.in_stock !== false,
        Boolean(p.low_stock),
        typeof p.stock_qty === 'number' && Number.isFinite(p.stock_qty) ? Math.max(0, Math.floor(p.stock_qty)) : null,
        Boolean(p.is_milk),
        p.monthly_sub_price_inr ?? null,
        Boolean(p.is_restricted_blocked),
        p.thumb_url,
        p.description ?? null,
        p.likes_count ?? 0
      );
      return `($${base + 1},$${base + 2},$${base + 3}::jsonb,$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10}::jsonb,$${base + 11},$${base + 12},$${base + 13},$${base + 14},$${base + 15},$${base + 16},$${base + 17},$${base + 18},$${base + 19})`;
    });
    await this.query(
      `INSERT INTO products (
        id, shop_id, name_i18n, category, unit_label, price_inr, mrp_inr, discount_active,
        is_combo, combo_items, in_stock, low_stock, stock_qty, is_milk, monthly_sub_price_inr,
        is_restricted_blocked, thumb_url, description, likes_count
      ) VALUES ${placeholders.join(',')}
      ON CONFLICT (id) DO UPDATE SET
        name_i18n = EXCLUDED.name_i18n,
        category = EXCLUDED.category,
        unit_label = EXCLUDED.unit_label,
        price_inr = EXCLUDED.price_inr,
        mrp_inr = EXCLUDED.mrp_inr,
        discount_active = EXCLUDED.discount_active,
        is_combo = EXCLUDED.is_combo,
        combo_items = EXCLUDED.combo_items,
        in_stock = EXCLUDED.in_stock,
        low_stock = EXCLUDED.low_stock,
        stock_qty = EXCLUDED.stock_qty,
        is_milk = EXCLUDED.is_milk,
        monthly_sub_price_inr = EXCLUDED.monthly_sub_price_inr,
        thumb_url = EXCLUDED.thumb_url,
        description = EXCLUDED.description,
        likes_count = EXCLUDED.likes_count`,
      values
    );
  }

  async deleteProduct(id: string): Promise<void> {
    await this.query('DELETE FROM products WHERE id = $1', [id]);
  }

  async upsertAllowlist(entry: StaffAllowlistEntry, plainLoginCode?: string): Promise<void> {
    const codeClean = plainLoginCode?.trim();
    const codeHash = codeClean ? hashSecretCode(codeClean) : null;
    const codeEnc = codeClean ? encryptText(codeClean, this.masterSecret) : null;

    await this.query(
      `INSERT INTO staff_allowlist (
        phone_e164, role, shop_id, rider_id, label, approved_by, is_active,
        login_code_hash, login_code_enc, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
      ON CONFLICT (phone_e164) DO UPDATE SET
        role = EXCLUDED.role,
        shop_id = EXCLUDED.shop_id,
        rider_id = EXCLUDED.rider_id,
        label = EXCLUDED.label,
        is_active = EXCLUDED.is_active,
        login_code_hash = COALESCE(EXCLUDED.login_code_hash, staff_allowlist.login_code_hash),
        login_code_enc = COALESCE(EXCLUDED.login_code_enc, staff_allowlist.login_code_enc),
        updated_at = NOW()`,
      [
        entry.phone_e164,
        entry.role,
        entry.shop_id ?? null,
        entry.rider_id ?? null,
        entry.label,
        entry.approved_by,
        entry.is_active,
        codeHash,
        codeEnc,
      ]
    );
  }

  async deleteAllowlist(phone: string): Promise<void> {
    await this.query('DELETE FROM staff_allowlist WHERE phone_e164 = $1', [phone]);
  }

  async verifyStaffLoginCode(candidateCode: string): Promise<StaffAllowlistEntry | null> {
    const clean = candidateCode.trim().toLowerCase();
    if (!clean) return null;
    const res = await this.query('SELECT * FROM staff_allowlist WHERE is_active = TRUE');
    for (const r of res.rows) {
      if (r.login_code_hash && verifySecretCode(clean, r.login_code_hash)) {
        return {
          phone_e164: r.phone_e164,
          role: r.role,
          shop_id: r.shop_id ?? null,
          rider_id: r.rider_id ?? null,
          label: r.label,
          approved_by: r.approved_by,
          is_active: true,
        };
      }
      if (r.login_code_enc) {
        const dec = decryptText(r.login_code_enc, this.masterSecret);
        if (dec && dec.trim().toLowerCase() === clean) {
          return {
            phone_e164: r.phone_e164,
            role: r.role,
            shop_id: r.shop_id ?? null,
            rider_id: r.rider_id ?? null,
            label: r.label,
            approved_by: r.approved_by,
            is_active: true,
          };
        }
      }
    }
    return null;
  }

  async saveConfig(config: PlatformConfig): Promise<void> {
    await this.query(
      `INSERT INTO platform_config (id, data, updated_at)
       VALUES (1, $1::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [JSON.stringify(config)]
    );
  }

  async upsertLedgerEntry(entry: CashLedgerEntry): Promise<void> {
    await this.query(
      `INSERT INTO cash_ledger (
        id, order_id, order_code, rider_id, shop_id, cash_collected_inr,
        rider_earning_inr, shop_payable_inr, settlement_status, settled_at, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (id) DO UPDATE SET
        settlement_status = EXCLUDED.settlement_status,
        settled_at = EXCLUDED.settled_at`,
      [
        entry.id,
        entry.order_id,
        entry.order_code,
        entry.rider_id,
        entry.shop_id,
        entry.cash_collected_inr,
        entry.rider_earning_inr,
        entry.shop_payable_inr,
        entry.settlement_status,
        entry.settled_at,
        entry.created_at,
      ]
    );
  }

  async upsertMilkSub(sub: MilkSubscription): Promise<void> {
    await this.query(
      `INSERT INTO milk_subscriptions (
        id, customer_phone, customer_name, product_id, product_title, shop_id,
        qty, months, slot, unit_price_inr, monthly_price_inr, total_amount_inr,
        advance_pct, upfront_amount_inr, payment_mode, payment_status, upi_app,
        payment_ref, starts_on, ends_on, complex_id, block_tower, flat_no, status, created_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25
      )
      ON CONFLICT (id) DO UPDATE SET
        qty = EXCLUDED.qty,
        months = EXCLUDED.months,
        slot = EXCLUDED.slot,
        monthly_price_inr = EXCLUDED.monthly_price_inr,
        total_amount_inr = EXCLUDED.total_amount_inr,
        advance_pct = EXCLUDED.advance_pct,
        upfront_amount_inr = EXCLUDED.upfront_amount_inr,
        payment_status = EXCLUDED.payment_status,
        starts_on = EXCLUDED.starts_on,
        ends_on = EXCLUDED.ends_on,
        status = EXCLUDED.status`,
      [
        sub.id,
        sub.customer_phone,
        sub.customer_name,
        sub.product_id,
        sub.product_title,
        sub.shop_id,
        sub.qty,
        sub.months ?? 1,
        sub.slot,
        sub.unit_price_inr,
        sub.monthly_price_inr ?? null,
        sub.total_amount_inr ?? null,
        sub.advance_pct ?? null,
        sub.upfront_amount_inr ?? null,
        sub.payment_mode ?? null,
        sub.payment_status ?? null,
        sub.upi_app ?? null,
        sub.payment_ref ?? null,
        sub.starts_on ?? null,
        sub.ends_on ?? null,
        sub.complex_id,
        sub.block_tower,
        sub.flat_no,
        sub.status,
        sub.created_at,
      ]
    );
  }

  async deleteMilkSub(id: string): Promise<void> {
    await this.query('DELETE FROM milk_subscriptions WHERE id = $1', [id]);
  }

  async clearOrdersAndLedger(): Promise<void> {
    await this.withTransaction(async (client) => {
      await client.query('DELETE FROM cash_ledger');
      await client.query('DELETE FROM order_items');
      await client.query('DELETE FROM order_events');
      await client.query('DELETE FROM orders');
    });
  }

  // -------------------------------------------------------------------------
  // Profiles, Admin Secrets, Sessions, OTPs
  // -------------------------------------------------------------------------

  async loadProfiles(): Promise<Record<string, SavedUserProfile>> {
    const res = await this.query('SELECT * FROM user_profiles');
    const out: Record<string, SavedUserProfile> = {};
    for (const r of res.rows) {
      out[r.phone_e164] = {
        phone_e164: r.phone_e164,
        full_name: r.full_name,
        preferred_lang: r.preferred_lang,
        complex_id: (r.complex_id === 2 ? 2 : r.complex_id === 3 ? 3 : 1) as ComplexId,
        block_tower: r.block_tower,
        flat_no: r.flat_no,
        is_inside_kolluru_2bhk: Boolean(r.is_inside_kolluru_2bhk),
        updated_at: new Date(r.updated_at).toISOString(),
      };
    }
    return out;
  }

  async upsertProfile(profile: SavedUserProfile): Promise<void> {
    await this.query(
      `INSERT INTO user_profiles (
        phone_e164, full_name, preferred_lang, complex_id, block_tower, flat_no,
        is_inside_kolluru_2bhk, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
      ON CONFLICT (phone_e164) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        preferred_lang = EXCLUDED.preferred_lang,
        complex_id = EXCLUDED.complex_id,
        block_tower = EXCLUDED.block_tower,
        flat_no = EXCLUDED.flat_no,
        is_inside_kolluru_2bhk = EXCLUDED.is_inside_kolluru_2bhk,
        updated_at = NOW()`,
      [
        profile.phone_e164,
        profile.full_name,
        profile.preferred_lang,
        profile.complex_id,
        profile.block_tower,
        profile.flat_no,
        profile.is_inside_kolluru_2bhk,
      ]
    );
  }

  async getAdminSecretHash(): Promise<string | null> {
    const res = await this.query<{ hash: string }>('SELECT hash FROM admin_secrets WHERE id = $1', ['primary']);
    return res.rows[0]?.hash || null;
  }

  async saveAdminSecretHash(plainCode: string): Promise<string> {
    const hash = hashSecretCode(plainCode);
    await this.query(
      `INSERT INTO admin_secrets (id, hash, updated_at) VALUES ('primary', $1, NOW())
       ON CONFLICT (id) DO UPDATE SET hash = EXCLUDED.hash, updated_at = NOW()`,
      [hash]
    );
    return hash;
  }

  async storeRefreshToken(tokenHash: string, phone: string, role: PortalRole, expiresAt: number): Promise<void> {
    await this.query(
      `INSERT INTO refresh_tokens (token_hash, phone_e164, role, expires_at)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (token_hash) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
      [tokenHash, phone, role, expiresAt]
    );
  }

  async getRefreshToken(tokenHash: string): Promise<RefreshTokenRow | null> {
    const res = await this.query<RefreshTokenRow>(
      'SELECT token_hash, phone_e164, role, expires_at::bigint AS expires_at, created_at FROM refresh_tokens WHERE token_hash = $1',
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    return { ...row, expires_at: Number(row.expires_at) };
  }

  async deleteRefreshToken(tokenHash: string): Promise<void> {
    await this.query('DELETE FROM refresh_tokens WHERE token_hash = $1', [tokenHash]);
  }

  async isTokenRevoked(tokenHash: string): Promise<boolean> {
    const res = await this.query('SELECT 1 FROM revoked_tokens WHERE token_hash = $1 AND expires_at > $2', [
      tokenHash,
      Date.now(),
    ]);
    return res.rowCount !== null && res.rowCount > 0;
  }

  async revokeToken(tokenHash: string, expiresAt: number): Promise<void> {
    await this.query(
      `INSERT INTO revoked_tokens (token_hash, expires_at) VALUES ($1,$2)
       ON CONFLICT (token_hash) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
      [tokenHash, expiresAt]
    );
    await this.deleteRefreshToken(tokenHash);
  }

  async storeOtp(phone: string, code: string, expiresAt: number): Promise<void> {
    const hash = hashSecretCode(code);
    await this.query(
      `INSERT INTO otp_codes (phone_e164, code_hash, expires_at, created_at)
       VALUES ($1,$2,$3,NOW())
       ON CONFLICT (phone_e164) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, created_at = NOW()`,
      [phone, hash, expiresAt]
    );
  }

  async verifyAndConsumeOtp(phone: string, candidateCode: string): Promise<boolean> {
    const res = await this.query<{ code_hash: string; expires_at: string }>(
      'SELECT code_hash, expires_at::text FROM otp_codes WHERE phone_e164 = $1',
      [phone]
    );
    const row = res.rows[0];
    if (!row) return false;
    const expiresAt = Number(row.expires_at);
    if (Date.now() > expiresAt) {
      await this.query('DELETE FROM otp_codes WHERE phone_e164 = $1', [phone]);
      return false;
    }
    const ok = verifySecretCode(candidateCode, row.code_hash);
    if (ok) {
      await this.query('DELETE FROM otp_codes WHERE phone_e164 = $1', [phone]);
    }
    return ok;
  }

  async cleanupExpiredArtifacts(): Promise<void> {
    const now = Date.now();
    await Promise.allSettled([
      this.query('DELETE FROM otp_codes WHERE expires_at <= $1', [now]),
      this.query('DELETE FROM refresh_tokens WHERE expires_at <= $1', [now]),
      this.query('DELETE FROM revoked_tokens WHERE expires_at <= $1', [now]),
    ]);
  }
}
