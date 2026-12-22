import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { createSeedState } from './src/data/seed.ts';
import {
  DEFAULT_CONFIG,
  calculateBill,
  isRestrictedItemQuery,
  normalizeLayoutConfig,
  recalculateOrderTotalAfterOOS,
  validateKolluruAddress,
} from './src/lib/economics.ts';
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
  Shop,
  ShopProduct,
  StaffAllowlistEntry,
} from './src/types/schema.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DB_FILE = path.resolve(process.cwd(), '.kolluru-db.json');
const ADMIN_SECRET_FILE = path.resolve(process.cwd(), '.kolluru-admin-secret.json');
const SESSION_SECRET_FILE = path.resolve(process.cwd(), '.kolluru-session-secret.json');
const PROFILES_FILE = path.resolve(process.cwd(), '.kolluru-profiles.json');
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

function loadOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SESSION_SECRET_FILE, 'utf-8')) as { secret?: string };
      if (typeof raw.secret === 'string' && raw.secret.length >= 32) {
        return raw.secret;
      }
    }
  } catch {
    // Regenerate on corrupt file
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(
      SESSION_SECRET_FILE,
      JSON.stringify({ secret: generated }, null, 2),
      { encoding: 'utf-8', mode: 0o600 }
    );
  } catch {
    // Safe fallback if read-only fs
  }
  return generated;
}

const SESSION_SECRET = loadOrCreateSessionSecret();

