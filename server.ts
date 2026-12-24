import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { createSeedState } from './src/data/seed.ts';
import { ensurePointInsideComplex } from './src/lib/mapCoords.ts';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_CONFIG,
  DEFAULT_COUPONS,
  calculateBill,
  calculateEnhancedBill,
  formatShopHours,
  generateDeliveryPin,
  isRestrictedItemQuery,
  isShopCurrentlyOpen,
  isValidTimeHHMM,
  normalizeCategories,
  normalizeLayoutConfig,
  recalculateOrderTotalAfterOOS,
  slugifyCategoryId,
  validateKolluruAddress,
} from './src/lib/economics.ts';
import {
  type ExportFormat,
  generateExportContent,
  getExportMeta,
} from './src/lib/export.ts';
import {
  calculateMilkSubscriptionQuote,
  clampAdvancePct,
  clampSubscriptionMonths,
} from './src/lib/subscriptions.ts';
import {
  isUpiDoorMode,
  isValidUpiId,
  matchUpiNotificationToOrder,
  normalizeDoorPayMode,
  parseUpiPaymentNotification,
} from './src/lib/upi.ts';
import type {
  AppStatePayload,
  ComplexId,
  DeliverySlot,
  DoorPayMode,
  Language,
  MilkSubscription,
  Order,
  OrderStatus,
  PaymentStatus,
  PlatformConfig,
  PortalRole,
  SavedUserProfile,
  SettlementStatus,
  Shop,
  ShopProduct,
  StaffAllowlistEntry,
  UpiAppId,
} from './src/types/schema.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DB_FILE = path.resolve(process.cwd(), '.kolluru-db.json');
const ADMIN_SECRET_FILE = path.resolve(process.cwd(), '.kolluru-admin-secret.json');
const SESSION_SECRET_FILE = path.resolve(process.cwd(), '.kolluru-session-secret.json');
const PROFILES_FILE = path.resolve(process.cwd(), '.kolluru-profiles.json');
const REFRESH_TOKENS_FILE = path.resolve(process.cwd(), '.kolluru-refresh-tokens.json');
const REVOKED_TOKENS_FILE = path.resolve(process.cwd(), '.kolluru-revoked-tokens.json');
const UPLOADS_DIR = path.resolve(process.cwd(), '.kolluru-uploads');
const SESSION_TTL_MS = 24 * 3600 * 1000; // 24h access token
const REFRESH_TTL_MS = 90 * 24 * 3600 * 1000; // 90-day rotating refresh token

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
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(profiles), {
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
  fs.writeFileSync(ADMIN_SECRET_FILE, JSON.stringify(record), { encoding: 'utf-8', mode: 0o600 });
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

interface RefreshTokenRecord {
  phone_e164: string;
  role: PortalRole;
  expires_at: number;
  created_at: string;
}

function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function loadRefreshTokens(): Record<string, RefreshTokenRecord> {
  try {
    if (fs.existsSync(REFRESH_TOKENS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(REFRESH_TOKENS_FILE, 'utf-8')) as Record<
        string,
        RefreshTokenRecord
      >;
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        const active: Record<string, RefreshTokenRecord> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v.expires_at === 'number' && v.expires_at > now) {
            active[k] = v;
          }
        }
        return active;
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

function saveRefreshTokens(tokens: Record<string, RefreshTokenRecord>): void {
  try {
    fs.writeFileSync(REFRESH_TOKENS_FILE, JSON.stringify(tokens), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Safe fallback if read-only fs
  }
}

function loadRevokedTokens(): Record<string, number> {
  try {
    if (fs.existsSync(REVOKED_TOKENS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(REVOKED_TOKENS_FILE, 'utf-8')) as Record<string, number>;
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        const active: Record<string, number> = {};
        for (const [k, exp] of Object.entries(parsed)) {
          if (typeof exp === 'number' && exp > now) active[k] = exp;
        }
        return active;
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

function saveRevokedTokens(revoked: Record<string, number>): void {
  try {
    fs.writeFileSync(REVOKED_TOKENS_FILE, JSON.stringify(revoked), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Safe fallback
  }
}

const refreshTokens: Record<string, RefreshTokenRecord> = loadRefreshTokens();
const revokedTokenHashes: Record<string, number> = loadRevokedTokens();

function issueRefreshToken(phone_e164: string, role: PortalRole): { refresh_token: string; refresh_expires_at: number } {
  const normPhone = normalizePhone(phone_e164);
  const expiresAt = Date.now() + REFRESH_TTL_MS;
  const payloadObj = {
    v: 2,
    phone_e164: normPhone,
    role,
    exp: expiresAt,
    jti: crypto.randomBytes(12).toString('base64url'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`rt:${payloadB64}`).digest('base64url');
  const signedToken = `v2.${payloadB64}.${sig}`;
  const hash = hashRefreshToken(signedToken);
  refreshTokens[hash] = {
    phone_e164: normPhone,
    role,
    expires_at: expiresAt,
    created_at: new Date().toISOString(),
  };
  saveRefreshTokens(refreshTokens);
  return { refresh_token: signedToken, refresh_expires_at: expiresAt };
}

function verifySignedRefreshToken(
  rawToken: string
): { phone_e164: string; role: PortalRole; expires_at: number } | null {
  if (!rawToken.startsWith('v2.')) return null;
  const parts = rawToken.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(`rt:${payloadB64}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      phone_e164?: string;
      role?: PortalRole;
      exp?: number;
    };
    if (!decoded.phone_e164 || !decoded.role || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
      return null;
    }
    return {
      phone_e164: normalizePhone(decoded.phone_e164),
      role: decoded.role,
      expires_at: decoded.exp,
    };
  } catch {
    return null;
  }
}

function consumeAndRotateRefreshToken(
  rawToken: string
): { phone_e164: string; role: PortalRole; refresh_token: string; refresh_expires_at: number } | null {
  if (!rawToken || rawToken.length < 24) return null;
  const oldHash = hashRefreshToken(rawToken);
  if (revokedTokenHashes[oldHash]) return null;

  const record = refreshTokens[oldHash];
  if (record && Date.now() <= record.expires_at) {
    delete refreshTokens[oldHash];
    const next = issueRefreshToken(record.phone_e164, record.role);
    return {
      phone_e164: record.phone_e164,
      role: record.role,
      refresh_token: next.refresh_token,
      refresh_expires_at: next.refresh_expires_at,
    };
  }

  // Fallback for stateless v2 HMAC tokens across container restarts
  const verified = verifySignedRefreshToken(rawToken);
  if (verified) {
    const next = issueRefreshToken(verified.phone_e164, verified.role);
    return {
      phone_e164: verified.phone_e164,
      role: verified.role,
      refresh_token: next.refresh_token,
      refresh_expires_at: next.refresh_expires_at,
    };
  }

  if (record) {
    delete refreshTokens[oldHash];
    saveRefreshTokens(refreshTokens);
  }
  return null;
}

function revokeRefreshToken(rawToken: string): void {
  if (!rawToken) return;
  const hash = hashRefreshToken(rawToken);
  revokedTokenHashes[hash] = Date.now() + REFRESH_TTL_MS;
  saveRevokedTokens(revokedTokenHashes);
  if (refreshTokens[hash]) {
    delete refreshTokens[hash];
    saveRefreshTokens(refreshTokens);
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const verified = extractVerifiedSession(req);
  if (!verified || verified.role !== 'admin') {
    res.status(403).json({ error: 'Admin verification required. Please sign in with your private admin code.' });
    return;
  }
  next();
}

const TERMINAL_ORDER_STATUSES: OrderStatus[] = ['delivered', 'cancelled', 'rejected', 'auto_rejected'];

function deleteProofFileIfLocal(url?: string): void {
  const val = (url || '').trim();
  const match = val.match(/^\/uploads\/proofs\/([a-zA-Z0-9._-]+)$/);
  if (!match) return;
  const proofsDir = path.resolve(UPLOADS_DIR, 'proofs');
  const target = path.resolve(proofsDir, match[1]);
  if (!target.startsWith(proofsDir + path.sep)) return;
  try {
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch {
    // Safe ignore if already removed
  }
}

/**
 * Removes customer UPI payment screenshot from order record & deletes local proof image
 * once an order completes (delivered, cancelled, rejected, auto_rejected) so the DB stays data-only.
 */
function cleanupOrderPaymentProof(order: Order): boolean {
  if (!order.payment_screenshot_url && !order.payment_screenshot_at) {
    return false;
  }
  deleteProofFileIfLocal(order.payment_screenshot_url);
  delete order.payment_screenshot_url;
  delete order.payment_screenshot_at;
  return true;
}

function sweepOrphanedProofFiles(orders: Order[]): void {
  const proofsDir = path.resolve(UPLOADS_DIR, 'proofs');
  try {
    if (!fs.existsSync(proofsDir)) return;
    const activeFiles = new Set(
      orders
        .filter((o) => !TERMINAL_ORDER_STATUSES.includes(o.status) && typeof o.payment_screenshot_url === 'string')
        .map((o) => o.payment_screenshot_url!.trim())
    );
    for (const file of fs.readdirSync(proofsDir)) {
      const publicUrl = `/uploads/proofs/${file}`;
      if (!activeFiles.has(publicUrl)) {
        deleteProofFileIfLocal(publicUrl);
      }
    }
  } catch {
    // Ignore cleanup sweep errors
  }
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
          coupons: Array.isArray(parsed.config?.coupons) ? parsed.config.coupons : [...DEFAULT_COUPONS],
          blocked_phones: Array.isArray(parsed.config?.blocked_phones) ? parsed.config.blocked_phones : [],
          layout: normalizeLayoutConfig(parsed.config?.layout),
        };
        parsed.milk_subscriptions = Array.isArray(parsed.milk_subscriptions)
          ? parsed.milk_subscriptions
          : [];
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
          login_code: '9963',
        };
        if (tejaIdx >= 0) {
          parsed.staff_allowlist[tejaIdx] = { ...parsed.staff_allowlist[tejaIdx], ...tejaEntry };
        } else {
          parsed.staff_allowlist.unshift(tejaEntry);
        }
        // Backfill default short login_code for seeded shop/rider entries if absent
        const defaultCodes: Record<string, string> = {
          '+919848022334': 'shop1',
          '+919848022336': 'shop2',
          '+919848033445': 'rider1',
          '+919848033446': 'rider2',
        };
        parsed.staff_allowlist = parsed.staff_allowlist.map((entry) => {
          const norm = normalizePhone(entry.phone_e164);
          if (!entry.login_code && defaultCodes[norm]) {
            return { ...entry, login_code: defaultCodes[norm] };
          }
          return entry;
        });
        // Ensure every shop sits strictly INSIDE its Complex 1-3 real Kollur 2BHK boundary
        const seedShops = createSeedState().shops;
        parsed.shops = parsed.shops.map((shop, idx) => {
          const seeded = seedShops.find((s) => s.id === shop.id);
          const candidateCoords = seeded
            ? { lat: seeded.lat, lng: seeded.lng }
            : { lat: shop.lat, lng: shop.lng };
          const inside = ensurePointInsideComplex(shop.complex_id, candidateCoords, idx);
          return {
            ...shop,
            lat: inside.lat,
            lng: inside.lng,
            upi_id: isValidUpiId(shop.upi_id) ? shop.upi_id : seeded?.upi_id || `${shop.id.replace(/[^a-z0-9]/gi, '').toLowerCase()}@okicici`,
            upi_name: shop.upi_name || shop.name_i18n.en.replace(/Kolluru/gi, 'Kollur'),
            name_i18n: {
              en: shop.name_i18n.en.replace(/Kolluru/gi, 'Kollur'),
              te: shop.name_i18n.te.replace(/కొల్లూరు/g, 'కొల్లూర్'),
              hi: shop.name_i18n.hi.replace(/कोल्लूरू/g, 'कोल्लूर'),
              ur: shop.name_i18n.ur.replace(/کولورو/g, 'کولور'),
            },
          };
        });
        parsed.orders = parsed.orders.map((order) => {
          const nextOrder: Order = {
            ...order,
            door_pay_mode: normalizeDoorPayMode(order.door_pay_mode),
          };
          if (TERMINAL_ORDER_STATUSES.includes(nextOrder.status)) {
            cleanupOrderPaymentProof(nextOrder);
          }
          return nextOrder;
        });
        sweepOrphanedProofFiles(parsed.orders);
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
    fs.writeFileSync(DB_FILE, JSON.stringify(state), 'utf-8');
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

function resolveLoginIdentifier(rawInput: string): {
  phone: string;
  allow: StaffAllowlistEntry | null;
  usedCode: boolean;
} {
  const trimmed = rawInput.trim();
  const lowered = trimmed.toLowerCase();
  if (lowered) {
    const byCode = db.staff_allowlist.find(
      (entry) =>
        entry.is_active &&
        typeof entry.login_code === 'string' &&
        entry.login_code.trim().toLowerCase() === lowered
    );
    if (byCode) {
      return { phone: normalizePhone(byCode.phone_e164), allow: byCode, usedCode: true };
    }
    if (lowered === '9963') {
      const adminEntry = db.staff_allowlist.find((e) => e.is_active && e.role === 'admin') ?? null;
      return {
        phone: adminEntry ? normalizePhone(adminEntry.phone_e164) : '+919030197951',
        allow: adminEntry,
        usedCode: true,
      };
    }
  }
  const phone = normalizePhone(trimmed);
  const byPhone = db.staff_allowlist.find(
    (entry) => entry.is_active && normalizePhone(entry.phone_e164) === phone
  ) ?? null;
  return { phone, allow: byPhone, usedCode: false };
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
        cleanupOrderPaymentProof(order);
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

function sanitizeProductThumbUrl(raw?: string): string | null {
  const val = (raw || '').trim();
  if (!val) return null;
  if (val.startsWith('/src/') || val.startsWith('/assets/')) return val;
  if (/^\/uploads\/(products|proofs)\/[a-zA-Z0-9._-]+$/.test(val) && val.length <= 256) return val;
  if (/^https:\/\//i.test(val) && val.length <= 512) return val;
  // Allow clean WebP/JPEG/PNG data URLs for product photos & payment screenshots; strictly disallow SVG/HTML scripts
  if (/^data:image\/(webp|jpeg|jpg|png);base64,[a-zA-Z0-9+/=]+$/.test(val) && val.length <= 3_000_000) {
    return val;
  }
  return null;
}

function normalizeGatewayBaseUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
}

async function dispatchWahaCoreMessage(waPhoneDigits: string, message: string): Promise<boolean> {
  const rawBaseUrl = process.env.WAHA_BASE_URL || '';
  const baseUrl = normalizeGatewayBaseUrl(rawBaseUrl);
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) return false;

  const session = (process.env.WAHA_SESSION || 'default').trim() || 'default';
  const apiKey = (process.env.WAHA_API_KEY || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    // Matches devlikeapro/waha Core REST API: POST /api/sendText
    const endpoint = `${baseUrl}/api/sendText`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['X-Api-Key'] = apiKey;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        session,
        chatId: `${waPhoneDigits}@c.us`,
        text: message,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchOpenWaMessage(waPhoneDigits: string, message: string): Promise<boolean> {
  const rawBaseUrl = process.env.OPENWA_BASE_URL || process.env.WHATSAPP_GATEWAY_URL || '';
  const baseUrl = normalizeGatewayBaseUrl(rawBaseUrl);
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) return false;

  const sessionId = (process.env.OPENWA_SESSION_ID || 'default').trim() || 'default';
  const apiKey = (process.env.OPENWA_API_KEY || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    // Matches rmyndharis/OpenWA REST API: POST /api/sessions/{sessionId}/messages
    const endpoint = `${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/messages`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['X-API-Key'] = apiKey;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        chatId: `${waPhoneDigits}@c.us`,
        text: message,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function resolveAllowedOrigin(originHeader?: string): string | null {
  if (!originHeader) return null;
  const origin = originHeader.trim();
  const fixedAllowed = new Set<string>([
    'capacitor://localhost',
    'http://localhost',
    'https://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const extraOrigin = (process.env.ALLOWED_ORIGIN || '').trim().replace(/\/+$/, '');
  if (appUrl) fixedAllowed.add(appUrl);
  if (extraOrigin) fixedAllowed.add(extraOrigin);
  if (fixedAllowed.has(origin)) return origin;
  if (/^https:\/\/[a-z0-9.-]+\.run\.app$/i.test(origin)) return origin;
  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Compress API JSON responses automatically via gzip to save bandwidth on mobile/APK
  app.use('/api', (req, res, next) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(acceptEnc)) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const jsonStr = JSON.stringify(body);
      if (Buffer.byteLength(jsonStr, 'utf-8') < 1024) {
        return origJson(body);
      }
      const gz = zlib.gzipSync(jsonStr, { level: 6 });
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', String(gz.length));
      return res.send(gz);
    }) as Response['json'];
    next();
  });

  // Simple in-memory rate limit on auth code/OTP routes to block brute force
  const authAttemptLog = new Map<string, { count: number; resetAt: number }>();
  const checkAuthRateLimit = (req: Request, res: Response): boolean => {
    const ip = req.ip || req.socket.remoteAddress || 'local';
    const now = Date.now();
    const cur = authAttemptLog.get(ip);
    if (!cur || now > cur.resetAt) {
      authAttemptLog.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
      return true;
    }
    if (cur.count >= 30) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.' });
      return false;
    }
    cur.count += 1;
    return true;
  };

  // Origin-checked CORS for Capacitor Android/iOS apps and hosted Cloud Run previews
  app.use((req, res, next) => {
    const allowedOrigin = resolveAllowedOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Webhook-Secret');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Serve compressed user/shop uploads safely from confined directory
  fs.mkdirSync(path.join(UPLOADS_DIR, 'products'), { recursive: true });
  fs.mkdirSync(path.join(UPLOADS_DIR, 'proofs'), { recursive: true });
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=604800');
      next();
    },
    express.static(UPLOADS_DIR)
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      server_time: new Date().toISOString(),
      waha_configured: Boolean(process.env.WAHA_BASE_URL),
      openwa_configured: Boolean(process.env.OPENWA_BASE_URL || process.env.WHATSAPP_GATEWAY_URL),
    });
  });

  app.get('/api/state', (req, res) => {
    runAutoRejectSweep();
    db.server_time = new Date().toISOString();
    const isAdmin = extractVerifiedSession(req)?.role === 'admin';
    if (isAdmin) {
      res.json(db);
      return;
    }
    res.json({
      ...db,
      staff_allowlist: db.staff_allowlist.map(({ login_code: _hidden, ...rest }) => rest),
    });
  });

  // Dispatched OTP cache for strict verification (expires after 10 minutes)
  const pendingOtps: Record<string, { code: string; expires_at: number; created_at: string }> = {};

  // Dispatches 4-digit verification code via WAHA/OpenWA or WhatsApp URL,
  // routes 9963 directly to Admin PIN, and logs in shopkeepers/riders directly via their assigned partner code
  app.post('/api/auth/otp/send', async (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const raw = String(req.body?.phone ?? '');
    const resolved = resolveLoginIdentifier(raw);
    const phone = resolved.phone;
    const cleanDigits = phone.replace(/\D/g, '');

    // Admin shortcut strictly requires the private shortcut code (9963), never a mobile number
    if (resolved.usedCode && resolved.allow && resolved.allow.role === 'admin') {
      res.json({
        success: true,
        phone_e164: 'Admin Shortcut',
        is_admin_shortcut: true,
        admin_setup_required: !isAdminCodeConfigured(),
        admin_code_required: isAdminCodeConfigured(),
        message: isAdminCodeConfigured()
          ? 'Enter your private security PIN to continue.'
          : 'Create a private security PIN to continue.',
      });
      return;
    }

    // Shopkeeper or Delivery Rider signing in with their Admin-assigned login code
    if (resolved.usedCode && resolved.allow && (resolved.allow.role === 'shop' || resolved.allow.role === 'delivery')) {
      const role = resolved.allow.role;
      const token = signSessionToken(phone, role);
      const refresh = issueRefreshToken(phone, role);
      const savedProfile = userProfiles[phone] ?? upsertUserProfile(phone, { full_name: resolved.allow.label });
      res.json({
        success: true,
        is_staff_code_login: true,
        status: 'authenticated',
        phone_e164: phone,
        role,
        shop_id: resolved.allow.shop_id ?? null,
        rider_id: resolved.allow.rider_id ?? null,
        label: resolved.allow.label,
        token,
        refresh_token: refresh.refresh_token,
        refresh_expires_at: refresh.refresh_expires_at,
        profile: savedProfile,
        message: `Signed in as ${resolved.allow.label}.`,
      });
      return;
    }

    if (cleanDigits.length < 10) {
      res.status(400).json({ error: 'Please enter a valid 10-digit WhatsApp number.' });
      return;
    }

    const code = String(Math.floor(1000 + Math.random() * 9000));
    pendingOtps[phone] = {
      code,
      expires_at: Date.now() + 10 * 60 * 1000,
      created_at: new Date().toISOString(),
    };

    const waPhone = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
    const waMsg = `*${code}* is your Kollur Kart login code.`;
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${encodeURIComponent(waPhone)}&text=${encodeURIComponent(waMsg)}`;

    const wahaSent = await dispatchWahaCoreMessage(waPhone, waMsg);
    const openwaSent = wahaSent ? false : await dispatchOpenWaMessage(waPhone, waMsg);
    const gatewaySent = wahaSent || openwaSent;

    const n8nWebhook = process.env.N8N_WEBHOOK_URL || process.env.WHATSAPP_WEBHOOK_URL;
    if (!gatewaySent && n8nWebhook) {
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
      openwa_sent: gatewaySent,
      waha_sent: wahaSent,
      gateway_provider: wahaSent ? 'waha' : openwaSent ? 'openwa' : null,
      resolved_role: 'customer',
      message: wahaSent
        ? `Verification code sent via WAHA to WhatsApp (+${waPhone}).`
        : openwaSent
          ? `Verification code sent via OpenWA to WhatsApp (+${waPhone}).`
          : `Verification code ready for WhatsApp (+${waPhone}). Enter 4-digit code to sign in.`,
      whatsapp_url: whatsappUrl,
      expires_in_seconds: 600,
    });
  });

  // Direct Admin Login via shortcut (9963) + private Admin Security Code (still cryptographically verified!)
  app.post('/api/auth/admin/direct', (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const raw = String(req.body?.identifier ?? '');
    const adminCode = String(req.body?.admin_code ?? '').trim();
    const resolved = resolveLoginIdentifier(raw);

    if (!resolved.usedCode || !resolved.allow || resolved.allow.role !== 'admin') {
      res.status(403).json({ error: 'Admin identifier not recognized.' });
      return;
    }
    if (!isAdminCodeConfigured()) {
      res.json({
        status: 'admin_setup_required',
        phone_e164: resolved.phone,
      });
      return;
    }
    if (!adminCode) {
      res.json({
        status: 'admin_code_required',
        phone_e164: resolved.phone,
      });
      return;
    }
    if (!verifyAdminCode(adminCode)) {
      res.status(403).json({ error: 'Incorrect admin security code. Please try again.' });
      return;
    }
    const token = signSessionToken(resolved.phone, 'admin');
    const refresh = issueRefreshToken(resolved.phone, 'admin');
    res.json({
      status: 'authenticated',
      phone_e164: resolved.phone,
      role: 'admin' as PortalRole,
      shop_id: null,
      rider_id: null,
      label: resolved.allow.label,
      token,
      refresh_token: refresh.refresh_token,
      refresh_expires_at: refresh.refresh_expires_at,
      using_env_code: getEnvAdminCode().length > 0,
      profile: userProfiles[resolved.phone] ?? null,
    });
  });

  // Strict Phone + OTP authentication (verifies OTP before authenticating)
  app.post('/api/auth/otp', (req, res) => {
    const phoneRaw = String(req.body?.phone ?? '');
    const otp = String(req.body?.otp ?? '').trim();
    const adminCode = String(req.body?.admin_code ?? '').trim();
    const resolved = resolveLoginIdentifier(phoneRaw);
    const phone = resolved.phone;

    if (phone.length < 10) {
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      return;
    }

    if (!otp || otp.length !== 4) {
      res.status(400).json({ error: 'Please enter the 4-digit verification code sent to your WhatsApp.' });
      return;
    }

    // STRICT OTP AUTHENTICATION: Must match the dispatched WhatsApp OTP
    const record = pendingOtps[phone];
    const isMatchingDispatched = record && record.code === otp && Date.now() <= record.expires_at;

    if (!isMatchingDispatched) {
      res.status(401).json({
        error: 'Incorrect verification code. Please check your WhatsApp and enter the 4-digit code.',
      });
      return;
    }

    // Phone-number OTP logins strictly authenticate as 'customer' only.
    // Admin, shopkeeper, and rider accounts must sign in using their assigned login code.
    delete pendingOtps[phone];
    const role: PortalRole = 'customer';
    const token = signSessionToken(phone, role);
    const refresh = issueRefreshToken(phone, role);
    const savedProfile = userProfiles[phone] ?? upsertUserProfile(phone, { full_name: 'Verified Resident' });
    res.json({
      status: 'authenticated',
      phone_e164: phone,
      role,
      shop_id: null,
      rider_id: null,
      label: savedProfile?.full_name ?? 'Verified Resident',
      token,
      refresh_token: refresh.refresh_token,
      refresh_expires_at: refresh.refresh_expires_at,
      profile: savedProfile,
    });
  });

  // Rotate a 90-day refresh token silently so residents stay logged in for months
  app.post('/api/auth/refresh', (req, res) => {
    const rawRefresh = String(req.body?.refresh_token ?? '').trim();
    const rotated = consumeAndRotateRefreshToken(rawRefresh);
    if (!rotated) {
      res.status(401).json({ error: 'Session expired. Please sign in again via WhatsApp.' });
      return;
    }
    const phone = normalizePhone(rotated.phone_e164);
    const allow = db.staff_allowlist.find(
      (entry) => normalizePhone(entry.phone_e164) === phone && entry.is_active
    );
    const effectiveRole: PortalRole = allow
      ? allow.role
      : rotated.role === 'admin'
        ? 'customer'
        : rotated.role;
    if (rotated.role === 'admin' && effectiveRole !== 'admin') {
      revokeRefreshToken(rotated.refresh_token);
      res.status(401).json({ error: 'Admin access revoked.' });
      return;
    }
    const accessToken = signSessionToken(phone, effectiveRole);
    const savedProfile = userProfiles[phone] ?? null;
    res.json({
      status: 'authenticated',
      phone_e164: phone,
      role: effectiveRole,
      shop_id: allow?.shop_id ?? null,
      rider_id: allow?.rider_id ?? null,
      label: allow?.label ?? savedProfile?.full_name ?? 'Verified Resident',
      token: accessToken,
      refresh_token: rotated.refresh_token,
      refresh_expires_at: rotated.refresh_expires_at,
      profile: savedProfile,
    });
  });

  // Revoke refresh token on explicit sign-out
  app.post('/api/auth/logout', (req, res) => {
    const rawRefresh = String(req.body?.refresh_token ?? '').trim();
    if (rawRefresh) revokeRefreshToken(rawRefresh);
    res.json({ ok: true });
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
    const rawPhone = String(req.body?.phone ?? '');
    const resolved = resolveLoginIdentifier(rawPhone);
    const phone = resolved.phone;
    const otp = String(req.body?.otp ?? '').trim();
    const newCode = String(req.body?.new_code ?? '').trim();
    const confirmCode = String(req.body?.confirm_code ?? '').trim();

    if (isAdminCodeConfigured()) {
      res.status(409).json({ error: 'Admin security code is already configured.' });
      return;
    }
    const allow = resolved.usedCode && resolved.allow && resolved.allow.role === 'admin' ? resolved.allow : null;
    if (!allow) {
      res.status(403).json({ error: 'Only the private admin code can set the initial admin PIN.' });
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
    const refresh = issueRefreshToken(phone, 'admin');
    res.status(201).json({
      status: 'authenticated',
      phone_e164: phone,
      role: 'admin' as PortalRole,
      shop_id: null,
      rider_id: null,
      label: allow.label,
      token,
      refresh_token: refresh.refresh_token,
      refresh_expires_at: refresh.refresh_expires_at,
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
      upi_app,
      booked_note_inr,
      coupon_code,
      delivery_slot,
      delivery_instructions,
      delivery_note,
    } = req.body ?? {};

    if (db.config.maintenance_mode) {
      res.status(503).json({
        error: db.config.maintenance_message || 'Kollur Kart is briefly paused for maintenance.',
      });
      return;
    }

    const normCustPhone = customer_phone ? normalizePhone(String(customer_phone)) : '';
    const blocked = (db.config.blocked_phones || []).map((p) => normalizePhone(p));
    if (normCustPhone && blocked.includes(normCustPhone)) {
      res.status(403).json({
        error: 'This phone number is restricted from placing orders. Please contact Kollur Kart admin.',
      });
      return;
    }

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
    if (!shop || !isShopCurrentlyOpen(shop)) {
      const hoursLabel = formatShopHours(shop);
      res.status(409).json({
        error: shop?.holiday_note
          ? `Shop paused: ${shop.holiday_note}`
          : hoursLabel
            ? `Selected shop is currently closed (Open ${hoursLabel}).`
            : 'Selected shop is currently closed or unavailable.',
      });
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
    const cleanCoupon = typeof coupon_code === 'string' ? coupon_code.trim().toUpperCase() : '';
    const bill = calculateEnhancedBill(subtotal, totalQty, custComplex, shop.complex_id, db.config, cleanCoupon);
    const payMode: DoorPayMode = normalizeDoorPayMode(door_pay_mode);
    const validUpiApps: UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'fampay', 'other'];
    const chosenUpiApp: UpiAppId | undefined =
      payMode === 'upi' && validUpiApps.includes(upi_app) ? upi_app : payMode === 'upi' ? 'other' : undefined;
    const maxCod = Number(db.config.max_cod_order_inr ?? 2000);
    if (payMode === 'cash' && maxCod > 0 && bill.totalInr > maxCod) {
      res.status(400).json({
        error: `Cash on Delivery is capped at ₹${maxCod}. Please switch to Pay via UPI (Online) or split your order.`,
      });
      return;
    }

    const noteInr =
      payMode === 'cash'
        ? Math.max(bill.totalInr, Math.round(Number(booked_note_inr || bill.totalInr)))
        : null;

    const validSlots: DeliverySlot[] = ['now', 'morning_6_8', 'midday_12_2', 'evening_5_7', 'tomorrow_6_8'];
    const chosenSlot: DeliverySlot = validSlots.includes(delivery_slot) ? delivery_slot : 'now';
    const cleanInstructions = Array.isArray(delivery_instructions)
      ? delivery_instructions.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
      : [];
    const cleanNote = typeof delivery_note === 'string' ? delivery_note.trim().slice(0, 180) : '';
    const deliveryPin = generateDeliveryPin();

    const nowMs = Date.now();
    const deadlineIso = new Date(nowMs + db.config.sla_accept_seconds * 1000).toISOString();
    const paymentStatus: PaymentStatus | undefined = payMode === 'upi' ? 'pending' : undefined;
    const newOrder: Order = {
      id: orderId,
      order_code: nextOrderCode(),
      idempotency_key,
      customer_id: String(customer_id || 'cust-guest'),
      customer_name: String(customer_name || 'Resident'),
      customer_phone: normCustPhone,
      complex_id: custComplex,
      block_tower: String(block_tower || ''),
      flat_no: String(flat_no || ''),
      shop_id: shop.id,
      rider_id: shop.fulfillment_mode === 'shared_rider' ? pickAvailableRider(shop.complex_id) : 'rider-1',
      status: 'placed',
      subtotal_inr: bill.subtotalInr,
      delivery_fee_inr: bill.deliveryFeeInr,
      surcharge_inr: bill.surchargeInr,
      surge_fee_inr: bill.surgeFeeInr,
      discount_inr: bill.discountInr,
      coupon_code: bill.appliedCoupon?.code ?? null,
      total_inr: bill.totalInr,
      door_pay_mode: payMode,
      ...(paymentStatus ? { payment_status: paymentStatus } : {}),
      ...(chosenUpiApp ? { upi_app: chosenUpiApp } : {}),
      booked_note_inr: noteInr,
      rider_no_change_qr_requested: false,
      delivery_pin: deliveryPin,
      delivery_slot: chosenSlot,
      delivery_instructions: cleanInstructions,
      delivery_note: cleanNote,
      rating: null,
      accept_deadline_at: deadlineIso,
      created_at: new Date(nowMs).toISOString(),
      items: snapshots,
      events: [
        {
          id: `ev-${nowMs}`,
          order_id: orderId,
          status: 'placed',
          note: `Order sent to shop. 3:00 SLA timer started.${chosenSlot !== 'now' ? ` Slot: ${chosenSlot.replace(/_/g, ' ')}.` : ''}`,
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

  // Update order status (Shopkeeper / Rider transitions with handover PIN check)
  app.post('/api/orders/:id/status', (req, res) => {
    runAutoRejectSweep();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const nextStatus = req.body?.status as OrderStatus;
    const suppliedPin = String(req.body?.delivery_pin ?? '').trim();
    const verifiedSession = extractVerifiedSession(req);
    const isAdmin = verifiedSession?.role === 'admin';
    const isAdminBypass = isAdmin && req.body?.admin_override === true;

    const allowedStatuses: OrderStatus[] = [
      'placed',
      'accepted',
      'packing',
      'ready_for_pickup',
      'out_for_delivery',
      'delivered',
      'auto_rejected',
      'rejected',
      'cancelled',
    ];
    if (!allowedStatuses.includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }

    const terminalStatuses: OrderStatus[] = ['delivered', 'cancelled', 'rejected', 'auto_rejected'];
    if (terminalStatuses.includes(order.status) && !isAdminBypass) {
      res.status(409).json({ error: `Order is already ${order.status.replace(/_/g, ' ')}.` });
      return;
    }

    // Strict server-side transition & ownership check
    const staffEntry = verifiedSession
      ? db.staff_allowlist.find(
          (s) => s.is_active && normalizePhone(s.phone_e164) === normalizePhone(verifiedSession.phone_e164)
        )
      : null;
    const isOwningShop = verifiedSession?.role === 'shop' && staffEntry?.shop_id === order.shop_id;
    const isAssignedOrActiveRider = verifiedSession?.role === 'delivery';
    const isOwningCustomer =
      verifiedSession?.role === 'customer' &&
      normalizePhone(verifiedSession.phone_e164) === normalizePhone(order.customer_phone);

    if (nextStatus === 'cancelled') {
      if (!isAdmin && !isOwningCustomer && !isOwningShop) {
        res.status(403).json({ error: 'Sign in as the order owner or shopkeeper to cancel this order.' });
        return;
      }
    } else if (['accepted', 'packing', 'ready_for_pickup', 'rejected'].includes(nextStatus)) {
      if (!isAdmin && !isOwningShop) {
        res.status(403).json({ error: 'Only the shopkeeper or admin can update shop preparation status.' });
        return;
      }
    } else if (['out_for_delivery', 'delivered'].includes(nextStatus)) {
      if (!isAdmin && !isAssignedOrActiveRider && !isOwningShop) {
        res.status(403).json({ error: 'Only the delivery rider, shopkeeper, or admin can update delivery status.' });
        return;
      }
    } else if (!isAdminBypass) {
      res.status(403).json({ error: 'Status transition not allowed.' });
      return;
    }

    if (nextStatus === 'delivered' && order.delivery_pin && !isAdminBypass) {
      if (!suppliedPin) {
        res.status(400).json({ error: 'Enter the customer\'s 4-digit Delivery PIN to complete handover.' });
        return;
      }
      if (suppliedPin !== order.delivery_pin) {
        res.status(403).json({ error: 'Incorrect Delivery PIN. Ask the resident for their 4-digit handover PIN.' });
        return;
      }
    }

    const defaultNote =
      nextStatus === 'cancelled' && isOwningCustomer
        ? 'Cancelled by customer.'
        : `Status updated to ${nextStatus}.`;
    const note = String(req.body?.note || defaultNote).slice(0, 200);
    order.status = nextStatus;
    const cleanedProof = TERMINAL_ORDER_STATUSES.includes(nextStatus)
      ? cleanupOrderPaymentProof(order)
      : false;
    order.events.push({
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      order_id: order.id,
      status: nextStatus,
      note: cleanedProof ? `${note} Payment proof deleted after completion.` : note,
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

  // Server-verified Payment Webhook (HMAC/shared secret via UPI_WEBHOOK_SECRET or PAYMENT_WEBHOOK_SECRET,
  // or authenticated Admin / owning Shopkeeper session). Customers cannot self-mark orders paid.
  app.post('/api/payments/upi-webhook', (req, res) => {
    const webhookSecret = (process.env.UPI_WEBHOOK_SECRET || process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
    const headerSecret = String(req.headers['x-webhook-secret'] || '').trim();
    const verifiedSession = extractVerifiedSession(req);

    let authorized = false;
    let viaSecret = false;
    if (webhookSecret && headerSecret) {
      const a = crypto.createHash('sha256').update(headerSecret).digest();
      const b = crypto.createHash('sha256').update(webhookSecret).digest();
      authorized = crypto.timingSafeEqual(a, b);
      viaSecret = authorized;
    }
    if (!authorized && verifiedSession && (verifiedSession.role === 'admin' || verifiedSession.role === 'shop')) {
      authorized = true;
    }
    if (!authorized) {
      res.status(403).json({ error: 'Unauthorized payment verification webhook.' });
      return;
    }

    // Structured payment gateway webhook support: { order_code, amount_inr, payment_ref, upi_app }
    if (typeof req.body?.order_code === 'string' && typeof req.body?.amount_inr === 'number') {
      const code = req.body.order_code.trim().toUpperCase();
      const paidAmount = Math.round(req.body.amount_inr);
      const targetOrder = db.orders.find(
        (o) =>
          o.order_code.toUpperCase() === code &&
          isUpiDoorMode(o.door_pay_mode) &&
          o.payment_status !== 'paid' &&
          !['cancelled', 'rejected', 'auto_rejected'].includes(o.status)
      );
      if (!targetOrder) {
        res.json({ matched: false, reason: 'order_not_found_or_closed' });
        return;
      }
      if (paidAmount !== targetOrder.total_inr) {
        res.status(400).json({ error: 'Webhook amount does not match server order total.' });
        return;
      }
      const validApps: UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'fampay', 'other'];
      const appId: UpiAppId = validApps.includes(req.body?.upi_app)
        ? req.body.upi_app
        : targetOrder.upi_app || 'other';
      const ref = typeof req.body?.payment_ref === 'string' ? req.body.payment_ref.trim().slice(0, 35) : '';
      const paidAt = new Date().toISOString();
      targetOrder.payment_status = 'paid';
      targetOrder.payment_confirm_source = viaSecret ? 'shop_alert' : 'manual';
      targetOrder.paid_at = paidAt;
      targetOrder.upi_app = appId;
      if (ref) targetOrder.payment_ref = ref;
      targetOrder.events.push({
        id: `ev-wh-${Date.now()}`,
        order_id: targetOrder.id,
        status: targetOrder.status,
        note: `Server-verified payment webhook confirmed (${appId.toUpperCase()}${ref ? ` · Ref ${ref}` : ''}).`,
        created_at: paidAt,
      });
      saveDatabase(db);
      res.json({
        matched: true,
        order_id: targetOrder.id,
        order_code: targetOrder.order_code,
        amount_inr: targetOrder.total_inr,
        payment_status: 'paid',
        payment_confirm_source: targetOrder.payment_confirm_source,
      });
      return;
    }

    const rawText = String(req.body?.text ?? req.body?.body ?? '');
    const rawTitle = String(req.body?.title ?? '');
    const pkg = String(req.body?.package_name ?? '');
    if (!rawText.trim() && !rawTitle.trim()) {
      res.status(400).json({ error: 'Missing payment webhook payload.' });
      return;
    }

    const parsed = parseUpiPaymentNotification({ text: rawText, title: rawTitle, packageName: pkg });
    if (!parsed.isCreditAlert) {
      res.json({ matched: false, reason: 'ignored_non_credit' });
      return;
    }

    let scopedShopId = typeof req.body?.shop_id === 'string' ? req.body.shop_id : null;
    if (verifiedSession?.role === 'shop') {
      const allow = db.staff_allowlist.find(
        (s) => s.is_active && normalizePhone(s.phone_e164) === normalizePhone(verifiedSession.phone_e164)
      );
      if (allow?.shop_id) scopedShopId = allow.shop_id;
    }

    const matched = matchUpiNotificationToOrder(db.orders, parsed, {
      shopId: scopedShopId,
      direction: 'credit',
    });
    if (!matched) {
      res.json({
        matched: false,
        amount_inr: parsed.amountInr,
        order_code: parsed.orderCode,
      });
      return;
    }

    const paidAt = new Date().toISOString();
    matched.payment_status = 'paid';
    matched.payment_confirm_source = 'shop_alert';
    matched.paid_at = paidAt;
    matched.upi_app = matched.upi_app || parsed.appDetected;
    if (parsed.paymentRef) {
      matched.payment_ref = parsed.paymentRef;
    }
    matched.events.push({
      id: `ev-upi-${Date.now()}`,
      order_id: matched.id,
      status: matched.status,
      note: `Server-verified UPI alert confirmed (${parsed.appDetected.toUpperCase()}${parsed.paymentRef ? ` · Ref ${parsed.paymentRef}` : ''}).`,
      created_at: paidAt,
    });
    saveDatabase(db);

    res.json({
      matched: true,
      order_id: matched.id,
      order_code: matched.order_code,
      amount_inr: matched.total_inr,
      payment_status: 'paid',
      payment_confirm_source: matched.payment_confirm_source,
    });
  });

  // Save customer UPI payment screenshot proof on an order so shopkeeper can verify and mark paid
  app.post('/api/orders/:id/payment-proof', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (TERMINAL_ORDER_STATUSES.includes(order.status)) {
      res.status(409).json({ error: 'Completed or cancelled orders cannot accept new payment screenshots.' });
      return;
    }
    const safeProof = sanitizeProductThumbUrl(req.body?.screenshot_url);
    if (!safeProof) {
      res.status(400).json({ error: 'Invalid screenshot image. Please upload a JPG, PNG, or WebP photo.' });
      return;
    }
    if (order.payment_screenshot_url && order.payment_screenshot_url !== safeProof) {
      deleteProofFileIfLocal(order.payment_screenshot_url);
    }
    const validApps: UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'fampay', 'other'];
    const uploadedAt = new Date().toISOString();
    order.door_pay_mode = 'upi';
    if (validApps.includes(req.body?.upi_app)) {
      order.upi_app = req.body.upi_app;
    }
    order.payment_screenshot_url = safeProof;
    order.payment_screenshot_at = uploadedAt;
    order.events.push({
      id: `ev-proof-${Date.now()}`,
      order_id: order.id,
      status: order.status,
      note: 'Customer uploaded UPI payment screenshot.',
      created_at: uploadedAt,
    });
    saveDatabase(db);
    res.json({ order });
  });

  // Explicit UPI payment confirmation (strictly Shopkeeper of that shop or Admin — never customer self-verify)
  app.post('/api/orders/:id/confirm-upi', (req, res) => {
    const verifiedSession = extractVerifiedSession(req);
    if (!verifiedSession || (verifiedSession.role !== 'admin' && verifiedSession.role !== 'shop')) {
      res.status(403).json({
        error: 'Only the shopkeeper or admin can mark UPI payment as received. Upload your payment screenshot instead.',
      });
      return;
    }
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const staffEntry = verifiedSession
      ? db.staff_allowlist.find(
          (s) => s.is_active && normalizePhone(s.phone_e164) === normalizePhone(verifiedSession.phone_e164)
        )
      : null;
    const isAdmin = verifiedSession?.role === 'admin';
    const isOwningShop = verifiedSession?.role === 'shop' && staffEntry?.shop_id === order.shop_id;
    if (!isAdmin && !isOwningShop) {
      res.status(403).json({
        error: 'Only the shopkeeper or admin can mark UPI payment as received. Upload your payment screenshot instead.',
      });
      return;
    }
    const validApps: UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'fampay', 'other'];
    const appId: UpiAppId = validApps.includes(req.body?.upi_app) ? req.body.upi_app : order.upi_app || 'other';
    const ref = typeof req.body?.payment_ref === 'string' ? req.body.payment_ref.trim().slice(0, 35) : '';
    const paidAt = new Date().toISOString();
    order.door_pay_mode = 'upi';
    order.payment_status = 'paid';
    order.payment_confirm_source = 'manual';
    order.upi_app = appId;
    order.paid_at = paidAt;
    if (ref) order.payment_ref = ref;
    order.events.push({
      id: `ev-paid-${Date.now()}`,
      order_id: order.id,
      status: order.status,
      note: `UPI payment verified & marked Paid by ${isAdmin ? 'Admin' : 'Shopkeeper'} (${appId.toUpperCase()}${ref ? ` · Ref ${ref}` : ''}).`,
      created_at: paidAt,
    });
    saveDatabase(db);
    res.json({ order });
  });

  // Post-delivery 5-star rating
  app.post('/api/orders/:id/rate', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (order.status !== 'delivered') {
      res.status(400).json({ error: 'You can rate an order after delivery.' });
      return;
    }
    const rawStars = Math.round(Number(req.body?.stars || 0));
    if (rawStars < 1 || rawStars > 5) {
      res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : '';
    order.rating = {
      stars: rawStars,
      note,
      created_at: new Date().toISOString(),
    };
    saveDatabase(db);
    res.json({ order });
  });

  // Compressed photo uploader: Cloudinary -> ImgBB -> confined local /uploads storage
  app.post('/api/upload-image', async (req, res) => {
    const rawDataUrl = String(req.body?.data_url ?? '').trim();
    const match = rawDataUrl.match(/^data:image\/(webp|jpeg|jpg|png);base64,([a-zA-Z0-9+/=]+)$/);
    if (!match || rawDataUrl.length > 3_000_000) {
      res.status(400).json({ error: 'Invalid image payload. Supported: compressed WebP, JPEG, or PNG.' });
      return;
    }
    const mimeSubtype = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
    const ext = mimeSubtype === 'jpeg' ? 'jpg' : mimeSubtype;
    const base64Body = match[2];
    const folder = req.body?.folder === 'proofs' ? 'proofs' : 'products';

    // 1) Optional free Cloudinary CDN upload (unsigned preset configured in server env)
    const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
    const uploadPreset = (process.env.CLOUDINARY_UPLOAD_PRESET || '').trim();
    if (cloudName && uploadPreset) {
      try {
        const form = new URLSearchParams();
        form.set('file', rawDataUrl);
        form.set('upload_preset', uploadPreset);
        form.set('folder', `kollur-kart/${folder}`);
        const cloudResp = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
        if (cloudResp.ok) {
          const cloudData = (await cloudResp.json()) as { secure_url?: string };
          if (cloudData.secure_url && /^https:\/\//i.test(cloudData.secure_url)) {
            res.json({ url: cloudData.secure_url, provider: 'cloudinary' });
            return;
          }
        }
      } catch {
        // Fall through cleanly to next free host / local storage
      }
    }

    // 2) Optional free ImgBB hosting
    const imgbbKey = (process.env.IMGBB_API_KEY || '').trim();
    if (imgbbKey) {
      try {
        const form = new URLSearchParams();
        form.set('key', imgbbKey);
        form.set('image', base64Body);
        const bbResp = await fetch('https://api.imgbb.com/1/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
        if (bbResp.ok) {
          const bbData = (await bbResp.json()) as { data?: { url?: string } };
          if (bbData.data?.url && /^https:\/\//i.test(bbData.data.url)) {
            res.json({ url: bbData.data.url, provider: 'imgbb' });
            return;
          }
        }
      } catch {
        // Fall through to local confined uploads storage
      }
    }

    // 3) Confined local uploads directory (/uploads/...)
    const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const targetDir = path.resolve(UPLOADS_DIR, folder);
    const resolvedFile = path.resolve(targetDir, fileName);
    if (!resolvedFile.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }
    try {
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(resolvedFile, Buffer.from(base64Body, 'base64'));
      res.json({ url: `/uploads/${folder}/${fileName}`, provider: 'local' });
    } catch {
      // Safe fallback to compact WebP/JPEG data URL on read-only serverless fs
      res.json({ url: rawDataUrl, provider: 'inline' });
    }
  });

  // Live Rider GPS heartbeat (updates rider location & active delivery orders)
  app.post('/api/rider/location', (req, res) => {
    const verifiedSession = extractVerifiedSession(req);
    if (!verifiedSession || (verifiedSession.role !== 'delivery' && verifiedSession.role !== 'admin')) {
      res.status(403).json({ error: 'Only an authenticated delivery rider or admin can broadcast GPS location.' });
      return;
    }
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid GPS latitude and longitude are required.' });
      return;
    }
    const heading = typeof req.body?.heading === 'number' && Number.isFinite(req.body.heading) ? Math.round(req.body.heading) : undefined;
    const accuracy = typeof req.body?.accuracy === 'number' && Number.isFinite(req.body.accuracy) ? Math.round(req.body.accuracy) : undefined;
    const staffEntry = db.staff_allowlist.find(
      (s) => s.is_active && normalizePhone(s.phone_e164) === normalizePhone(verifiedSession.phone_e164)
    );
    const requestedRiderId = typeof req.body?.rider_id === 'string' ? req.body.rider_id.trim() : '';
    const riderId =
      verifiedSession.role === 'admin' && requestedRiderId
        ? requestedRiderId
        : staffEntry?.rider_id || requestedRiderId || db.riders[0]?.id || 'rider-1';

    const nowIso = new Date().toISOString();
    const riderProfile = db.riders.find((r) => r.id === riderId);
    if (riderProfile) {
      riderProfile.last_lat = Number(lat.toFixed(6));
      riderProfile.last_lng = Number(lng.toFixed(6));
      riderProfile.last_location_at = nowIso;
    }

    const riderLocation = {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      ...(heading !== undefined ? { heading } : {}),
      ...(accuracy !== undefined ? { accuracy } : {}),
      updated_at: nowIso,
    };

    const updatedOrderIds: string[] = [];
    for (const order of db.orders) {
      if (
        order.rider_id === riderId &&
        ['accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(order.status)
      ) {
        order.rider_location = riderLocation;
        updatedOrderIds.push(order.id);
      }
    }
    saveDatabase(db);
    res.json({ ok: true, rider_id: riderId, rider_location: riderLocation, updated_order_ids: updatedOrderIds });
  });

  // Shopkeeper self-service Open / Holiday Pause toggle
  app.patch('/api/shops/:id/status', (req, res) => {
    const shop = db.shops.find((s) => s.id === req.params.id);
    if (!shop) {
      res.status(404).json({ error: 'Shop not found.' });
      return;
    }
    if (typeof req.body?.is_open === 'boolean') {
      shop.is_open = req.body.is_open;
    }
    if (typeof req.body?.holiday_note === 'string') {
      shop.holiday_note = req.body.holiday_note.trim().slice(0, 120);
    }
    saveDatabase(db);
    res.json({ shop });
  });

  // Daily Milk Subscriptions (ONLY for milk products)
  app.get('/api/milk-subscriptions', (_req, res) => {
    db.milk_subscriptions = Array.isArray(db.milk_subscriptions) ? db.milk_subscriptions : [];
    res.json({ milk_subscriptions: db.milk_subscriptions });
  });

  app.post('/api/milk-subscriptions', (req, res) => {
    const body = req.body ?? {};
    const product = db.products.find((p) => p.id === body.product_id);
    if (!product) {
      res.status(404).json({ error: 'Milk product not found.' });
      return;
    }
    const slot = body.slot === 'evening_5_7' ? 'evening_5_7' : 'morning_6_8';
    const paymentMode: DoorPayMode = normalizeDoorPayMode(body.payment_mode);
    const validUpiApps: UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'fampay', 'other'];
    const chosenUpiApp: UpiAppId | undefined =
      paymentMode === 'upi' && validUpiApps.includes(body.upi_app) ? body.upi_app : paymentMode === 'upi' ? 'other' : undefined;
    const months = clampSubscriptionMonths(Number(body.months || 1));
    const qty = Math.max(1, Math.min(10, Math.round(Number(body.qty || 1))));
    const quote = calculateMilkSubscriptionQuote({
      product,
      qtyPerDay: qty,
      months,
      advancePct: db.config.milk_sub_advance_pct,
    });
    const sub: MilkSubscription = {
      id: `msub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customer_phone: body.customer_phone ? normalizePhone(String(body.customer_phone)) : '',
      customer_name: String(body.customer_name || 'Resident').trim().slice(0, 60),
      product_id: product.id,
      product_title: product.name_i18n.en,
      shop_id: product.shop_id,
      qty: quote.qtyPerDay,
      months: quote.months,
      slot,
      unit_price_inr: product.price_inr,
      monthly_price_inr: quote.monthlyRateInr,
      total_amount_inr: quote.totalAmountInr,
      advance_pct: quote.advancePct,
      upfront_amount_inr: quote.upfrontAmountInr,
      payment_mode: paymentMode,
      ...(chosenUpiApp ? { upi_app: chosenUpiApp } : {}),
      payment_status: 'advance_pending',
      starts_on: quote.startsOn,
      ends_on: quote.endsOn,
      complex_id: body.complex_id === 2 ? 2 : body.complex_id === 3 ? 3 : 1,
      block_tower: String(body.block_tower || 'Block 1'),
      flat_no: String(body.flat_no || ''),
      status: 'active',
      created_at: new Date().toISOString(),
    };
    db.milk_subscriptions = Array.isArray(db.milk_subscriptions) ? db.milk_subscriptions : [];
    db.milk_subscriptions.unshift(sub);
    saveDatabase(db);
    res.status(201).json({ subscription: sub });
  });

  app.patch('/api/milk-subscriptions/:id', (req, res) => {
    db.milk_subscriptions = Array.isArray(db.milk_subscriptions) ? db.milk_subscriptions : [];
    const sub = db.milk_subscriptions.find((s) => s.id === req.params.id);
    if (!sub) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    if (req.body?.status === 'active' || req.body?.status === 'paused') {
      sub.status = req.body.status;
    }
    if (req.body?.payment_status === 'advance_paid' || req.body?.payment_status === 'advance_pending') {
      sub.payment_status = req.body.payment_status;
    }
    if (req.body?.slot === 'morning_6_8' || req.body?.slot === 'evening_5_7') {
      sub.slot = req.body.slot;
    }
    const nextQty =
      typeof req.body?.qty === 'number'
        ? Math.max(1, Math.min(10, Math.round(req.body.qty)))
        : sub.qty;
    const nextMonths =
      typeof req.body?.months === 'number'
        ? clampSubscriptionMonths(req.body.months)
        : clampSubscriptionMonths(sub.months ?? 1);
    if (typeof req.body?.qty === 'number' || typeof req.body?.months === 'number') {
      const product = db.products.find((p) => p.id === sub.product_id) ?? {
        price_inr: sub.unit_price_inr,
        monthly_sub_price_inr: sub.monthly_price_inr,
      };
      const quote = calculateMilkSubscriptionQuote({
        product,
        qtyPerDay: nextQty,
        months: nextMonths,
        advancePct: sub.advance_pct ?? db.config.milk_sub_advance_pct,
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
    saveDatabase(db);
    res.json({ subscription: sub });
  });

  app.delete('/api/milk-subscriptions/:id', (req, res) => {
    db.milk_subscriptions = (db.milk_subscriptions || []).filter((s) => s.id !== req.params.id);
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/products/:id/like', (req, res) => {
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const liked = Boolean(req.body?.liked);
    const current =
      typeof prod.likes_count === 'number' && Number.isFinite(prod.likes_count)
        ? prod.likes_count
        : 0;
    const next = Math.max(0, current + (liked ? 1 : -1));
    prod.likes_count = next;
    saveDatabase(db);
    res.json({ product_id: prod.id, likes_count: next });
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

  // Shopkeeper & Admin product create/update/toggle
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

    const priceInr = Math.max(1, Math.round(Number(payload.price_inr || 50)));
    const mrpInr = Math.max(priceInr, Math.round(Number(payload.mrp_inr || priceInr)));
    const monthlySubPrice =
      typeof payload.monthly_sub_price_inr === 'number' && payload.monthly_sub_price_inr > 0
        ? Math.round(payload.monthly_sub_price_inr)
        : undefined;

    const safeThumb = sanitizeProductThumbUrl(payload.thumb_url);
    const newProduct: ShopProduct = {
      id: `p-${Date.now()}`,
      shop_id: payload.shop_id,
      name_i18n: {
        en: englishName,
        te: payload.name_i18n?.te || englishName,
        hi: payload.name_i18n?.hi || englishName,
        ur: payload.name_i18n?.ur || englishName,
      },
      category: slugifyCategoryId(String(payload.category || 'staples')) || 'staples',
      unit_label: payload.unit_label || '1 unit',
      price_inr: priceInr,
      mrp_inr: mrpInr,
      monthly_sub_price_inr: monthlySubPrice,
      is_combo: Boolean(payload.is_combo),
      combo_items: Array.isArray(payload.combo_items) ? payload.combo_items : [],
      in_stock: payload.in_stock !== false,
      is_milk: Boolean(payload.is_milk),
      is_restricted_blocked: false,
      thumb_url: safeThumb || '/src/assets/images/prod_staples_grains_1797883196156.jpg',
      description:
        typeof payload.description === 'string' && payload.description.trim()
          ? payload.description.trim().slice(0, 400)
          : undefined,
      likes_count: 0,
    };
    db.products.unshift(newProduct);
    saveDatabase(db);
    res.status(201).json({ product: newProduct });
  });

  app.post('/api/products/bulk', (req, res) => {
    const shopId = typeof req.body?.shop_id === 'string' ? req.body.shop_id.trim() : '';
    const rawItems = Array.isArray(req.body?.items) ? (req.body.items as Array<Partial<ShopProduct>>) : [];
    if (!shopId || !db.shops.some((s) => s.id === shopId)) {
      res.status(400).json({ error: 'Valid shop_id is required for bulk catalog import.' });
      return;
    }
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'No items provided in bulk payload.' });
      return;
    }
    if (rawItems.length > 250) {
      res.status(400).json({ error: 'Maximum 250 products per bulk import batch.' });
      return;
    }

    const created: ShopProduct[] = [];
    const skipped: string[] = [];
    const baseTs = Date.now();

    rawItems.forEach((payload, idx) => {
      const englishName = payload?.name_i18n?.en?.trim() || '';
      if (!englishName) {
        skipped.push(`Row ${idx + 1}: Missing item name.`);
        return;
      }
      if (isRestrictedItemQuery(englishName)) {
        skipped.push(`${englishName}: Restricted non-grocery item skipped.`);
        return;
      }

      const priceInr = Math.max(1, Math.round(Number(payload.price_inr || 50)));
      const mrpInr = Math.max(priceInr, Math.round(Number(payload.mrp_inr || priceInr)));
      const monthlySubPrice =
        typeof payload.monthly_sub_price_inr === 'number' && payload.monthly_sub_price_inr > 0
          ? Math.round(payload.monthly_sub_price_inr)
          : undefined;
      const safeThumb = sanitizeProductThumbUrl(payload.thumb_url);

      const newProduct: ShopProduct = {
        id: `p-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        shop_id: shopId,
        name_i18n: {
          en: englishName.slice(0, 80),
          te: (payload.name_i18n?.te || englishName).trim().slice(0, 80),
          hi: (payload.name_i18n?.hi || englishName).trim().slice(0, 80),
          ur: (payload.name_i18n?.ur || englishName).trim().slice(0, 80),
        },
        category: slugifyCategoryId(String(payload.category || 'staples')) || 'staples',
        unit_label: (payload.unit_label || '1 unit').trim().slice(0, 40) || '1 unit',
        price_inr: priceInr,
        mrp_inr: mrpInr,
        monthly_sub_price_inr: monthlySubPrice,
        is_combo: Boolean(payload.is_combo),
        combo_items: Array.isArray(payload.combo_items) ? payload.combo_items : [],
        in_stock: payload.in_stock !== false,
        is_milk: Boolean(payload.is_milk),
        is_restricted_blocked: false,
        thumb_url: safeThumb || '/src/assets/images/prod_staples_grains_1797883196156.jpg',
        description:
          typeof payload.description === 'string' && payload.description.trim()
            ? payload.description.trim().slice(0, 400)
            : undefined,
        likes_count: 0,
      };
      created.push(newProduct);
    });

    if (created.length === 0) {
      res.status(400).json({ error: skipped[0] || 'No valid grocery items found to import.' });
      return;
    }

    db.products = [...created, ...db.products];
    saveDatabase(db);
    res.status(201).json({ products: created, skipped });
  });

  app.patch('/api/products/:id', (req, res) => {
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (typeof req.body?.price_inr === 'number' && Number.isFinite(req.body.price_inr)) {
      prod.price_inr = Math.max(1, Math.round(req.body.price_inr));
      if (prod.mrp_inr < prod.price_inr) {
        prod.mrp_inr = prod.price_inr;
      }
    }
    if (typeof req.body?.mrp_inr === 'number' && Number.isFinite(req.body.mrp_inr)) {
      prod.mrp_inr = Math.max(1, Math.round(req.body.mrp_inr));
    }
    if (typeof req.body?.monthly_sub_price_inr === 'number' && Number.isFinite(req.body.monthly_sub_price_inr)) {
      if (req.body.monthly_sub_price_inr > 0) {
        prod.monthly_sub_price_inr = Math.round(req.body.monthly_sub_price_inr);
      } else {
        delete prod.monthly_sub_price_inr;
      }
    } else if (req.body?.monthly_sub_price_inr === null) {
      delete prod.monthly_sub_price_inr;
    }
    if (typeof req.body?.in_stock === 'boolean') {
      prod.in_stock = req.body.in_stock;
    }
    if (typeof req.body?.low_stock === 'boolean') {
      prod.low_stock = req.body.low_stock;
    }
    if (typeof req.body?.is_milk === 'boolean') {
      prod.is_milk = req.body.is_milk;
    }
    if (typeof req.body?.unit_label === 'string' && req.body.unit_label.trim()) {
      prod.unit_label = req.body.unit_label.trim();
    }
    if (typeof req.body?.category === 'string') {
      const slug = slugifyCategoryId(req.body.category);
      if (slug && slug !== 'all') prod.category = slug;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      const cleanName = req.body.name.trim().slice(0, 80);
      prod.name_i18n = { ...prod.name_i18n, en: cleanName };
    }
    if (typeof req.body?.description === 'string') {
      const cleanDesc = req.body.description.trim().slice(0, 400);
      if (cleanDesc) {
        prod.description = cleanDesc;
      } else {
        delete prod.description;
      }
    }
    if (typeof req.body?.thumb_url === 'string') {
      const safeThumb = sanitizeProductThumbUrl(req.body.thumb_url);
      if (!safeThumb) {
        res.status(400).json({ error: 'Invalid image format. Upload PNG, JPEG, or WebP.' });
        return;
      }
      prod.thumb_url = safeThumb;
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
    const rawUpi = String(req.body?.upi_id || '').trim();
    if (rawUpi && !isValidUpiId(rawUpi)) {
      res.status(400).json({ error: 'Enter a valid UPI ID such as shopname@okicici or 9848012345@ybl.' });
      return;
    }
    const shopId = `shop-c${complexId}-${Date.now()}`;
    const complexSlot = db.shops.filter((s) => s.complex_id === complexId).length;
    const insidePoint = ensurePointInsideComplex(complexId, null, complexSlot);
    const shop: Shop = {
      id: shopId,
      name_i18n: { en: name, te: name, hi: name, ur: name },
      complex_id: complexId,
      lat: insidePoint.lat,
      lng: insidePoint.lng,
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
      upi_id: rawUpi || `${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'kollurshop'}@okicici`,
      upi_name: String(req.body?.upi_name || name).trim().slice(0, 50) || name,
      ...(isValidTimeHHMM(req.body?.open_time) ? { open_time: String(req.body.open_time).trim() } : {}),
      ...(isValidTimeHHMM(req.body?.close_time) ? { close_time: String(req.body.close_time).trim() } : {}),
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
    if (typeof req.body?.upi_id === 'string') {
      const nextUpi = req.body.upi_id.trim();
      if (nextUpi && !isValidUpiId(nextUpi)) {
        res.status(400).json({ error: 'Enter a valid UPI ID such as shopname@okicici or 9848012345@ybl.' });
        return;
      }
      if (nextUpi) shop.upi_id = nextUpi;
    }
    if (typeof req.body?.upi_name === 'string') {
      const cleanName = req.body.upi_name.trim().slice(0, 50);
      if (cleanName) shop.upi_name = cleanName;
    }
    if (typeof req.body?.open_time === 'string') {
      const val = req.body.open_time.trim();
      if (!val) delete shop.open_time;
      else if (isValidTimeHHMM(val)) shop.open_time = val;
      else {
        res.status(400).json({ error: 'Opening time must use HH:MM (24-hour) format.' });
        return;
      }
    }
    if (typeof req.body?.close_time === 'string') {
      const val = req.body.close_time.trim();
      if (!val) delete shop.close_time;
      else if (isValidTimeHHMM(val)) shop.close_time = val;
      else {
        res.status(400).json({ error: 'Closing time must use HH:MM (24-hour) format.' });
        return;
      }
    }
    saveDatabase(db);
    res.json({ shop });
  });

  app.post('/api/admin/allowlist', (req, res) => {
    const phone = normalizePhone(String(req.body?.phone_e164 || ''));
    const role = req.body?.role as StaffAllowlistEntry['role'];
    if (!phone || phone.replace(/\D/g, '').length < 10 || !['shop', 'delivery', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Valid 10-digit mobile number and role required.' });
      return;
    }
    const existingIdx = db.staff_allowlist.findIndex((s) => normalizePhone(s.phone_e164) === phone);
    const prev = existingIdx >= 0 ? db.staff_allowlist[existingIdx] : undefined;
    const isPrimary = phone === '+919030197951';
    const cleanLabel = String(req.body?.label || prev?.label || `${role} staff`).trim();

    let resolvedShopId: string | null = null;
    if (role === 'shop') {
      const requestedShopId = typeof req.body?.shop_id === 'string' && req.body.shop_id.trim() ? req.body.shop_id.trim() : null;
      const ownedShop = db.shops.find((s) => s.owner_phone && normalizePhone(s.owner_phone) === phone);
      resolvedShopId = requestedShopId || prev?.shop_id || ownedShop?.id || null;
    }

    let resolvedRiderId: string | null = null;
    if (role === 'delivery') {
      const requestedRiderId = typeof req.body?.rider_id === 'string' && req.body.rider_id.trim() ? req.body.rider_id.trim() : null;
      const existingRider =
        (requestedRiderId && db.riders.find((r) => r.id === requestedRiderId)) ||
        (prev?.rider_id && db.riders.find((r) => r.id === prev.rider_id)) ||
        db.riders.find((r) => r.phone_e164 && normalizePhone(r.phone_e164) === phone) ||
        db.riders.find((r) => r.name.trim().toLowerCase() === cleanLabel.toLowerCase());

      if (existingRider) {
        existingRider.name = cleanLabel;
        existingRider.phone_e164 = phone;
        if (typeof req.body?.is_active === 'boolean') {
          existingRider.is_active = req.body.is_active;
        }
        resolvedRiderId = existingRider.id;
      } else {
        const slug = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'rider';
        const newRider = {
          id: `rider-${slug}-${Date.now().toString(36).slice(-4)}`,
          name: cleanLabel,
          phone_e164: phone,
          assigned_complex_ids: [1, 2, 3] as ComplexId[],
          cash_limit_inr: 5000,
          is_active: typeof req.body?.is_active === 'boolean' ? req.body.is_active : true,
        };
        db.riders.push(newRider);
        resolvedRiderId = newRider.id;
      }
    }

    const requestedCode =
      typeof req.body?.login_code === 'string' ? req.body.login_code.trim().slice(0, 16) : '';
    let resolvedLoginCode = requestedCode || prev?.login_code;
    if (!resolvedLoginCode && (role === 'shop' || role === 'delivery')) {
      const prefix = role === 'shop' ? 's' : 'r';
      resolvedLoginCode = `${prefix}${Math.floor(1000 + Math.random() * 9000)}`;
    }
    if (resolvedLoginCode) {
      const loweredCode = resolvedLoginCode.toLowerCase();
      if (loweredCode === '9963' && role !== 'admin') {
        res.status(400).json({ error: 'Code 9963 is reserved. Choose another partner code.' });
        return;
      }
      const duplicateCode = db.staff_allowlist.find(
        (s) =>
          normalizePhone(s.phone_e164) !== phone &&
          typeof s.login_code === 'string' &&
          s.login_code.trim().toLowerCase() === loweredCode
      );
      if (duplicateCode) {
        res.status(409).json({ error: `Login code "${resolvedLoginCode}" is already used by ${duplicateCode.label}.` });
        return;
      }
    }

    const entry: StaffAllowlistEntry = {
      phone_e164: phone,
      role,
      shop_id: resolvedShopId,
      rider_id: resolvedRiderId,
      label: cleanLabel,
      approved_by: '+919030197951',
      is_active: isPrimary ? true : typeof req.body?.is_active === 'boolean' ? req.body.is_active : prev?.is_active ?? true,
      login_code: resolvedLoginCode,
    };
    if (existingIdx >= 0) {
      db.staff_allowlist[existingIdx] = { ...db.staff_allowlist[existingIdx], ...entry };
    } else {
      db.staff_allowlist.push(entry);
    }
    saveDatabase(db);
    res.status(201).json({ entry });
  });

  // Admin: one-click file download for billing, orders, shops, items, settlements, or full backup
  app.get('/api/admin/export', (req, res) => {
    const rawFormat = String(req.query?.format || 'full_json');
    const validFormats: ExportFormat[] = ['full_json', 'orders_csv', 'catalog_csv', 'settlements_csv'];
    const format: ExportFormat = validFormats.includes(rawFormat as ExportFormat)
      ? (rawFormat as ExportFormat)
      : 'full_json';
    const meta = getExportMeta(format);
    const content = generateExportContent(format, db, userProfiles);
    res.setHeader('Content-Type', meta.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${meta.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(content);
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
      coupons: Array.isArray(updates.coupons)
        ? updates.coupons.map((c) => ({
            ...c,
            code: String(c.code || '').trim().toUpperCase(),
            value: Math.max(0, Math.round(Number(c.value || 0))),
            min_order_inr: Math.max(0, Math.round(Number(c.min_order_inr || 0))),
          }))
        : db.config.coupons ?? [...DEFAULT_COUPONS],
      blocked_phones: Array.isArray(updates.blocked_phones)
        ? updates.blocked_phones.map((p) => normalizePhone(String(p))).filter(Boolean)
        : db.config.blocked_phones ?? [],
      max_cod_order_inr:
        typeof updates.max_cod_order_inr === 'number'
          ? Math.max(0, Math.round(updates.max_cod_order_inr))
          : db.config.max_cod_order_inr ?? 2000,
      rain_surge_fee_inr:
        typeof updates.rain_surge_fee_inr === 'number'
          ? Math.max(0, Math.round(updates.rain_surge_fee_inr))
          : db.config.rain_surge_fee_inr ?? 10,
      milk_sub_advance_pct:
        typeof updates.milk_sub_advance_pct === 'number'
          ? clampAdvancePct(updates.milk_sub_advance_pct)
          : clampAdvancePct(db.config.milk_sub_advance_pct ?? 25),
      categories: Array.isArray(updates.categories)
        ? normalizeCategories(updates.categories)
        : normalizeCategories(db.config.categories || DEFAULT_CATEGORIES),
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