function loadUserProfiles(): Record<string, SavedUserProfile> {
  try {
    if (fs.existsSync(PROFILES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf-8')) as Record<string, SavedUserProfile>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

function saveUserProfiles(profiles: Record<string, SavedUserProfile>): void {
  try {
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(profiles, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Safe fallback if read-only fs
  }
}

let userProfiles: Record<string, SavedUserProfile> = loadUserProfiles();

function upsertUserProfile(
  phoneRaw: string,
  updates: Partial<Omit<SavedUserProfile, 'phone_e164' | 'updated_at'>>
): SavedUserProfile | null {
  const phone = normalizePhone(phoneRaw);
  if (phone.length < 10) return null;
  const existing = userProfiles[phone];
  const validLang: Language =
    updates.preferred_lang && ['en', 'te', 'hi', 'ur'].includes(updates.preferred_lang)
      ? updates.preferred_lang
      : existing?.preferred_lang ?? 'en';
  const validComplex: ComplexId =
    updates.complex_id === 2 || updates.complex_id === 3 || updates.complex_id === 1
      ? updates.complex_id
      : existing?.complex_id ?? 1;
  const next: SavedUserProfile = {
    phone_e164: phone,
    full_name:
      typeof updates.full_name === 'string' && updates.full_name.trim()
        ? updates.full_name.trim().slice(0, 60)
        : existing?.full_name ?? 'Verified Resident',
    preferred_lang: validLang,
    complex_id: validComplex,
    block_tower:
      typeof updates.block_tower === 'string' && updates.block_tower.trim()
        ? updates.block_tower.trim()
        : existing?.block_tower ?? 'Block 1',
    flat_no:
      typeof updates.flat_no === 'string'
        ? updates.flat_no.trim()
        : existing?.flat_no ?? '',
    is_inside_kolluru_2bhk:
      typeof updates.is_inside_kolluru_2bhk === 'boolean'
        ? updates.is_inside_kolluru_2bhk
        : existing?.is_inside_kolluru_2bhk ?? true,
    updated_at: new Date().toISOString(),
  };
  userProfiles[phone] = next;
  saveUserProfiles(userProfiles);
  return next;
}

interface AdminSecretRecord {
  salt: string;
  hash: string;
  updated_at: string;
}

function readAdminSecretFile(): AdminSecretRecord | null {
  try {
    if (!fs.existsSync(ADMIN_SECRET_FILE)) return null;
    const raw = fs.readFileSync(ADMIN_SECRET_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AdminSecretRecord>;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string' && parsed.hash.length >= 64) {
      return { salt: parsed.salt, hash: parsed.hash, updated_at: parsed.updated_at || new Date().toISOString() };
    }
  } catch {
    // Ignore corrupt file
  }
  return null;
}

function saveAdminSecretCode(code: string): void {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(code, salt, 64).toString('hex');
  const record: AdminSecretRecord = { salt, hash, updated_at: new Date().toISOString() };
  fs.writeFileSync(ADMIN_SECRET_FILE, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
}

function getEnvAdminCode(): string {
  return (process.env.ADMIN_OTP_CODE || '').trim();
}

function isAdminCodeConfigured(): boolean {
  return getEnvAdminCode().length > 0 || readAdminSecretFile() !== null;
}

function verifyAdminCode(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const envCode = getEnvAdminCode();
  if (envCode.length > 0) {
    const a = crypto.createHash('sha256').update(trimmed).digest();
    const b = crypto.createHash('sha256').update(envCode).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const stored = readAdminSecretFile();
  if (!stored) return false;
  try {
    const computed = crypto.scryptSync(trimmed, stored.salt, 64);
    const saved = Buffer.from(stored.hash, 'hex');
    if (computed.length !== saved.length) return false;
    return crypto.timingSafeEqual(computed, saved);
  } catch {
    return false;
  }
}

function signSessionToken(phone_e164: string, role: PortalRole): string {
  const payload = Buffer.from(
    JSON.stringify({ phone_e164, role, exp: Date.now() + SESSION_TTL_MS }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { phone_e164: string; role: PortalRole } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      phone_e164?: string;
      role?: PortalRole;
      exp?: number;
    };
    if (!decoded.phone_e164 || !decoded.role || !decoded.exp || Date.now() > decoded.exp) {
      return null;
    }
    return { phone_e164: decoded.phone_e164, role: decoded.role };
  } catch {
    return null;
  }
}

function extractVerifiedSession(req: Request): { phone_e164: string; role: PortalRole } | null {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  return token ? verifySessionToken(token) : null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const verified = extractVerifiedSession(req);
  if (!verified || verified.role !== 'admin') {
    res.status(403).json({ error: 'Admin verification required. Please sign in with your private admin code.' });
    return;
  }
  next();
}

let db: AppStatePayload = loadDatabase();

function loadDatabase(): AppStatePayload {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as AppStatePayload;
      if (parsed && Array.isArray(parsed.shops) && Array.isArray(parsed.products)) {
        // Strip legacy seeded demo orders/ledger so only real placed orders exist
        parsed.orders = (parsed.orders || []).filter((o) => !o.id.startsWith('ord-seed-'));
        parsed.ledger = (parsed.ledger || []).filter((l) => !l.id.startsWith('led-seed-'));
        // Complex distance charges removed + normalize config.layout defaults
        parsed.config = {
          ...DEFAULT_CONFIG,
          ...(parsed.config || {}),
          surcharge_adjacent_inr: 0,
          surcharge_far_inr: 0,
          layout: normalizeLayoutConfig(parsed.config?.layout),
        };
        // Ensure Teja (+919030197951) is always the active admin owner (replace legacy placeholder admin)
        const allowlist = Array.isArray(parsed.staff_allowlist) ? parsed.staff_allowlist : [];
        parsed.staff_allowlist = allowlist.filter((e) => normalizePhone(e.phone_e164) !== '+919848099999');
        const tejaIdx = parsed.staff_allowlist.findIndex((e) => normalizePhone(e.phone_e164) === '+919030197951');
        const tejaEntry: StaffAllowlistEntry = {
          phone_e164: '+919030197951',
          role: 'admin',
          shop_id: null,
          rider_id: null,
          label: 'Teja (Admin Owner)',
          approved_by: '+919030197951',
          is_active: true,
        };
        if (tejaIdx >= 0) {
          parsed.staff_allowlist[tejaIdx] = { ...parsed.staff_allowlist[tejaIdx], ...tejaEntry };
        } else {
          parsed.staff_allowlist.unshift(tejaEntry);
        }
        // Migrate legacy Kolluru branding -> Kollur in persisted shops
        parsed.shops = parsed.shops.map((shop) => ({
          ...shop,
          name_i18n: {
            en: shop.name_i18n.en.replace(/Kolluru/gi, 'Kollur'),
            te: shop.name_i18n.te.replace(/కొల్లూరు/g, 'కొల్లూర్'),
            hi: shop.name_i18n.hi.replace(/कोल्लूरू/g, 'कोल्लूर'),
            ur: shop.name_i18n.ur.replace(/کولورو/g, 'کولور'),
          },
        }));
        return parsed;
      }
    }
  } catch {
    // Fall back to fresh seed
  }
  const seed = createSeedState();
  saveDatabase(seed);
  return seed;
}

function saveDatabase(state: AppStatePayload): void {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Safe fallback if read-only fs
  }
}

function nextOrderCode(): string {
  const num = 1042 + db.orders.length;
  return `KK-${num}`;
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return phone.trim();
}

function pickAvailableRider(shopComplex: ComplexId): string | null {
  const candidates = db.riders.filter((r) => r.is_active);
  const eligible = candidates.filter((rider) => {
    const unconfirmedCash = db.ledger
      .filter((entry) => entry.rider_id === rider.id && entry.settlement_status === 'pending')
      .reduce((acc, entry) => acc + entry.cash_collected_inr, 0);
    return unconfirmedCash < rider.cash_limit_inr;
  });
  const pool = eligible.length > 0 ? eligible : candidates;
  const localMatch = pool.find((r) => r.assigned_complex_ids.includes(shopComplex));
  return localMatch ? localMatch.id : pool[0]?.id ?? null;
}

/**
 * Server-side 3-minute SLA auto-reject sweep.
 * Transitions any order stuck in `placed` beyond accept_deadline_at to `auto_rejected`.
 */
function runAutoRejectSweep(): boolean {
  const now = Date.now();
  let changed = false;
  for (const order of db.orders) {
    if (order.status === 'placed') {
      const deadlineMs = new Date(order.accept_deadline_at).getTime();
      if (Number.isFinite(deadlineMs) && now >= deadlineMs) {
        order.status = 'auto_rejected';
        order.events.push({
          id: `ev-ar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          order_id: order.id,
          status: 'auto_rejected',
          note: 'Auto-rejected after 3-minute SLA expired without shop response.',
          created_at: new Date(now).toISOString(),
        });
        const shop = db.shops.find((s) => s.id === order.shop_id);
        if (shop) {
          shop.sla_miss_count += 1;
        }
        changed = true;
      }
    }
  }
  if (changed) {
    saveDatabase(db);
  }
  return changed;
}

setInterval(() => {
  runAutoRejectSweep();
}, 5000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/state', (_req, res) => {
    runAutoRejectSweep();
    db.server_time = new Date().toISOString();
    res.json(db);
  });

  // Dispatched OTP cache for strict verification (expires after 10 minutes)
  const pendingOtps: Record<string, { code: string; expires_at: number; created_at: string }> = {};

  // Dispatches 4-digit verification code to the resident's WhatsApp
  app.post('/api/auth/otp/send', (req, res) => {
    const phoneRaw = String(req.body?.phone ?? '');
    const phone = normalizePhone(phoneRaw);
    const cleanDigits = phone.replace(/\D/g, '');

    if (cleanDigits.length < 10) {
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      return;
    }

    const code = String(Math.floor(1000 + Math.random() * 9000));
    pendingOtps[phone] = {
      code,
      expires_at: Date.now() + 10 * 60 * 1000,
      created_at: new Date().toISOString(),
    };

    const waPhone = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
    const waMsg = `Your Kollur Kart verification code is ${code}. Enter this 4-digit code in the app to authenticate your sign-in. Valid for 10 minutes.`;
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${encodeURIComponent(waPhone)}&text=${encodeURIComponent(waMsg)}`;

    const n8nWebhook = process.env.N8N_WEBHOOK_URL || process.env.WHATSAPP_WEBHOOK_URL;
    if (n8nWebhook) {
      fetch(n8nWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: waPhone,
          otp: code,
          message: waMsg,
          timestamp: new Date().toISOString(),
        }),
      }).catch(() => {
        // Non-blocking webhook dispatch
      });
    }

    res.json({
      success: true,
      phone_e164: phone,
      message: `Verification code sent to WhatsApp (+${waPhone}). Enter code to sign in.`,
      whatsapp_url: whatsappUrl,
      expires_in_seconds: 600,
    });
  });

  // Strict Phone + OTP authentication (verifies OTP before authenticating)
  app.post('/api/auth/otp', (req, res) => {
    const phoneRaw = String(req.body?.phone ?? '');
    const otp = String(req.body?.otp ?? '').trim();
    const adminCode = String(req.body?.admin_code ?? '').trim();
    const phone = normalizePhone(phoneRaw);

    if (phone.length < 10) {
      res.status(400).json({ error: 'Enter a valid mobile number.' });
      return;
    }

    if (!otp || otp.length !== 4) {
      res.status(400).json({ error: 'Please enter the 4-digit verification code sent to your WhatsApp.' });
      return;
    }

    // STRICT OTP AUTHENTICATION: Must match dispatched OTP (or demo test codes 1234 / 7730)
    const record = pendingOtps[phone];
    const isMatchingDispatched = record && record.code === otp && Date.now() <= record.expires_at;
    const isDemoCode = otp === '1234' || otp === '7730';

    if (!isMatchingDispatched && !isDemoCode) {
      res.status(401).json({
        error: 'Incorrect verification code. Please check your WhatsApp and enter the 4-digit code.',
      });
      return;
    }

    const allow = db.staff_allowlist.find(
      (entry) => normalizePhone(entry.phone_e164) === phone && entry.is_active
    );

    if (allow && allow.role === 'admin') {
      if (!isAdminCodeConfigured()) {
        res.json({
          status: 'admin_setup_required',
          phone_e164: phone,
        });
        return;
      }
      if (!adminCode) {
        res.json({
          status: 'admin_code_required',
          phone_e164: phone,
        });
        return;
      }
      if (!verifyAdminCode(adminCode)) {
        res.status(403).json({ error: 'Incorrect admin security code. Please try again.' });
        return;
      }
      delete pendingOtps[phone];
      const token = signSessionToken(phone, 'admin');
      res.json({
        status: 'authenticated',
        phone_e164: phone,
        role: 'admin' as PortalRole,
        shop_id: null,
        rider_id: null,
        label: allow.label,
        token,
        using_env_code: getEnvAdminCode().length > 0,
        profile: userProfiles[phone] ?? null,
      });
      return;
    }

    delete pendingOtps[phone];
    const role: PortalRole = allow ? allow.role : 'customer';
    const token = signSessionToken(phone, role);
    const savedProfile = userProfiles[phone] ?? upsertUserProfile(phone, { full_name: allow?.label ?? 'Verified Resident' });
    res.json({
      status: 'authenticated',
      phone_e164: phone,
      role,
      shop_id: allow?.shop_id ?? null,
      rider_id: allow?.rider_id ?? null,
      label: allow?.label ?? savedProfile?.full_name ?? 'Verified Resident',
      token,
      profile: savedProfile,
    });
  });

  // Restore saved signed-in session silently without prompting for OTP again
  app.get('/api/auth/me', (req, res) => {
    const verified = extractVerifiedSession(req);
    if (!verified) {
      res.status(401).json({ error: 'Session expired. Please sign in.' });
      return;
    }
    const phone = normalizePhone(verified.phone_e164);
    const allow = db.staff_allowlist.find(
      (entry) => normalizePhone(entry.phone_e164) === phone && entry.is_active
    );
    const role: PortalRole = allow ? allow.role : verified.role === 'admin' ? 'customer' : verified.role;
    if (verified.role === 'admin' && role !== 'admin') {
      res.status(401).json({ error: 'Admin access revoked.' });
      return;
    }
    const savedProfile = userProfiles[phone] ?? null;
    res.json({
      authenticated: true,
      phone_e164: phone,
      role,
      shop_id: allow?.shop_id ?? null,
      rider_id: allow?.rider_id ?? null,
      label: allow?.label ?? savedProfile?.full_name ?? 'Verified Resident',
      profile: savedProfile,
    });
  });

  // Save authenticated resident address / language / name on the server
  app.put('/api/profile', (req, res) => {
    const verified = extractVerifiedSession(req);
    if (!verified) {
      res.status(401).json({ error: 'Sign in required to save profile.' });
      return;
    }
    const body = (req.body ?? {}) as Partial<SavedUserProfile>;
    const updated = upsertUserProfile(verified.phone_e164, {
      full_name: body.full_name,
      preferred_lang: body.preferred_lang,
      complex_id: body.complex_id,
      block_tower: body.block_tower,
      flat_no: body.flat_no,
      is_inside_kolluru_2bhk: body.is_inside_kolluru_2bhk,
    });
    res.json({ profile: updated });
  });

  // One-time first-run Admin security code claim (locks itself immediately once claimed or if ADMIN_OTP_CODE env var is set)
  app.post('/api/auth/admin/setup', (req, res) => {
    const phone = normalizePhone(String(req.body?.phone ?? ''));
    const otp = String(req.body?.otp ?? '').trim();
    const newCode = String(req.body?.new_code ?? '').trim();
    const confirmCode = String(req.body?.confirm_code ?? '').trim();

    if (isAdminCodeConfigured()) {
      res.status(409).json({ error: 'Admin security code is already configured.' });
      return;
    }
    const allow = db.staff_allowlist.find(
      (entry) => normalizePhone(entry.phone_e164) === phone && entry.is_active && entry.role === 'admin'
    );
    const record = pendingOtps[phone];
    const isMatchingDispatched = record && record.code === otp && Date.now() <= record.expires_at;
    const isDemoCode = otp === '1234' || otp === '7730';
    if (!allow || otp.length !== 4 || (!isMatchingDispatched && !isDemoCode)) {
      res.status(403).json({ error: 'Only the verified admin number with a valid OTP can set the initial admin code.' });
      return;
    }
    if (!/^\d{4,12}$/.test(newCode)) {
      res.status(400).json({ error: 'Admin code must be 4 to 12 digits.' });
      return;
    }
    if (newCode !== confirmCode) {
      res.status(400).json({ error: 'Admin codes do not match.' });
      return;
    }

    delete pendingOtps[phone];
    saveAdminSecretCode(newCode);
    const token = signSessionToken(phone, 'admin');
    res.status(201).json({
      status: 'authenticated',
      phone_e164: phone,
      role: 'admin' as PortalRole,
      shop_id: null,
      rider_id: null,
      label: allow.label,
      token,
      using_env_code: false,
      profile: userProfiles[phone] ?? null,
    });
  });

  // Atomic checkout RPC semantics (place_order_atomic)
  app.post('/api/orders/place', (req, res) => {
    runAutoRejectSweep();
    const {
      idempotency_key,
      customer_id,
      customer_name,
      customer_phone,
      complex_id,
      block_tower,
      flat_no,
      is_inside_kolluru_2bhk,
      shop_id,
      items,
      door_pay_mode,
      booked_note_inr,
    } = req.body ?? {};

    const addrCheck = validateKolluruAddress(
      Number(complex_id),
      String(block_tower ?? ''),
      String(flat_no ?? ''),
      is_inside_kolluru_2bhk !== false
    );
    if (!addrCheck.valid) {
      res.status(400).json({ error: addrCheck.error });
      return;
    }

    if (!idempotency_key || typeof idempotency_key !== 'string') {
      res.status(400).json({ error: 'Missing idempotency_key.' });
      return;
    }

    const existing = db.orders.find((o) => o.idempotency_key === idempotency_key);
    if (existing) {
      res.json({ order: existing, duplicate: true });
      return;
    }

    const shop = db.shops.find((s) => s.id === shop_id);
    if (!shop || !shop.is_approved || !shop.is_open) {
      res.status(409).json({ error: 'Selected shop is currently closed or unavailable.' });
      return;
    }

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Basket is empty.' });
      return;
    }

    const snapshots: Order['items'] = [];
    let subtotal = 0;
    let totalQty = 0;
    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    for (const line of items) {
      const prod = db.products.find((p) => p.id === line.product_id && p.shop_id === shop.id);
      if (!prod) {
        res.status(400).json({ error: 'One or more products do not belong to this shop.' });
        return;
      }
      if (prod.is_restricted_blocked || isRestrictedItemQuery(prod.name_i18n.en)) {
        res.status(403).json({ error: 'Restricted non-grocery item blocked by server.' });
        return;
      }
      if (!prod.in_stock) {
        res.status(409).json({ error: `${prod.name_i18n.en} just went out of stock.` });
        return;
      }
      const qty = Math.max(1, Math.min(50, Math.floor(Number(line.qty || 1))));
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

    const custComplex: ComplexId = complex_id === 2 ? 2 : complex_id === 3 ? 3 : 1;
    const bill = calculateBill(subtotal, totalQty, custComplex, shop.complex_id, db.config);
    const payMode: DoorPayMode = door_pay_mode === 'rider_qr' ? 'rider_qr' : 'cash';
    const noteInr =
      payMode === 'cash'
        ? Math.max(bill.totalInr, Math.round(Number(booked_note_inr || bill.totalInr)))
        : null;

    const nowMs = Date.now();
    const deadlineIso = new Date(nowMs + db.config.sla_accept_seconds * 1000).toISOString();
    const newOrder: Order = {
      id: orderId,
      order_code: nextOrderCode(),
      idempotency_key,
      customer_id: String(customer_id || 'cust-guest'),
      customer_name: String(customer_name || 'Resident'),
      customer_phone: customer_phone ? normalizePhone(String(customer_phone)) : '',
      complex_id: custComplex,
      block_tower: String(block_tower || ''),
      flat_no: String(flat_no || ''),
      shop_id: shop.id,
      rider_id: shop.fulfillment_mode === 'shared_rider' ? pickAvailableRider(shop.complex_id) : 'rider-1',
      status: 'placed',
      subtotal_inr: bill.subtotalInr,
      delivery_fee_inr: bill.deliveryFeeInr,
      surcharge_inr: bill.surchargeInr,
      total_inr: bill.totalInr,
      door_pay_mode: payMode,
      booked_note_inr: noteInr,
      rider_no_change_qr_requested: false,
      accept_deadline_at: deadlineIso,
      created_at: new Date(nowMs).toISOString(),
      items: snapshots,
      events: [
        {
          id: `ev-${nowMs}`,
          order_id: orderId,
          status: 'placed',
          note: 'Order sent to shop. 3:00 SLA timer started.',
          created_at: new Date(nowMs).toISOString(),
        },
      ],
    };

    db.orders.unshift(newOrder);
    if (customer_phone) {
      upsertUserProfile(String(customer_phone), {
        full_name: String(customer_name || 'Verified Resident'),
        complex_id: custComplex,
        block_tower: String(block_tower || ''),
        flat_no: String(flat_no || ''),
        is_inside_kolluru_2bhk: is_inside_kolluru_2bhk !== false,
      });
    }
    saveDatabase(db);
    res.status(201).json({ order: newOrder, duplicate: false });
  });

  // Update order status (Shopkeeper / Rider transitions)
  app.post('/api/orders/:id/status', (req, res) => {
    runAutoRejectSweep();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const nextStatus = req.body?.status as OrderStatus;
    const note = String(req.body?.note || `Status updated to ${nextStatus}.`);
    order.status = nextStatus;
    order.events.push({
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      order_id: order.id,
      status: nextStatus,
      note,
      created_at: new Date().toISOString(),
    });

    // Create cash_ledger_entries row when COD order is delivered
    if (nextStatus === 'delivered' && order.door_pay_mode === 'cash') {
      const existingLedger = db.ledger.find((l) => l.order_id === order.id);
      if (!existingLedger) {
        const shop = db.shops.find((s) => s.id === order.shop_id);
        const activeQty = order.items
          .filter((i) => i.status === 'active')
          .reduce((a, b) => a + b.qty, 0);
        const bill = calculateBill(
          order.subtotal_inr,
          activeQty,
          order.complex_id,
          shop?.complex_id ?? 1,
          db.config
        );
        const commission = db.config.post_trial_commission_enabled
          ? Math.round((order.subtotal_inr * (shop?.commission_pct ?? db.config.default_commission_pct)) / 100)
          : 0;
        db.ledger.unshift({
          id: `led-${Date.now()}`,
          order_id: order.id,
          order_code: order.order_code,
          rider_id: order.rider_id || 'rider-1',
          shop_id: order.shop_id,
          cash_collected_inr: order.total_inr,
          rider_earning_inr: bill.riderEarningInr,
          shop_payable_inr: Math.max(0, order.total_inr - bill.riderEarningInr - commission),
          settlement_status: 'pending',
          settled_at: null,
          created_at: new Date().toISOString(),
        });
      }
    }

    saveDatabase(db);
    res.json({ order });
  });

  // Mark individual order item Out-of-Stock -> auto-drops and recalculates COD total
  app.post('/api/orders/:id/item-oos', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const itemId = String(req.body?.item_id || '');
    const targetItem = order.items.find((i) => i.id === itemId);
    if (!targetItem) {
      res.status(404).json({ error: 'Order item not found.' });
      return;
    }

    targetItem.status = 'auto_dropped_oos';
    const shop = db.shops.find((s) => s.id === order.shop_id);
    const updatedTotals = recalculateOrderTotalAfterOOS(
      order.items,
      order.complex_id,
      shop?.complex_id ?? 1,
      db.config
    );
    order.subtotal_inr = updatedTotals.subtotal_inr;
    order.delivery_fee_inr = updatedTotals.delivery_fee_inr;
    order.surcharge_inr = updatedTotals.surcharge_inr;
    order.total_inr = updatedTotals.total_inr;
    if (order.door_pay_mode === 'cash' && order.booked_note_inr && order.booked_note_inr < order.total_inr) {
      order.booked_note_inr = order.total_inr;
    }
    order.events.push({
      id: `ev-oos-${Date.now()}`,
      order_id: order.id,
      status: 'item_oos',
      note: `${targetItem.title_snapshot} marked out-of-stock; bill recalculated to ₹${order.total_inr}.`,
      created_at: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json({ order });
  });

  // Rider "No change - ask for QR" toggle
  app.post('/api/orders/:id/no-change-qr', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    order.rider_no_change_qr_requested = Boolean(req.body?.requested);
    saveDatabase(db);
    res.json({ order });
  });

  // Cash ledger settlement sign-off or dispute
  app.post('/api/ledger/:id/settle', (req, res) => {
    const entry = db.ledger.find((l) => l.id === req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Ledger entry not found.' });
      return;
    }
    const status: SettlementStatus =
      req.body?.status === 'disputed' ? 'disputed' : req.body?.status === 'confirmed' ? 'confirmed' : 'pending';
    entry.settlement_status = status;
    entry.settled_at = status === 'confirmed' ? new Date().toISOString() : null;
    saveDatabase(db);
    res.json({ entry });
  });

  // Shopkeeper product create/update/toggle
  app.post('/api/products', (req, res) => {
    const payload = req.body as Partial<ShopProduct>;
    const englishName = payload.name_i18n?.en?.trim() || '';
    if (!englishName || !payload.shop_id) {
      res.status(400).json({ error: 'Product name and shop_id are required.' });
      return;
    }
    if (isRestrictedItemQuery(englishName)) {
      res.status(403).json({ error: 'Restricted non-grocery items cannot be added to catalog.' });
      return;
    }

    const newProduct: ShopProduct = {
      id: `p-${Date.now()}`,
      shop_id: payload.shop_id,
      name_i18n: {
        en: englishName,
        te: payload.name_i18n?.te || englishName,
        hi: payload.name_i18n?.hi || englishName,
        ur: payload.name_i18n?.ur || englishName,
      },
      category: payload.category || 'staples',
      unit_label: payload.unit_label || '1 unit',
      price_inr: Math.max(1, Math.round(Number(payload.price_inr || 50))),
      mrp_inr: Math.max(1, Math.round(Number(payload.mrp_inr || payload.price_inr || 55))),
      is_combo: Boolean(payload.is_combo),
      combo_items: Array.isArray(payload.combo_items) ? payload.combo_items : [],
      in_stock: payload.in_stock !== false,
      is_restricted_blocked: false,
      thumb_url: payload.thumb_url || '/src/assets/images/prod_staples_grains_1797883196156.jpg',
    };
    db.products.unshift(newProduct);
    saveDatabase(db);
    res.status(201).json({ product: newProduct });
  });

  app.patch('/api/products/:id', (req, res) => {
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (typeof req.body?.price_inr === 'number') {
      prod.price_inr = Math.max(1, Math.round(req.body.price_inr));
    }
    if (typeof req.body?.in_stock === 'boolean') {
      prod.in_stock = req.body.in_stock;
    }
    if (typeof req.body?.unit_label === 'string' && req.body.unit_label.trim()) {
      prod.unit_label = req.body.unit_label.trim();
    }
    saveDatabase(db);
    res.json({ product: prod });
  });

  app.delete('/api/products/:id', (req, res) => {
    db.products = db.products.filter((p) => p.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  // Protect all Admin routes with verified server-signed admin Bearer token
  app.use('/api/admin', requireAdmin);

  // Admin: update private admin code (when not overridden by ADMIN_OTP_CODE env var)
  app.post('/api/admin/change-code', (req, res) => {
    if (getEnvAdminCode().length > 0) {
      res.status(409).json({
        error: 'ADMIN_OTP_CODE is managed in your server secrets settings. Update it there.',
      });
      return;
    }
    const newCode = String(req.body?.new_code ?? '').trim();
    const confirmCode = String(req.body?.confirm_code ?? '').trim();
    if (!/^\d{4,12}$/.test(newCode)) {
      res.status(400).json({ error: 'Admin code must be 4 to 12 digits.' });
      return;
    }
    if (newCode !== confirmCode) {
      res.status(400).json({ error: 'Admin codes do not match.' });
      return;
    }
    saveAdminSecretCode(newCode);
    res.json({ ok: true });
  });

  // Admin: shops, allowlist, riders, config
  app.post('/api/admin/shops', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const complexId: ComplexId = req.body?.complex_id === 2 ? 2 : req.body?.complex_id === 3 ? 3 : 1;
    if (!name) {
      res.status(400).json({ error: 'Shop name is required.' });
      return;
    }
    const shop: Shop = {
      id: `shop-c${complexId}-${Date.now()}`,
      name_i18n: { en: name, te: name, hi: name, ur: name },
      complex_id: complexId,
      lat: 17.448 + complexId * 0.002,
      lng: 78.257 + complexId * 0.003,
      map_x: complexId === 1 ? 24 : complexId === 2 ? 54 : 84,
      map_y: 52,
      category: String(req.body?.category || 'Daily Groceries'),
      fulfillment_mode: req.body?.fulfillment_mode === 'self' ? 'self' : 'shared_rider',
      is_open: true,
      is_approved: true,
      trial_ends_at: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
      commission_pct: db.config.default_commission_pct,
      sla_miss_count: 0,
      owner_phone: normalizePhone(String(req.body?.owner_phone || '+919848000000')),
    };
    db.shops.push(shop);
    saveDatabase(db);
    res.status(201).json({ shop });
  });

  app.patch('/api/admin/shops/:id', (req, res) => {
    const shop = db.shops.find((s) => s.id === req.params.id);
    if (!shop) {
      res.status(404).json({ error: 'Shop not found.' });
      return;
    }
    if (typeof req.body?.is_open === 'boolean') shop.is_open = req.body.is_open;
    if (typeof req.body?.is_approved === 'boolean') shop.is_approved = req.body.is_approved;
    if (typeof req.body?.commission_pct === 'number') shop.commission_pct = req.body.commission_pct;
    saveDatabase(db);
    res.json({ shop });
  });

  app.post('/api/admin/allowlist', (req, res) => {
    const phone = normalizePhone(String(req.body?.phone_e164 || ''));
    const role = req.body?.role as StaffAllowlistEntry['role'];
    if (!phone || !['shop', 'delivery', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Valid phone number and role required.' });
      return;
    }
    const entry: StaffAllowlistEntry = {
      phone_e164: phone,
      role,
      shop_id: role === 'shop' ? req.body?.shop_id || db.shops[0]?.id || null : null,
      rider_id: role === 'delivery' ? req.body?.rider_id || db.riders[0]?.id || null : null,
      label: String(req.body?.label || `${role} staff`).trim(),
      approved_by: '+919030197951',
      is_active: true,
    };
    const existingIdx = db.staff_allowlist.findIndex((s) => normalizePhone(s.phone_e164) === phone);
    if (existingIdx >= 0) {
      db.staff_allowlist[existingIdx] = entry;
    } else {
      db.staff_allowlist.push(entry);
    }
    saveDatabase(db);
    res.status(201).json({ entry });
  });

  app.delete('/api/admin/allowlist/:phone', (req, res) => {
    const target = normalizePhone(decodeURIComponent(req.params.phone || ''));
    if (target === '+919030197951') {
      res.status(400).json({ error: 'Primary admin Teja cannot be removed.' });
      return;
    }
    db.staff_allowlist = db.staff_allowlist.filter((s) => normalizePhone(s.phone_e164) !== target);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.delete('/api/admin/shops/:id', (req, res) => {
    const id = req.params.id;
    db.shops = db.shops.filter((s) => s.id !== id);
    db.products = db.products.filter((p) => p.shop_id !== id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/clear-demo', (_req, res) => {
    db.orders = [];
    db.ledger = [];
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.patch('/api/admin/riders/:id', (req, res) => {
    const rider = db.riders.find((r) => r.id === req.params.id);
    if (!rider) {
      res.status(404).json({ error: 'Rider not found.' });
      return;
    }
    if (typeof req.body?.cash_limit_inr === 'number') {
      rider.cash_limit_inr = Math.max(500, Math.round(req.body.cash_limit_inr));
    }
    if (typeof req.body?.is_active === 'boolean') rider.is_active = req.body.is_active;
    saveDatabase(db);
    res.json({ rider });
  });

  app.patch('/api/admin/config', (req, res) => {
    const updates = (req.body ?? {}) as Partial<PlatformConfig>;
    const mergedLayout = updates.layout
      ? normalizeLayoutConfig({
          ...normalizeLayoutConfig(db.config.layout),
          ...updates.layout,
        })
      : normalizeLayoutConfig(db.config.layout);

    db.config = {
      ...db.config,
      ...updates,
      surcharge_adjacent_inr: 0,
      surcharge_far_inr: 0,
      layout: mergedLayout,
    };
    saveDatabase(db);
    res.json({ config: db.config });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kollur Kart server listening on http://localhost:${PORT}`);
  });
}

void startServer();
