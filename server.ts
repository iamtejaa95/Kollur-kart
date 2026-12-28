import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import compression from 'compression';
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
  compareSemver,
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
  applyOrderStockDeduction,
  normalizeStockQty,
  resolveStockFromQty,
} from './src/lib/stock.ts';
import { validateProductDiscount } from './src/lib/discount.ts';
import { normalizePhoneEmailUser, validatePhoneEmailJsonUrl } from './src/lib/phoneEmail.ts';
import {
  type ExportFormat,
  generateExportContent,
  getExportMeta,
} from './src/lib/export.ts';
import {
  getWeeklyScheduleInfo,
  listStoredWeeklyExports,
  readStoredWeeklyExport,
  runWeeklyAdminExport,
  startWeeklyMonday3AMScheduler,
} from './server/weeklyExport.ts';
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
import { NeonDatabase } from './server/db.ts';
import { CUSTOM_AUTH_PATHS, createBetterAuthSetup } from './server/auth.ts';
import {
  dispatchSmsOtp,
  getConfiguredSmsProviders,
  getSmsProviderName,
  isFast2SmsConfigured,
  isSmsConfigured,
  verifyNeonWebhookSignature,
} from './server/sms.ts';
import { supabaseMirror } from './server/supabase.ts';
import {
  buildSecurityHeaders,
  hasSuspiciousPathOrQuery,
  isBlockedProbePath,
  verifyImageMagicBytes,
} from './src/lib/securityGuards.ts';
import {
  AuditTrail,
  LatencyTracker,
  RateLimiter,
  TtlCache,
  getClientKey,
  hashSecretCode,
  logJson,
  verifySecretCode,
} from './server/security.ts';
import type {
  AppStatePayload,
  CashLedgerEntry,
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
  RiderProfile,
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
const TERMINAL_ORDER_STATUSES: OrderStatus[] = ['delivered', 'cancelled', 'rejected', 'auto_rejected'];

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
    fs.writeFileSync(SESSION_SECRET_FILE, JSON.stringify({ secret: generated }, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // Safe fallback if read-only fs
  }
  return generated;
}

const SESSION_SECRET = loadOrCreateSessionSecret();
const neonDb = new NeonDatabase(
  process.env.SUPABASE_POOLER_URL || process.env.DATABASE_URL,
  SESSION_SECRET
);
const stateCache = new TtlCache<{ publicState: AppStatePayload; adminState: AppStatePayload }>(2000);
const latencyTracker = new LatencyTracker(250);
const authLimiter = new RateLimiter(30, 10 * 60 * 1000);
const mutationLimiter = new RateLimiter(180, 60 * 1000);
const uploadLimiter = new RateLimiter(20, 60 * 1000);
const auditTrail = new AuditTrail(500);

function invalidateStateCache(): void {
  stateCache.invalidate();
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return phone.trim();
}

// ---------------------------------------------------------------------------
// Local fallback storage helpers (used only if DATABASE_URL is absent/down)
// ---------------------------------------------------------------------------

function loadUserProfilesLocal(): Record<string, SavedUserProfile> {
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

function saveUserProfilesLocal(profiles: Record<string, SavedUserProfile>): void {
  try {
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(profiles), { encoding: 'utf-8', mode: 0o600 });
  } catch {
    // Safe fallback
  }
}

let userProfiles: Record<string, SavedUserProfile> = loadUserProfilesLocal();

async function upsertUserProfile(
  phoneRaw: string,
  updates: Partial<Omit<SavedUserProfile, 'phone_e164' | 'updated_at'>>
): Promise<SavedUserProfile | null> {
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
    flat_no: typeof updates.flat_no === 'string' ? updates.flat_no.trim() : existing?.flat_no ?? '',
    is_inside_kolluru_2bhk:
      typeof updates.is_inside_kolluru_2bhk === 'boolean'
        ? updates.is_inside_kolluru_2bhk
        : existing?.is_inside_kolluru_2bhk ?? true,
    updated_at: new Date().toISOString(),
  };
  userProfiles[phone] = next;
  saveUserProfilesLocal(userProfiles);
  if (neonDb.isConnected()) {
    await neonDb.upsertProfile(next).catch((err) => {
      logJson('warn', 'profile_db_write_failed', { error: String(err) });
    });
  }
  void supabaseMirror.syncProfile(next);
  return next;
}

// ---------------------------------------------------------------------------
// Admin secret PIN verification (scrypt hashed, DB + local fallback)
// ---------------------------------------------------------------------------

interface AdminSecretRecord {
  salt?: string;
  hash: string;
  updated_at: string;
}

let cachedAdminHash: string | null = null;

function readAdminSecretFile(): AdminSecretRecord | null {
  try {
    if (!fs.existsSync(ADMIN_SECRET_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(ADMIN_SECRET_FILE, 'utf-8')) as Partial<AdminSecretRecord>;
    if (typeof raw.hash === 'string' && raw.hash.length >= 64) {
      return {
        salt: raw.salt,
        hash: raw.hash,
        updated_at: raw.updated_at || new Date().toISOString(),
      };
    }
  } catch {
    // Ignore
  }
  return null;
}

async function saveAdminSecretCode(code: string): Promise<void> {
  if (neonDb.isConnected()) {
    cachedAdminHash = await neonDb.saveAdminSecretHash(code);
  } else {
    cachedAdminHash = hashSecretCode(code);
  }
  try {
    fs.writeFileSync(
      ADMIN_SECRET_FILE,
      JSON.stringify({ hash: cachedAdminHash, updated_at: new Date().toISOString() }),
      { encoding: 'utf-8', mode: 0o600 }
    );
  } catch {
    // Safe fallback
  }
}

function getEnvAdminCode(): string {
  return (process.env.ADMIN_OTP_CODE || '').trim();
}

function isAdminCodeConfigured(): boolean {
  return getEnvAdminCode().length > 0 || cachedAdminHash !== null || readAdminSecretFile() !== null;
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
  if (cachedAdminHash && verifySecretCode(trimmed, cachedAdminHash)) {
    return true;
  }
  const stored = readAdminSecretFile();
  if (!stored) return false;
  if (stored.hash.startsWith('scrypt$')) {
    return verifySecretCode(trimmed, stored.hash);
  }
  if (stored.salt) {
    try {
      const computed = crypto.scryptSync(trimmed, stored.salt, 64);
      const saved = Buffer.from(stored.hash, 'hex');
      if (computed.length !== saved.length) return false;
      return crypto.timingSafeEqual(computed, saved);
    } catch {
      return false;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Stateless HMAC Access Tokens + DB-Backed Rotating Refresh Tokens
// ---------------------------------------------------------------------------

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

function loadRefreshTokensLocal(): Record<string, RefreshTokenRecord> {
  try {
    if (fs.existsSync(REFRESH_TOKENS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(REFRESH_TOKENS_FILE, 'utf-8')) as Record<string, RefreshTokenRecord>;
      const now = Date.now();
      const active: Record<string, RefreshTokenRecord> = {};
      for (const [k, v] of Object.entries(parsed || {})) {
        if (v && typeof v.expires_at === 'number' && v.expires_at > now) active[k] = v;
      }
      return active;
    }
  } catch {
    // Ignore
  }
  return {};
}

function saveRefreshTokensLocal(tokens: Record<string, RefreshTokenRecord>): void {
  try {
    fs.writeFileSync(REFRESH_TOKENS_FILE, JSON.stringify(tokens), { encoding: 'utf-8', mode: 0o600 });
  } catch {
    // Safe fallback
  }
}

function loadRevokedTokensLocal(): Record<string, number> {
  try {
    if (fs.existsSync(REVOKED_TOKENS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(REVOKED_TOKENS_FILE, 'utf-8')) as Record<string, number>;
      const now = Date.now();
      const active: Record<string, number> = {};
      for (const [k, exp] of Object.entries(parsed || {})) {
        if (typeof exp === 'number' && exp > now) active[k] = exp;
      }
      return active;
    }
  } catch {
    // Ignore
  }
  return {};
}

function saveRevokedTokensLocal(revoked: Record<string, number>): void {
  try {
    fs.writeFileSync(REVOKED_TOKENS_FILE, JSON.stringify(revoked), { encoding: 'utf-8', mode: 0o600 });
  } catch {
    // Safe fallback
  }
}

const refreshTokensLocal: Record<string, RefreshTokenRecord> = loadRefreshTokensLocal();
const revokedTokenHashesLocal: Record<string, number> = loadRevokedTokensLocal();

async function issueRefreshToken(
  phone_e164: string,
  role: PortalRole
): Promise<{ refresh_token: string; refresh_expires_at: number }> {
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
  refreshTokensLocal[hash] = {
    phone_e164: normPhone,
    role,
    expires_at: expiresAt,
    created_at: new Date().toISOString(),
  };
  saveRefreshTokensLocal(refreshTokensLocal);
  if (neonDb.isConnected()) {
    await neonDb.storeRefreshToken(hash, normPhone, role, expiresAt).catch(() => {});
  }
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

async function consumeAndRotateRefreshToken(
  rawToken: string
): Promise<{ phone_e164: string; role: PortalRole; refresh_token: string; refresh_expires_at: number } | null> {
  if (!rawToken || rawToken.length < 24) return null;
  const oldHash = hashRefreshToken(rawToken);
  if (revokedTokenHashesLocal[oldHash]) return null;
  if (neonDb.isConnected() && (await neonDb.isTokenRevoked(oldHash).catch(() => false))) {
    return null;
  }

  let record: RefreshTokenRecord | null = null;
  if (neonDb.isConnected()) {
    const row = await neonDb.getRefreshToken(oldHash).catch(() => null);
    if (row) {
      record = {
        phone_e164: row.phone_e164,
        role: row.role,
        expires_at: row.expires_at,
        created_at: row.created_at,
      };
    }
  }
  if (!record) record = refreshTokensLocal[oldHash] ?? null;

  if (record && Date.now() <= record.expires_at) {
    delete refreshTokensLocal[oldHash];
    saveRefreshTokensLocal(refreshTokensLocal);
    if (neonDb.isConnected()) {
      await neonDb.deleteRefreshToken(oldHash).catch(() => {});
    }
    const next = await issueRefreshToken(record.phone_e164, record.role);
    return {
      phone_e164: record.phone_e164,
      role: record.role,
      refresh_token: next.refresh_token,
      refresh_expires_at: next.refresh_expires_at,
    };
  }

  const verified = verifySignedRefreshToken(rawToken);
  if (verified) {
    const next = await issueRefreshToken(verified.phone_e164, verified.role);
    return {
      phone_e164: verified.phone_e164,
      role: verified.role,
      refresh_token: next.refresh_token,
      refresh_expires_at: next.refresh_expires_at,
    };
  }
  return null;
}

async function revokeRefreshToken(rawToken: string): Promise<void> {
  if (!rawToken) return;
  const hash = hashRefreshToken(rawToken);
  const exp = Date.now() + REFRESH_TTL_MS;
  revokedTokenHashesLocal[hash] = exp;
  saveRevokedTokensLocal(revokedTokenHashesLocal);
  delete refreshTokensLocal[hash];
  saveRefreshTokensLocal(refreshTokensLocal);
  if (neonDb.isConnected()) {
    await neonDb.revokeToken(hash, exp).catch(() => {});
  }
}

function getActiveStaffEntry(session: { phone_e164: string; role: PortalRole } | null): StaffAllowlistEntry | null {
  if (!session) return null;
  return (
    db.staff_allowlist.find(
      (s) => s.is_active && normalizePhone(s.phone_e164) === normalizePhone(session.phone_e164)
    ) ?? null
  );
}

function canManageShop(req: Request, shopId: string): boolean {
  const session = extractVerifiedSession(req);
  if (!session) return false;
  if (session.role === 'admin') return true;
  if (session.role !== 'shop') return false;
  const staff = getActiveStaffEntry(session);
  if (!staff) return false;
  return staff.shop_id === shopId || !staff.shop_id;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const verified = extractVerifiedSession(req);
  if (!verified || verified.role !== 'admin') {
    res.status(403).json({ error: 'Admin verification required. Please sign in with your private admin code.' });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Payment proof file cleanup
// ---------------------------------------------------------------------------

function deleteProofFileIfLocal(url?: string): void {
  const val = (url || '').trim();
  const match = val.match(/^\/uploads\/proofs\/([a-zA-Z0-9._-]+)$/);
  if (!match) return;
  const proofsDir = path.resolve(UPLOADS_DIR, 'proofs');
  const target = path.resolve(proofsDir, match[1]);
  if (!target.startsWith(proofsDir + path.sep)) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // Ignore
  }
}

function cleanupOrderPaymentProof(_order: Order): boolean {
  // Payment screenshots are intentionally retained in Neon PostgreSQL for
  // customer, shopkeeper, and admin dispute/audit verification.
  return false;
}

function sweepOrphanedProofFiles(_orders: Order[]): void {
  // Auto-deletion disabled so uploaded payment proofs are never lost unexpectedly.
}

// ---------------------------------------------------------------------------
// In-memory working mirror synchronized with Neon PostgreSQL
// ---------------------------------------------------------------------------

function loadLocalDatabase(): AppStatePayload {
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) as AppStatePayload;
      if (parsed && Array.isArray(parsed.shops) && Array.isArray(parsed.products)) {
        parsed.orders = (parsed.orders || []).filter((o) => !o.id.startsWith('ord-seed-'));
        parsed.ledger = (parsed.ledger || []).filter((l) => !l.id.startsWith('led-seed-'));
        parsed.config = {
          ...DEFAULT_CONFIG,
          ...(parsed.config || {}),
          surcharge_adjacent_inr: 0,
          surcharge_far_inr: 0,
          coupons: Array.isArray(parsed.config?.coupons) ? parsed.config.coupons : [...DEFAULT_COUPONS],
          blocked_phones: Array.isArray(parsed.config?.blocked_phones) ? parsed.config.blocked_phones : [],
          categories: normalizeCategories(parsed.config?.categories || DEFAULT_CATEGORIES),
          layout: normalizeLayoutConfig(parsed.config?.layout),
        };
        parsed.milk_subscriptions = Array.isArray(parsed.milk_subscriptions) ? parsed.milk_subscriptions : [];
        return parsed;
      }
    }
  } catch {
    // Fall back to seed
  }
  const seed = createSeedState();
  saveDatabaseLocal(seed);
  return seed;
}

function saveDatabaseLocal(state: AppStatePayload): void {
  invalidateStateCache();
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(state), 'utf-8');
  } catch {
    // Safe fallback
  }
}

let db: AppStatePayload = loadLocalDatabase();

function sanitizeProductThumbUrl(raw?: string): string | null {
  const val = (raw || '').trim();
  if (!val) return null;
  if (val.startsWith('/src/') || val.startsWith('/assets/')) return val;
  if (/^\/uploads\/(products|proofs)\/[a-zA-Z0-9._-]+$/.test(val) && val.length <= 256) return val;
  if (/^https:\/\//i.test(val) && val.length <= 1024) return val;
  if (/^data:image\/(webp|jpeg|jpg|png);base64,[a-zA-Z0-9+/=]+$/.test(val) && val.length <= 3_000_000) {
    return val;
  }
  return null;
}

const GITHUB_RELEASE_REPO = (process.env.APP_GITHUB_REPO || 'iamtejaa95/Kollur-kart').trim();
const GITHUB_RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;
const GITHUB_RELEASE_ERR_TTL_MS = 2 * 60 * 1000;

interface GithubReleaseInfo {
  version: string;
  tag: string;
  apk_url: string;
  notes: string;
  published_at: string;
  checked_at: number;
}

let cachedGithubRelease: GithubReleaseInfo | null = null;
let githubReleaseLastCheckedAt = 0;
let githubReleaseFetchPromise: Promise<GithubReleaseInfo | null> | null = null;

function parseSemverTag(rawTag: string): string {
  const clean = String(rawTag || '').trim().replace(/^v/i, '');
  const m = clean.match(/(\d+\.\d+\.\d+)/);
  return m ? m[1] : clean.split('-')[0] || '1.0.0';
}

async function refreshGithubLatestRelease(force = false): Promise<GithubReleaseInfo | null> {
  const now = Date.now();
  const ttl = cachedGithubRelease ? GITHUB_RELEASE_CACHE_TTL_MS : GITHUB_RELEASE_ERR_TTL_MS;
  if (!force && now - githubReleaseLastCheckedAt < ttl) {
    return cachedGithubRelease;
  }
  if (githubReleaseFetchPromise) return githubReleaseFetchPromise;

  githubReleaseFetchPromise = (async () => {
    try {
      const ghHeaders: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'kollur-kart-auto-updater',
      };
      const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
      if (token) ghHeaders.Authorization = `Bearer ${token}`;

      const res = await fetch(
        `https://api.github.com/repos/${GITHUB_RELEASE_REPO}/releases/latest`,
        { headers: ghHeaders, signal: AbortSignal.timeout(4500) }
      );
      githubReleaseLastCheckedAt = Date.now();
      if (!res.ok) return cachedGithubRelease;

      const data = (await res.json()) as {
        tag_name?: string;
        name?: string;
        body?: string;
        html_url?: string;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const tag = String(data.tag_name || '').trim();
      const version = parseSemverTag(tag);
      const apkAsset = Array.isArray(data.assets)
        ? data.assets.find((a) => String(a.name || '').toLowerCase().endsWith('.apk'))
        : undefined;
      const apkUrl =
        apkAsset?.browser_download_url ||
        data.html_url ||
        `https://github.com/${GITHUB_RELEASE_REPO}/releases/latest`;
      const rawBody = String(data.body || data.name || '').replace(/[#*_`>]/g, ' ').replace(/\s+/g, ' ').trim();
      const notes =
        rawBody.slice(0, 180) ||
        'Fresh build pushed to GitHub. Tap Download APK to install the latest Kollur Kart update.';

      cachedGithubRelease = {
        version,
        tag,
        apk_url: apkUrl,
        notes,
        published_at: data.published_at || new Date().toISOString(),
        checked_at: githubReleaseLastCheckedAt,
      };
      invalidateStateCache();
      return cachedGithubRelease;
    } catch {
      githubReleaseLastCheckedAt = Date.now();
      return cachedGithubRelease;
    } finally {
      githubReleaseFetchPromise = null;
    }
  })();

  return githubReleaseFetchPromise;
}

function getEffectiveConfigWithRelease(base: PlatformConfig): PlatformConfig {
  if (!cachedGithubRelease || !cachedGithubRelease.version) return base;
  const baseVer = base.latest_app_version || '1.0.0';
  if (compareSemver(cachedGithubRelease.version, baseVer) >= 0) {
    return {
      ...base,
      latest_app_version: cachedGithubRelease.version,
      app_update_url: cachedGithubRelease.apk_url,
      app_update_notes: cachedGithubRelease.notes,
    };
  }
  return base;
}

function normalizeAdminAllowlistMirror(): void {
  const allowlist = Array.isArray(db.staff_allowlist) ? db.staff_allowlist : [];
  db.staff_allowlist = allowlist.filter((e) => normalizePhone(e.phone_e164) !== '+919848099999');
  const tejaIdx = db.staff_allowlist.findIndex((e) => normalizePhone(e.phone_e164) === '+919030197951');
  const tejaEntry: StaffAllowlistEntry = {
    phone_e164: '+919030197951',
    role: 'admin',
    shop_id: null,
    rider_id: null,
    label: 'Teja (Admin Owner)',
    approved_by: '+919030197951',
    is_active: true,
    login_code: db.staff_allowlist[tejaIdx]?.login_code || '9963',
  };
  if (tejaIdx >= 0) db.staff_allowlist[tejaIdx] = { ...db.staff_allowlist[tejaIdx], ...tejaEntry };
  else db.staff_allowlist.unshift(tejaEntry);
}

async function resolveLoginIdentifier(rawInput: string): Promise<{
  phone: string;
  allow: StaffAllowlistEntry | null;
  usedCode: boolean;
}> {
  const trimmed = rawInput.trim();
  const lowered = trimmed.toLowerCase();
  if (lowered) {
    // Check hashed codes in Neon DB first
    if (neonDb.isConnected()) {
      const matchedDb = await neonDb.verifyStaffLoginCode(lowered).catch(() => null);
      if (matchedDb) {
        return { phone: normalizePhone(matchedDb.phone_e164), allow: matchedDb, usedCode: true };
      }
    }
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
  const byPhone =
    db.staff_allowlist.find((entry) => entry.is_active && normalizePhone(entry.phone_e164) === phone) ?? null;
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

async function generateOrderCode(): Promise<string> {
  if (neonDb.isConnected()) {
    try {
      return await neonDb.nextOrderCode();
    } catch {
      // Fallback below
    }
  }
  const maxNum = db.orders.reduce((max, o) => {
    const m = o.order_code.match(/(\d+)$/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 1041);
  return `KK-${maxNum + 1}`;
}

function runAutoRejectSweep(): boolean {
  const now = Date.now();
  let changed = false;
  const updatedOrders: Order[] = [];
  const updatedShops: Shop[] = [];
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
        updatedOrders.push(order);
        const shop = db.shops.find((s) => s.id === order.shop_id);
        if (shop) {
          shop.sla_miss_count += 1;
          updatedShops.push(shop);
        }
        changed = true;
      }
    }
  }
  if (changed) {
    saveDatabaseLocal(db);
    if (neonDb.isConnected()) {
      if (updatedOrders.length > 0) {
        void neonDb.syncOrdersStatusBatch(updatedOrders).catch(() => {});
      }
      if (updatedShops.length > 0) {
        void neonDb.upsertShopsBatch(updatedShops).catch(() => {});
      }
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// WhatsApp OTP Gateway Helpers
// ---------------------------------------------------------------------------

function normalizeGatewayBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '').replace(/\/api$/i, '');
}

async function dispatchWahaCoreMessage(waPhoneDigits: string, message: string): Promise<boolean> {
  const baseUrl = normalizeGatewayBaseUrl(process.env.WAHA_BASE_URL || '');
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) return false;
  const session = (process.env.WAHA_SESSION || 'default').trim() || 'default';
  const apiKey = (process.env.WAHA_API_KEY || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['X-Api-Key'] = apiKey;
    const resp = await fetch(`${baseUrl}/api/sendText`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({ session, chatId: `${waPhoneDigits}@c.us`, text: message }),
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchOpenWaMessage(waPhoneDigits: string, message: string): Promise<boolean> {
  const baseUrl = normalizeGatewayBaseUrl(process.env.OPENWA_BASE_URL || process.env.WHATSAPP_GATEWAY_URL || '');
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) return false;
  const sessionId = (process.env.OPENWA_SESSION_ID || 'default').trim() || 'default';
  const apiKey = (process.env.OPENWA_API_KEY || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['X-API-Key'] = apiKey;
    const resp = await fetch(`${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({ chatId: `${waPhoneDigits}@c.us`, text: message }),
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// CORS helper (supports Capacitor APKs, Cloud Run previews, and ALLOWED_ORIGINS)
// ---------------------------------------------------------------------------

function resolveAllowedOrigin(originHeader?: string): string | null {
  if (!originHeader) return null;
  const origin = originHeader.trim();
  // Android file:// WebView APKs send "Origin: null"
  if (origin === 'null') return 'null';
  const fixedAllowed = new Set<string>([
    'capacitor://localhost',
    'ionic://localhost',
    'http://localhost',
    'https://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) fixedAllowed.add(appUrl);
  const extraRaw = `${process.env.ALLOWED_ORIGIN || ''},${process.env.ALLOWED_ORIGINS || ''}`;
  for (const part of extraRaw.split(',')) {
    const cleaned = part.trim().replace(/\/+$/, '');
    if (cleaned) fixedAllowed.add(cleaned);
  }
  if (fixedAllowed.has(origin)) return origin;
  if (/^(capacitor|ionic):\/\/localhost(:\d+)?$/i.test(origin)) return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return origin;
  if (/^https:\/\/[a-z0-9.-]+\.run\.app$/i.test(origin)) return origin;
  return null;
}

// ---------------------------------------------------------------------------
// Server Bootstrap
// ---------------------------------------------------------------------------

async function startServer() {
  // Connect to Neon PostgreSQL & hydrate mirror before accepting requests
  const dbReady = await neonDb.init();
  if (dbReady) {
    try {
      db = await neonDb.loadState({ includePartnerCodes: true });
      normalizeAdminAllowlistMirror();
      userProfiles = await neonDb.loadProfiles();
      cachedAdminHash = await neonDb.getAdminSecretHash();
      sweepOrphanedProofFiles(db.orders);
    } catch (err) {
      logJson('error', 'db_hydrate_failed', { error: String(err) });
    }
  } else {
    normalizeAdminAllowlistMirror();
    sweepOrphanedProofFiles(db.orders);
  }

  // Background SLA auto-reject sweep & periodic artifact cleanup
  setInterval(() => {
    runAutoRejectSweep();
  }, 5000);
  setInterval(() => {
    authLimiter.prune();
    mutationLimiter.prune();
    uploadLimiter.prune();
    if (neonDb.isConnected()) {
      void neonDb.cleanupExpiredArtifacts().catch(() => {});
    }
  }, 5 * 60 * 1000);

  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const trustedOrigins = Array.from(
    new Set(
      [
        'https://kollur-kart.onrender.com',
        'capacitor://localhost',
        'ionic://localhost',
        'http://localhost',
        'https://localhost',
        'http://localhost:3000',
        ...(appUrl && !/^MY_APP_URL$/i.test(appUrl) ? [appUrl] : []),
        ...`${process.env.ALLOWED_ORIGIN || ''},${process.env.ALLOWED_ORIGINS || ''}`
          .split(',')
          .map((s) => s.trim().replace(/\/+$/, ''))
          .filter(Boolean),
      ]
    )
  );
  const betterAuthSetup = await createBetterAuthSetup({
    pool: neonDb.isConnected() ? neonDb.getPool() : null,
    secret: SESSION_SECRET,
    baseURL:
      (appUrl && !/^MY_APP_URL$/i.test(appUrl) ? appUrl : '') ||
      (process.env.NODE_ENV === 'production'
        ? 'https://kollur-kart.onrender.com'
        : `http://localhost:${PORT}`),
    trustedOrigins,
  }).catch((err) => {
    logJson('warn', 'better_auth_init_failed', { error: err instanceof Error ? err.message : String(err) });
    return null;
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // HTTP gzip/brotli compression
  app.use(compression());

  // Origin-checked CORS for Capacitor APKs and hosted web previews (runs before Better Auth & JSON parser)
  app.use((req, res, next) => {
    const allowedOrigin = resolveAllowedOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      if (allowedOrigin !== 'null') {
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      }
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Webhook-Secret, X-Request-Id, X-Visitor-Id, X-Sentinel-Visitor-Id, X-Sentinel-Request-Id, X-Sentinel-Signature, X-PoW-Challenge, X-Sentinel-PoW-Challenge, X-PoW-Reason, X-Sentinel-PoW-Reason, X-PoW-Solution, X-Sentinel-PoW-Solution, X-Api-Key, X-Signature, X-Timestamp'
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Bot/scanner WAF probe blocker + URL traversal guard + hardened security headers
  app.use((req, res, next) => {
    const reqId = String(req.headers['x-request-id'] || crypto.randomUUID().slice(0, 12));
    res.setHeader('X-Request-Id', reqId);
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
    const headers = buildSecurityHeaders({
      isProd: process.env.NODE_ENV === 'production',
      isHttps,
    });
    for (const [key, val] of Object.entries(headers)) {
      res.setHeader(key, val);
    }

    if (hasSuspiciousPathOrQuery(req.originalUrl || req.url)) {
      auditTrail.record({
        actor: getClientKey(req),
        role: 'anonymous',
        action: 'waf_block_suspicious_url',
        target: req.path,
        outcome: 'denied',
      });
      res.status(400).json({ error: 'Blocked suspicious request.' });
      return;
    }
    if (isBlockedProbePath(req.path)) {
      auditTrail.record({
        actor: getClientKey(req),
        role: 'anonymous',
        action: 'waf_block_probe',
        target: req.path,
        outcome: 'denied',
      });
      res.status(404).end();
      return;
    }

    const started = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - started;
      if (req.path.startsWith('/api/')) {
        latencyTracker.record(durationMs);
        logJson('info', 'http_request', {
          req_id: reqId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          duration_ms: durationMs,
        });
      }
    });
    next();
  });

  // Better Auth & @better-auth/infra handler (must run BEFORE express.json so request stream stays intact)
  app.all('/api/auth/*', (req, res, next) => {
    if (CUSTOM_AUTH_PATHS.has(req.path) || !betterAuthSetup) {
      next();
      return;
    }
    void betterAuthSetup.handler(req, res).catch(next);
  });

  app.use(
    express.json({
      limit: '4mb',
      verify: (req: Request & { rawBody?: string }, _res, buf) => {
        if (buf && buf.length > 0) req.rawBody = buf.toString('utf8');
      },
    })
  );

  // Rate limit mutating API endpoints against accidental loops or abuse
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const result = mutationLimiter.allow(getClientKey(req));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    next();
  });

  // Confined static uploads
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

  // Health & readiness probe (Docker / Kubernetes / uptime checks)
  app.get('/api/health', async (_req, res) => {
    const dbPing = neonDb.isConfigured() ? await neonDb.ping() : false;
    const dbStatus = neonDb.getStatus();
    res.json({
      ok: true,
      db: {
        engine: neonDb.isConfigured() ? 'neon_postgres' : 'local_json',
        configured: dbStatus.configured,
        connected: dbPing || dbStatus.connected,
        circuit_open: dbStatus.circuit_open,
      },
      latency: latencyTracker.stats(),
      server_time: new Date().toISOString(),
      waha_configured: Boolean(process.env.WAHA_BASE_URL),
      openwa_configured: Boolean(process.env.OPENWA_BASE_URL || process.env.WHATSAPP_GATEWAY_URL),
      sms_configured: isSmsConfigured(),
      sms_provider: getSmsProviderName(),
      sms_providers: getConfiguredSmsProviders(),
      fast2sms_configured: isFast2SmsConfigured(),
      fast2sms_whatsapp_configured: false,
      supabase_configured: supabaseMirror.isConfigured(),
      better_auth_configured: Boolean(betterAuthSetup),
      better_auth_dash_configured: Boolean(betterAuthSetup?.dashConfigured),
      phone_email_client_id: (
        process.env.PHONE_EMAIL_CLIENT_ID ||
        process.env.VITE_PHONE_EMAIL_CLIENT_ID ||
        ''
      ).trim(),
      github_release: cachedGithubRelease
        ? {
            version: cachedGithubRelease.version,
            tag: cachedGithubRelease.tag,
            apk_url: cachedGithubRelease.apk_url,
            published_at: cachedGithubRelease.published_at,
          }
        : null,
    });
  });

  app.get('/api/app-update/latest', async (req, res) => {
    const force = req.query.refresh === '1';
    const release = await refreshGithubLatestRelease(force);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      repo: GITHUB_RELEASE_REPO,
      release,
    });
  });

  // Authoritative state endpoint with short TTL cache (always invalidated immediately on writes)
  app.get('/api/state', async (req, res) => {
    runAutoRejectSweep();
    void refreshGithubLatestRelease(false);
    res.setHeader('Cache-Control', 'no-store');
    const isAdmin = extractVerifiedSession(req)?.role === 'admin';
    const limitParam = req.query.limit ? Math.max(1, Math.min(500, Number(req.query.limit))) : null;
    const offsetParam = req.query.offset ? Math.max(0, Number(req.query.offset)) : 0;

    let cached = stateCache.get();
    if (!cached) {
      db.server_time = new Date().toISOString();
      const effectiveConfig = getEffectiveConfigWithRelease(db.config);
      const adminState: AppStatePayload = { ...db, config: effectiveConfig, server_time: db.server_time };
      const publicState: AppStatePayload = {
        ...db,
        config: effectiveConfig,
        server_time: db.server_time,
        staff_allowlist: db.staff_allowlist.map(({ login_code: _hidden, ...rest }) => rest),
      };
      cached = { publicState, adminState };
      stateCache.set(cached);
    }

    const basePayload = isAdmin ? cached.adminState : cached.publicState;
    if (limitParam !== null && Number.isFinite(limitParam)) {
      res.json({
        ...basePayload,
        orders: basePayload.orders.slice(offsetParam, offsetParam + limitParam),
        products: basePayload.products.slice(offsetParam, offsetParam + Math.max(limitParam, 100)),
      });
      return;
    }
    res.json(basePayload);
  });

  // Paginated, role-scoped orders endpoint
  app.get('/api/orders', (req, res) => {
    const session = extractVerifiedSession(req);
    if (!session) {
      res.status(401).json({ error: 'Authentication required to view orders.' });
      return;
    }
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 20) || 20));
    const offset = Math.max(0, Number(req.query.offset || 0) || 0);
    const sessionLast10 = session.phone_e164.replace(/\D/g, '').slice(-10);
    const staffEntry = getActiveStaffEntry(session);
    const scoped = db.orders.filter((o) => {
      if (session.role === 'admin') return true;
      if (session.role === 'shop') return canManageShop(req, o.shop_id);
      if (session.role === 'delivery') {
        const matchedRider =
          (staffEntry?.rider_id && db.riders.find((r) => r.id === staffEntry.rider_id)) ||
          db.riders.find((r) => sessionLast10 && r.phone_e164.replace(/\D/g, '').slice(-10) === sessionLast10) ||
          null;
        return Boolean(matchedRider && o.rider_id === matchedRider.id);
      }
      return Boolean(sessionLast10 && o.customer_phone.replace(/\D/g, '').slice(-10) === sessionLast10);
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      orders: scoped.slice(offset, offset + limit),
      total: scoped.length,
      limit,
      offset,
      has_more: offset + limit < scoped.length,
    });
  });

  // Dispatched OTP cache fallback (primary stored scrypt-hashed in Neon Postgres)
  const pendingOtpsLocal: Record<string, { code_hash: string; expires_at: number }> = {};

  const checkAuthRateLimit = (req: Request, res: Response): boolean => {
    const result = authLimiter.allow(getClientKey(req));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.' });
      return false;
    }
    return true;
  };

  // OTP send / Admin shortcut / Partner code direct login
  app.post('/api/auth/otp/send', async (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const raw = String(req.body?.phone ?? '');
    const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'sms';
    const resolved = await resolveLoginIdentifier(raw);
    const phone = resolved.phone;
    const cleanDigits = phone.replace(/\D/g, '');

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

    if (resolved.usedCode && resolved.allow && (resolved.allow.role === 'shop' || resolved.allow.role === 'delivery')) {
      const role = resolved.allow.role;
      const token = signSessionToken(phone, role);
      const refresh = await issueRefreshToken(phone, role);
      const savedProfile = userProfiles[phone] ?? (await upsertUserProfile(phone, { full_name: resolved.allow.label }));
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
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number or partner code.' });
      return;
    }

    const code = String(Math.floor(1000 + Math.random() * 9000));
    const expiresAt = Date.now() + 10 * 60 * 1000;
    pendingOtpsLocal[phone] = { code_hash: hashSecretCode(code), expires_at: expiresAt };

    const waPhone = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
    const smsText = `${code} is your Kollur Kart verification code. Valid for 10 minutes.`;
    const waMsg = `*${code}* is your Kollur Kart login code.`;
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${encodeURIComponent(waPhone)}&text=${encodeURIComponent(waMsg)}`;

    // Run Neon DB OTP write and SMS/WhatsApp dispatch in parallel for lowest latency
    const otpDbPromise = neonDb.isConnected()
      ? neonDb.storeOtp(phone, code, expiresAt).catch(() => {})
      : Promise.resolve();

    let smsResult: { sent: boolean; provider: string | null; error?: string } = { sent: false, provider: null };
    let wahaSent = false;
    let openwaSent = false;

    if (channel === 'whatsapp') {
      const [, wahaOk] = await Promise.all([
        otpDbPromise,
        dispatchWahaCoreMessage(waPhone, waMsg),
      ]);
      wahaSent = wahaOk;
      if (!wahaSent) {
        openwaSent = await dispatchOpenWaMessage(waPhone, waMsg);
      }
    } else {
      const [, smsRes] = await Promise.all([
        otpDbPromise,
        isSmsConfigured() ? dispatchSmsOtp(phone, code, smsText) : Promise.resolve({ sent: false, provider: null }),
      ]);
      smsResult = smsRes;
      if (isSmsConfigured() && !smsResult.sent) {
        logJson('warn', 'sms_dispatch_failed', {
          provider: smsResult.provider,
          error: smsResult.error || 'Unknown SMS gateway error',
        });
      }
    }

    const whatsappSent = wahaSent || openwaSent;
    const gatewaySent = smsResult.sent || whatsappSent;
    const n8nWebhook = process.env.N8N_WEBHOOK_URL || process.env.WHATSAPP_GATEWAY_WEBHOOK_URL || process.env.WHATSAPP_WEBHOOK_URL;
    if (!gatewaySent && channel === 'whatsapp' && n8nWebhook) {
      fetch(n8nWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: waPhone, otp: code, message: waMsg, timestamp: new Date().toISOString() }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }

    res.json({
      success: true,
      phone_e164: phone,
      channel,
      sms_sent: smsResult.sent,
      sms_provider: smsResult.provider,
      ...(isSmsConfigured() && channel === 'sms' && !smsResult.sent && smsResult.error
        ? { sms_error: smsResult.error }
        : {}),
      whatsapp_sent: whatsappSent,
      whatsapp_provider: wahaSent ? 'waha' : openwaSent ? 'openwa' : null,
      openwa_sent: wahaSent || openwaSent,
      waha_sent: wahaSent,
      gateway_provider: smsResult.sent ? smsResult.provider : wahaSent ? 'waha' : openwaSent ? 'openwa' : null,
      resolved_role: 'customer',
      message: smsResult.sent
        ? `OTP sent via Fast2SMS to +${waPhone}.`
        : whatsappSent
          ? `OTP sent to WhatsApp (+${waPhone}).`
          : channel === 'whatsapp'
            ? `Tap Open WhatsApp to get your 4-digit OTP for +${waPhone}.`
            : `Enter 4-digit OTP for +${waPhone}.`,
      whatsapp_url: whatsappUrl,
      expires_in_seconds: 600,
    });
  });

  // Neon Auth blocking `send.otp` webhook handler -> forwards OTP to configured SMS gateway
  app.post('/api/webhooks/neon-auth', async (req, res) => {
    const secret = (process.env.NEON_AUTH_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      res.status(503).json({ error: 'NEON_AUTH_WEBHOOK_SECRET is not configured on the server.' });
      return;
    }
    const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body || {});
    const ok = verifyNeonWebhookSignature({
      rawBody,
      secret,
      signatureHeader: String(req.headers['x-neon-signature'] || req.headers['x-webhook-signature'] || ''),
      secretHeader: String(req.headers['x-webhook-secret'] || ''),
    });
    if (!ok) {
      res.status(401).json({ error: 'Invalid Neon Auth webhook signature.' });
      return;
    }
    const eventType = String(req.body?.type || '');
    if (eventType !== 'send.otp') {
      res.json({ ok: true, ignored: true, type: eventType });
      return;
    }
    const phone = String(req.body?.data?.phone_number || req.body?.data?.phoneNumber || '').trim();
    const code = String(req.body?.data?.code || '').trim();
    if (!phone || !code) {
      res.status(400).json({ error: 'Missing phone_number or code in send.otp event.' });
      return;
    }
    const smsRes = await dispatchSmsOtp(phone, code);
    if (!smsRes.sent) {
      res.status(502).json({ error: smsRes.error || 'SMS provider is not configured on the server.' });
      return;
    }
    res.json({ ok: true, sent: true, provider: smsRes.provider });
  });

  app.post('/api/auth/admin/direct', async (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const raw = String(req.body?.identifier ?? '');
    const adminCode = String(req.body?.admin_code ?? '').trim();
    const resolved = await resolveLoginIdentifier(raw);

    if (!resolved.usedCode || !resolved.allow || resolved.allow.role !== 'admin') {
      res.status(403).json({ error: 'Admin identifier not recognized.' });
      return;
    }
    if (!isAdminCodeConfigured()) {
      res.json({ status: 'admin_setup_required', phone_e164: resolved.phone });
      return;
    }
    if (!adminCode) {
      res.json({ status: 'admin_code_required', phone_e164: resolved.phone });
      return;
    }
    if (!verifyAdminCode(adminCode)) {
      res.status(403).json({ error: 'Incorrect admin security code. Please try again.' });
      return;
    }
    const token = signSessionToken(resolved.phone, 'admin');
    const refresh = await issueRefreshToken(resolved.phone, 'admin');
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

  app.post('/api/auth/otp', async (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const phoneRaw = String(req.body?.phone ?? '');
    const otp = String(req.body?.otp ?? '').trim();
    const resolved = await resolveLoginIdentifier(phoneRaw);
    const phone = resolved.phone;

    if (phone.length < 10) {
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      return;
    }
    if (!/^\d{4}$/.test(otp)) {
      res.status(400).json({ error: 'Please enter the 4-digit OTP code.' });
      return;
    }

    let valid = false;
    if (neonDb.isConnected()) {
      valid = await neonDb.verifyAndConsumeOtp(phone, otp).catch(() => false);
    }
    if (!valid) {
      const localRec = pendingOtpsLocal[phone];
      if (localRec && Date.now() <= localRec.expires_at && verifySecretCode(otp, localRec.code_hash)) {
        valid = true;
        delete pendingOtpsLocal[phone];
      }
    }
    if (!valid) {
      res.status(401).json({
        error: 'Incorrect OTP code. Please check your SMS and enter the 4-digit code.',
      });
      return;
    }

    delete pendingOtpsLocal[phone];
    const role: PortalRole = 'customer';
    const token = signSessionToken(phone, role);
    const refresh = await issueRefreshToken(phone, role);
    const savedProfile = userProfiles[phone] ?? (await upsertUserProfile(phone, { full_name: 'Verified Resident' }));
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

  // Phone.Email backend verification: fetches user JSON from https://user.phone.email/... strictly server-side
  app.post('/api/auth/phone-email', async (req, res) => {
    if (!checkAuthRateLimit(req, res)) return;
    const urlCheck = validatePhoneEmailJsonUrl(req.body?.user_json_url);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }

    let rawJson: unknown;
    try {
      const upstream = await fetch(urlCheck.url.toString(), {
        method: 'GET',
        redirect: 'error',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!upstream.ok) {
        res.status(401).json({ error: 'Phone.Email verification failed or expired. Please verify again.' });
        return;
      }
      rawJson = await upstream.json();
    } catch {
      res.status(502).json({ error: 'Unable to reach Phone.Email verification service. Please retry.' });
      return;
    }

    const normalized = normalizePhoneEmailUser(rawJson);
    if (!normalized.ok) {
      res.status(400).json({ error: normalized.error });
      return;
    }

    const phone = normalizePhone(normalized.phone_e164);
    const allow = db.staff_allowlist.find(
      (entry) => entry.is_active && normalizePhone(entry.phone_e164) === phone
    );

    if (allow?.role === 'admin') {
      const adminCode = typeof req.body?.admin_code === 'string' ? req.body.admin_code.trim() : '';
      if (!isAdminCodeConfigured()) {
        res.json({ status: 'admin_setup_required', phone_e164: phone });
        return;
      }
      if (!adminCode) {
        res.json({ status: 'admin_code_required', phone_e164: phone });
        return;
      }
      if (!(await verifyAdminCode(adminCode))) {
        res.status(401).json({ error: 'Incorrect admin security PIN. Please try again.' });
        return;
      }
    }

    const role: PortalRole = allow ? allow.role : 'customer';
    const token = signSessionToken(phone, role);
    const refresh = await issueRefreshToken(phone, role);
    const savedProfile =
      userProfiles[phone] ??
      (await upsertUserProfile(phone, {
        full_name: allow?.label || normalized.full_name,
      }));
    res.json({
      status: 'authenticated',
      phone_e164: phone,
      role,
      shop_id: allow?.shop_id ?? null,
      rider_id: allow?.rider_id ?? null,
      label: allow?.label ?? savedProfile?.full_name ?? normalized.full_name,
      token,
      refresh_token: refresh.refresh_token,
      refresh_expires_at: refresh.refresh_expires_at,
      profile: savedProfile,
    });
  });

  app.post('/api/auth/refresh', async (req, res) => {
    const rawRefresh = String(req.body?.refresh_token ?? '').trim();
    const rotated = await consumeAndRotateRefreshToken(rawRefresh);
    if (!rotated) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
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
      await revokeRefreshToken(rotated.refresh_token);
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

  app.post('/api/auth/logout', async (req, res) => {
    const rawRefresh = String(req.body?.refresh_token ?? '').trim();
    if (rawRefresh) await revokeRefreshToken(rawRefresh);
    res.json({ ok: true });
  });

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

  app.put('/api/profile', async (req, res) => {
    const verified = extractVerifiedSession(req);
    if (!verified) {
      res.status(401).json({ error: 'Sign in required to save profile.' });
      return;
    }
    const body = (req.body ?? {}) as Partial<SavedUserProfile>;
    const updated = await upsertUserProfile(verified.phone_e164, {
      full_name: body.full_name,
      preferred_lang: body.preferred_lang,
      complex_id: body.complex_id,
      block_tower: body.block_tower,
      flat_no: body.flat_no,
      is_inside_kolluru_2bhk: body.is_inside_kolluru_2bhk,
    });
    res.json({ profile: updated });
  });

  app.post('/api/auth/admin/setup', async (req, res) => {
    const rawPhone = String(req.body?.phone ?? '');
    const resolved = await resolveLoginIdentifier(rawPhone);
    const phone = resolved.phone;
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

    await saveAdminSecretCode(newCode);
    const token = signSessionToken(phone, 'admin');
    const refresh = await issueRefreshToken(phone, 'admin');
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

  // -------------------------------------------------------------------------
  // Atomic Order Placement (Neon Postgres Transaction + Idempotency Key)
  // -------------------------------------------------------------------------
  app.post('/api/orders/place', async (req, res) => {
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
      payment_screenshot_url,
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

    const verifiedSession = extractVerifiedSession(req);
    const normCustPhone = customer_phone
      ? normalizePhone(String(customer_phone))
      : verifiedSession
        ? normalizePhone(verifiedSession.phone_e164)
        : '';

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

    const existingLocal = db.orders.find((o) => o.idempotency_key === idempotency_key);
    if (existingLocal) {
      res.json({ order: existingLocal, duplicate: true });
      return;
    }
    if (neonDb.isConnected()) {
      const existingDb = await neonDb.findOrderByIdempotency(idempotency_key).catch(() => null);
      if (existingDb) {
        if (!db.orders.some((o) => o.id === existingDb.id)) db.orders.unshift(existingDb);
        invalidateStateCache();
        res.json({ order: existingDb, duplicate: true });
        return;
      }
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

    const pendingStockUpdates: ShopProduct[] = [];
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
      const stockCheck = applyOrderStockDeduction(prod, qty);
      if (!stockCheck.ok) {
        res.status(409).json({ error: stockCheck.error });
        return;
      }
      if (stockCheck.updated !== prod) {
        pendingStockUpdates.push(stockCheck.updated);
      }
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
    const safeCheckoutProof =
      payMode === 'upi' && payment_screenshot_url ? sanitizeProductThumbUrl(payment_screenshot_url) : null;
    const orderCode = await generateOrderCode();

    const newOrder: Order = {
      id: orderId,
      order_code: orderCode,
      idempotency_key,
      customer_id: String(customer_id || normCustPhone || 'cust-guest'),
      customer_name: String(customer_name || 'Resident'),
      customer_phone: normCustPhone,
      complex_id: custComplex,
      block_tower: String(block_tower || ''),
      flat_no: String(flat_no || ''),
      shop_id: shop.id,
      rider_id: pickAvailableRider(shop.complex_id),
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
      ...(safeCheckoutProof
        ? {
            payment_screenshot_url: safeCheckoutProof,
            payment_screenshot_at: new Date(nowMs).toISOString(),
          }
        : {}),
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
          note: `Order sent to shop. 3:00 SLA timer started.${chosenSlot !== 'now' ? ` Slot: ${chosenSlot.replace(/_/g, ' ')}.` : ''}${safeCheckoutProof ? ' UPI payment screenshot attached at checkout.' : ''}`,
          created_at: new Date(nowMs).toISOString(),
        },
      ],
    };

    if (neonDb.isConnected()) {
      try {
        await neonDb.insertOrderAtomic(newOrder);
      } catch (err) {
        logJson('error', 'order_insert_db_failed', { order_id: orderId, error: String(err) });
        res.status(503).json({
          error: 'Could not save your order right now. Please tap Place Order again.',
        });
        return;
      }
    }

    if (pendingStockUpdates.length > 0) {
      const stockById = new Map(pendingStockUpdates.map((u) => [u.id, u]));
      db.products = db.products.map((p) => stockById.get(p.id) ?? p);
      if (neonDb.isConnected()) {
        void neonDb.upsertProductsBatch(pendingStockUpdates).catch(() => {});
      }
      void supabaseMirror.syncProductsBatch(pendingStockUpdates);
      invalidateStateCache();
    }

    db.orders.unshift(newOrder);
    if (normCustPhone) {
      void upsertUserProfile(normCustPhone, {
        full_name: String(customer_name || 'Verified Resident'),
        complex_id: custComplex,
        block_tower: String(block_tower || ''),
        flat_no: String(flat_no || ''),
        is_inside_kolluru_2bhk: is_inside_kolluru_2bhk !== false,
      });
    }
    void supabaseMirror.syncOrder(newOrder);
    if (safeCheckoutProof && /^https:\/\//i.test(safeCheckoutProof)) {
      void supabaseMirror.recordImageUpload({
        secureUrl: safeCheckoutProof,
        folder: 'proofs',
        uploadedBy: normCustPhone || null,
        refId: newOrder.id,
      });
    }
    saveDatabaseLocal(db);
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ order: newOrder, duplicate: false });
  });

  // Update order status (Shopkeeper / Rider / Customer cancel / Admin)
  app.post('/api/orders/:id/status', async (req, res) => {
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

    if (TERMINAL_ORDER_STATUSES.includes(order.status) && !isAdminBypass) {
      res.status(409).json({ error: `Order is already ${order.status.replace(/_/g, ' ')}.` });
      return;
    }

    const staffEntry = getActiveStaffEntry(verifiedSession);
    const isOwningShop =
      verifiedSession?.role === 'shop' && (staffEntry?.shop_id === order.shop_id || !staffEntry?.shop_id);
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
        res.status(400).json({ error: "Enter the customer's 4-digit Delivery PIN to complete handover." });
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
    if (
      verifiedSession?.role === 'delivery' &&
      !order.rider_id &&
      (nextStatus === 'out_for_delivery' || nextStatus === 'delivered')
    ) {
      const riderLast10 = verifiedSession.phone_e164.replace(/\D/g, '').slice(-10);
      const matchedRider =
        (staffEntry?.rider_id && db.riders.find((r) => r.id === staffEntry.rider_id)) ||
        db.riders.find((r) => riderLast10 && r.phone_e164.replace(/\D/g, '').slice(-10) === riderLast10) ||
        null;
      if (matchedRider) {
        order.rider_id = matchedRider.id;
      }
    }
    order.status = nextStatus;
    order.events.push({
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      order_id: order.id,
      status: nextStatus,
      note,
      created_at: new Date().toISOString(),
    });

    let createdLedger: CashLedgerEntry | null = null;
    if (nextStatus === 'delivered' && order.door_pay_mode === 'cash') {
      const existingLedger = db.ledger.find((l) => l.order_id === order.id);
      if (!existingLedger) {
        const shop = db.shops.find((s) => s.id === order.shop_id);
        const activeQty = order.items.filter((i) => i.status === 'active').reduce((a, b) => a + b.qty, 0);
        const bill = calculateBill(order.subtotal_inr, activeQty, order.complex_id, shop?.complex_id ?? 1, db.config);
        const commission = db.config.post_trial_commission_enabled
          ? Math.round((order.subtotal_inr * (shop?.commission_pct ?? db.config.default_commission_pct)) / 100)
          : 0;
        createdLedger = {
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
        };
        db.ledger.unshift(createdLedger);
      }
    }

    if (neonDb.isConnected()) {
      await neonDb.syncOrderSnapshot(order, createdLedger).catch((err) => {
        logJson('error', 'order_sync_db_failed', { order_id: order.id, error: String(err) });
      });
    }
    void supabaseMirror.syncOrder(order);
    saveDatabaseLocal(db);
    res.json({ order });
  });

  app.post('/api/orders/:id/item-oos', async (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!canManageShop(req, order.shop_id)) {
      res.status(403).json({ error: 'Only the owning shopkeeper or admin can mark items out of stock.' });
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
    order.total_inr = Math.max(0, updatedTotals.total_inr + (order.surge_fee_inr || 0) - (order.discount_inr || 0));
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
    if (neonDb.isConnected()) await neonDb.syncOrderSnapshot(order).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ order });
  });

  app.post('/api/orders/:id/no-change-qr', async (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const session = extractVerifiedSession(req);
    if (!session || (session.role !== 'admin' && session.role !== 'delivery' && !canManageShop(req, order.shop_id))) {
      res.status(403).json({ error: 'Only the delivery rider, shopkeeper, or admin can request QR change.' });
      return;
    }
    order.rider_no_change_qr_requested = Boolean(req.body?.requested);
    if (neonDb.isConnected()) await neonDb.syncOrderSnapshot(order).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ order });
  });

  app.post('/api/payments/upi-webhook', async (req, res) => {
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
      if (neonDb.isConnected()) await neonDb.syncOrderSnapshot(targetOrder).catch(() => {});
      saveDatabaseLocal(db);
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
      const allow = getActiveStaffEntry(verifiedSession);
      if (allow?.shop_id) scopedShopId = allow.shop_id;
    }

    const matched = matchUpiNotificationToOrder(db.orders, parsed, {
      shopId: scopedShopId,
      direction: 'credit',
    });
    if (!matched) {
      res.json({ matched: false, amount_inr: parsed.amountInr, order_code: parsed.orderCode });
      return;
    }

    const paidAt = new Date().toISOString();
    matched.payment_status = 'paid';
    matched.payment_confirm_source = 'shop_alert';
    matched.paid_at = paidAt;
    matched.upi_app = matched.upi_app || parsed.appDetected;
    if (parsed.paymentRef) matched.payment_ref = parsed.paymentRef;
    matched.events.push({
      id: `ev-upi-${Date.now()}`,
      order_id: matched.id,
      status: matched.status,
      note: `Server-verified UPI alert confirmed (${parsed.appDetected.toUpperCase()}${parsed.paymentRef ? ` · Ref ${parsed.paymentRef}` : ''}).`,
      created_at: paidAt,
    });
    if (neonDb.isConnected()) await neonDb.syncOrderSnapshot(matched).catch(() => {});
    saveDatabaseLocal(db);
    res.json({
      matched: true,
      order_id: matched.id,
      order_code: matched.order_code,
      amount_inr: matched.total_inr,
      payment_status: 'paid',
      payment_confirm_source: matched.payment_confirm_source,
    });
  });

  app.post('/api/orders/:id/payment-proof', async (req, res) => {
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
    if (validApps.includes(req.body?.upi_app)) order.upi_app = req.body.upi_app;
    order.payment_screenshot_url = safeProof;
    order.payment_screenshot_at = uploadedAt;
    order.events.push({
      id: `ev-proof-${Date.now()}`,
      order_id: order.id,
      status: order.status,
      note: 'Customer uploaded UPI payment screenshot.',
      created_at: uploadedAt,
    });
    if (neonDb.isConnected()) await neonDb.syncOrderSnapshot(order).catch(() => {});
    void supabaseMirror.syncOrder(order);
    if (/^https:\/\//i.test(safeProof)) {
      void supabaseMirror.recordImageUpload({
        secureUrl: safeProof,
        folder: 'proofs',
        uploadedBy: order.customer_phone || null,
        refId: order.id,
      });
    }
    saveDatabaseLocal(db);
    res.json({ order });
  });

  app.post('/api/orders/:id/confirm-upi', async (req, res) => {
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
    if (!canManageShop(req, order.shop_id)) {
      res.status(403).json({ error: 'Only the owning shopkeeper or admin can mark UPI payment as received.' });
      return;
    }
    const validApps: UpiAppId[] = ['gpay', 'phonepe', 'paytm', 'fampay', 'other'];
    const appId: UpiAppId = validApps.includes(req.body?.upi_app) ? req.body.upi_app : order.upi_app || 'other';
    const ref = typeof req.body?.payment_ref === 'string' ? req.body.payment_ref.trim().slice(0, 35) : '';
    const paidAt = new Date().toISOString();
    const isAdmin = verifiedSession.role === 'admin';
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
    if (neonDb.isConnected()) await neonDb.syncOrderSnapshot(order).catch(() => {});
    void supabaseMirror.syncOrder(order);
    saveDatabaseLocal(db);
    res.json({ order });
  });

  app.post('/api/orders/:id/rate', async (req, res) => {
    const session = extractVerifiedSession(req);
    if (!session) {
      res.status(401).json({ error: 'Please sign in to rate your order.' });
      return;
    }
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const sessionLast10 = session.phone_e164.replace(/\D/g, '').slice(-10);
    const orderLast10 = order.customer_phone.replace(/\D/g, '').slice(-10);
    if (session.role !== 'admin' && (!sessionLast10 || sessionLast10 !== orderLast10)) {
      auditTrail.record({
        actor: session.phone_e164,
        role: session.role,
        action: 'order_rate_idor_denied',
        target: order.id,
        outcome: 'denied',
      });
      res.status(403).json({ error: 'You can only rate your own orders.' });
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
    order.rating = { stars: rawStars, note, created_at: new Date().toISOString() };
    auditTrail.record({
      actor: session.phone_e164,
      role: session.role,
      action: 'order_rated',
      target: order.id,
      outcome: 'ok',
      meta: { stars: rawStars },
    });
    if (neonDb.isConnected()) await neonDb.syncOrderSnapshot(order).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ order });
  });

  app.post('/api/upload-image', async (req, res) => {
    const uploadLimit = uploadLimiter.allow(getClientKey(req));
    if (!uploadLimit.allowed) {
      res.setHeader('Retry-After', String(uploadLimit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many image uploads. Please wait a moment and try again.' });
      return;
    }
    const rawDataUrl = String(req.body?.data_url ?? '').trim();
    const match = rawDataUrl.match(/^data:image\/(webp|jpeg|jpg|png);base64,([a-zA-Z0-9+/=]+)$/);
    if (!match || rawDataUrl.length > 3_000_000) {
      res.status(400).json({ error: 'Invalid image payload. Supported: compressed WebP, JPEG, or PNG.' });
      return;
    }
    const rawDeclared = match[1].toLowerCase() as 'webp' | 'jpeg' | 'jpg' | 'png';
    const mimeSubtype = rawDeclared === 'jpg' ? 'jpeg' : rawDeclared;
    const ext = mimeSubtype === 'jpeg' ? 'jpg' : mimeSubtype;
    const base64Body = match[2];
    if (!verifyImageMagicBytes(base64Body, rawDeclared)) {
      auditTrail.record({
        actor: getClientKey(req),
        role: 'client',
        action: 'upload_magic_byte_rejected',
        target: '/api/upload-image',
        outcome: 'denied',
        meta: { declared: rawDeclared },
      });
      res.status(400).json({ error: 'Uploaded file does not match a valid image signature.' });
      return;
    }
    const folder =
      req.body?.folder === 'proofs'
        ? 'proofs'
        : req.body?.folder === 'categories'
          ? 'categories'
          : 'products';

    const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || 'bda6geek').trim();
    const uploadPreset = (process.env.CLOUDINARY_UPLOAD_PRESET || 'app_uploads').trim();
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
          signal: AbortSignal.timeout(12000),
        });
        if (cloudResp.ok) {
          const cloudData = (await cloudResp.json()) as { secure_url?: string };
          if (cloudData.secure_url && /^https:\/\//i.test(cloudData.secure_url)) {
            void supabaseMirror.recordImageUpload({ secureUrl: cloudData.secure_url, folder });
            res.json({ url: cloudData.secure_url, provider: 'cloudinary' });
            return;
          }
        }
      } catch {
        // Fallback
      }
    }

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
          signal: AbortSignal.timeout(8000),
        });
        if (bbResp.ok) {
          const bbData = (await bbResp.json()) as { data?: { url?: string } };
          if (bbData.data?.url && /^https:\/\//i.test(bbData.data.url)) {
            void supabaseMirror.recordImageUpload({ secureUrl: bbData.data.url, folder });
            res.json({ url: bbData.data.url, provider: 'imgbb' });
            return;
          }
        }
      } catch {
        // Fallback
      }
    }

    // Uploaded payment proofs (~45-65 KB WebP) and product photos (~95 KB WebP)
    // are already compressed client-side. Persist them inline in Neon PostgreSQL
    // when no external CDN is configured so they survive server restarts and load
    // cleanly across cross-origin previews, PWAs, and Android APKs.
    if (folder === 'proofs' || folder === 'products' || folder === 'categories') {
      res.json({ url: rawDataUrl, provider: 'inline' });
      return;
    }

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
      res.json({ url: rawDataUrl, provider: 'inline' });
    }
  });

  app.post('/api/rider/location', async (req, res) => {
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
    const staffEntry = getActiveStaffEntry(verifiedSession);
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
      if (neonDb.isConnected()) await neonDb.upsertRider(riderProfile).catch(() => {});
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
    if (updatedOrderIds.length > 0 && neonDb.isConnected()) {
      void neonDb.updateOrdersRiderLocationBatch(updatedOrderIds, riderLocation).catch(() => {});
    }
    saveDatabaseLocal(db);
    res.json({ ok: true, rider_id: riderId, location: riderLocation, rider_location: riderLocation, updated_order_ids: updatedOrderIds });
  });

  app.patch('/api/shops/:id/status', async (req, res) => {
    const shop = db.shops.find((s) => s.id === req.params.id);
    if (!shop) {
      res.status(404).json({ error: 'Shop not found.' });
      return;
    }
    if (!canManageShop(req, shop.id)) {
      res.status(403).json({ error: 'Only the shopkeeper or admin can change shop availability.' });
      return;
    }
    if (typeof req.body?.is_open === 'boolean') shop.is_open = req.body.is_open;
    if (typeof req.body?.holiday_note === 'string') shop.holiday_note = req.body.holiday_note.trim().slice(0, 120);
    if (neonDb.isConnected()) await neonDb.upsertShop(shop).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ shop });
  });

  app.get('/api/milk-subscriptions', (_req, res) => {
    db.milk_subscriptions = Array.isArray(db.milk_subscriptions) ? db.milk_subscriptions : [];
    res.json({ milk_subscriptions: db.milk_subscriptions });
  });

  app.post('/api/milk-subscriptions', async (req, res) => {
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
    if (neonDb.isConnected()) await neonDb.upsertMilkSub(sub).catch(() => {});
    saveDatabaseLocal(db);
    res.status(201).json({ subscription: sub });
  });

  app.patch('/api/milk-subscriptions/:id', async (req, res) => {
    db.milk_subscriptions = Array.isArray(db.milk_subscriptions) ? db.milk_subscriptions : [];
    const sub = db.milk_subscriptions.find((s) => s.id === req.params.id);
    if (!sub) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    if (req.body?.status === 'active' || req.body?.status === 'paused') sub.status = req.body.status;
    if (req.body?.payment_status === 'advance_paid' || req.body?.payment_status === 'advance_pending') {
      sub.payment_status = req.body.payment_status;
    }
    if (req.body?.slot === 'morning_6_8' || req.body?.slot === 'evening_5_7') sub.slot = req.body.slot;
    const nextQty = typeof req.body?.qty === 'number' ? Math.max(1, Math.min(10, Math.round(req.body.qty))) : sub.qty;
    const nextMonths =
      typeof req.body?.months === 'number' ? clampSubscriptionMonths(req.body.months) : clampSubscriptionMonths(sub.months ?? 1);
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
    if (neonDb.isConnected()) await neonDb.upsertMilkSub(sub).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ subscription: sub });
  });

  app.delete('/api/milk-subscriptions/:id', async (req, res) => {
    const session = extractVerifiedSession(req);
    const sub = (db.milk_subscriptions || []).find((s) => s.id === req.params.id);
    if (!sub) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    const isOwner =
      session?.role === 'customer' && normalizePhone(session.phone_e164) === normalizePhone(sub.customer_phone);
    if (session?.role !== 'admin' && !isOwner && !canManageShop(req, sub.shop_id)) {
      res.status(403).json({ error: 'Unauthorized to remove this subscription.' });
      return;
    }
    db.milk_subscriptions = (db.milk_subscriptions || []).filter((s) => s.id !== req.params.id);
    if (neonDb.isConnected()) await neonDb.deleteMilkSub(req.params.id).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ ok: true });
  });

  app.post('/api/products/:id/like', async (req, res) => {
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const liked = Boolean(req.body?.liked);
    const current = typeof prod.likes_count === 'number' && Number.isFinite(prod.likes_count) ? prod.likes_count : 0;
    const next = Math.max(0, current + (liked ? 1 : -1));
    prod.likes_count = next;
    if (neonDb.isConnected()) await neonDb.upsertProduct(prod).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ product_id: prod.id, likes_count: next });
  });

  app.post('/api/ledger/:id/settle', async (req, res) => {
    const entry = db.ledger.find((l) => l.id === req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Ledger entry not found.' });
      return;
    }
    const session = extractVerifiedSession(req);
    if (!session || (session.role !== 'admin' && session.role !== 'delivery' && !canManageShop(req, entry.shop_id))) {
      res.status(403).json({ error: 'Only the shopkeeper, rider, or admin can settle cash ledger entries.' });
      return;
    }
    const status: SettlementStatus =
      req.body?.status === 'disputed' ? 'disputed' : req.body?.status === 'confirmed' ? 'confirmed' : 'pending';
    entry.settlement_status = status;
    entry.settled_at = status === 'confirmed' ? new Date().toISOString() : null;
    if (neonDb.isConnected()) await neonDb.upsertLedgerEntry(entry).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ entry });
  });

  app.post('/api/products', async (req, res) => {
    const payload = req.body as Partial<ShopProduct>;
    const englishName = payload.name_i18n?.en?.trim() || '';
    if (!englishName || !payload.shop_id) {
      res.status(400).json({ error: 'Product name and shop_id are required.' });
      return;
    }
    if (!canManageShop(req, payload.shop_id)) {
      res.status(403).json({ error: 'Only the owning shopkeeper or admin can add products.' });
      return;
    }
    if (isRestrictedItemQuery(englishName)) {
      res.status(403).json({ error: 'Restricted non-grocery items cannot be added to catalog.' });
      return;
    }
    const requestedDiscountActive = Boolean(payload.discount_active);
    const rawPriceInr = Math.max(1, Math.round(Number(payload.price_inr || 50)));
    const rawMrpInr = requestedDiscountActive
      ? Math.round(Number(payload.mrp_inr ?? rawPriceInr))
      : Math.max(rawPriceInr, Math.round(Number(payload.mrp_inr ?? rawPriceInr)));
    const discountCheck = validateProductDiscount({
      priceInr: rawPriceInr,
      mrpInr: rawMrpInr,
      discountActive: requestedDiscountActive,
    });
    if (!discountCheck.valid) {
      res.status(400).json({ error: discountCheck.error || 'Invalid product discount.' });
      return;
    }
    const monthlySubPrice =
      typeof payload.monthly_sub_price_inr === 'number' && payload.monthly_sub_price_inr > 0
        ? Math.round(payload.monthly_sub_price_inr)
        : undefined;
    const safeThumb = sanitizeProductThumbUrl(payload.thumb_url);
    const resolvedStock = resolveStockFromQty(
      normalizeStockQty(payload.stock_qty),
      payload.in_stock !== false,
      Boolean(payload.low_stock)
    );
    const newProduct: ShopProduct = {
      id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      shop_id: payload.shop_id,
      name_i18n: {
        en: englishName,
        te: payload.name_i18n?.te || englishName,
        hi: payload.name_i18n?.hi || englishName,
        ur: payload.name_i18n?.ur || englishName,
      },
      category: slugifyCategoryId(String(payload.category || 'staples')) || 'staples',
      unit_label: payload.unit_label || '1 unit',
      price_inr: discountCheck.priceInr,
      mrp_inr: discountCheck.mrpInr,
      discount_active: discountCheck.discountActive,
      monthly_sub_price_inr: monthlySubPrice,
      is_combo: Boolean(payload.is_combo),
      combo_items: Array.isArray(payload.combo_items) ? payload.combo_items : [],
      in_stock: resolvedStock.in_stock,
      low_stock: resolvedStock.low_stock,
      ...(resolvedStock.stock_qty !== undefined ? { stock_qty: resolvedStock.stock_qty } : {}),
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
    if (neonDb.isConnected()) await neonDb.upsertProduct(newProduct).catch(() => {});
    void supabaseMirror.syncProduct(newProduct);
    saveDatabaseLocal(db);
    res.status(201).json({ product: newProduct });
  });

  app.post('/api/products/bulk', async (req, res) => {
    const shopId = typeof req.body?.shop_id === 'string' ? req.body.shop_id.trim() : '';
    const rawItems = Array.isArray(req.body?.items) ? (req.body.items as Array<Partial<ShopProduct>>) : [];
    if (!shopId || !db.shops.some((s) => s.id === shopId)) {
      res.status(400).json({ error: 'Valid shop_id is required for bulk catalog import.' });
      return;
    }
    if (!canManageShop(req, shopId)) {
      res.status(403).json({ error: 'Only the owning shopkeeper or admin can bulk import items.' });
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
      const requestedDiscountActive = Boolean(payload.discount_active);
      const rawPriceInr = Math.max(1, Math.round(Number(payload.price_inr || 50)));
      const rawMrpInr = requestedDiscountActive
        ? Math.round(Number(payload.mrp_inr ?? rawPriceInr))
        : Math.max(rawPriceInr, Math.round(Number(payload.mrp_inr ?? rawPriceInr)));
      const discountCheck = validateProductDiscount({
        priceInr: rawPriceInr,
        mrpInr: rawMrpInr,
        discountActive: requestedDiscountActive,
      });
      if (!discountCheck.valid) {
        skipped.push(`${englishName}: ${discountCheck.error || 'Invalid product discount.'}`);
        return;
      }
      const monthlySubPrice =
        typeof payload.monthly_sub_price_inr === 'number' && payload.monthly_sub_price_inr > 0
          ? Math.round(payload.monthly_sub_price_inr)
          : undefined;
      const safeThumb = sanitizeProductThumbUrl(payload.thumb_url);
      const resolvedStock = resolveStockFromQty(
        normalizeStockQty(payload.stock_qty),
        payload.in_stock !== false,
        Boolean(payload.low_stock)
      );
      created.push({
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
        price_inr: discountCheck.priceInr,
        mrp_inr: discountCheck.mrpInr,
        discount_active: discountCheck.discountActive,
        monthly_sub_price_inr: monthlySubPrice,
        is_combo: Boolean(payload.is_combo),
        combo_items: Array.isArray(payload.combo_items) ? payload.combo_items : [],
        in_stock: resolvedStock.in_stock,
        low_stock: resolvedStock.low_stock,
        ...(resolvedStock.stock_qty !== undefined ? { stock_qty: resolvedStock.stock_qty } : {}),
        is_milk: Boolean(payload.is_milk),
        is_restricted_blocked: false,
        thumb_url: safeThumb || '/src/assets/images/prod_staples_grains_1797883196156.jpg',
        description:
          typeof payload.description === 'string' && payload.description.trim()
            ? payload.description.trim().slice(0, 400)
            : undefined,
        likes_count: 0,
      });
    });
    if (created.length === 0) {
      res.status(400).json({ error: skipped[0] || 'No valid grocery items found to import.' });
      return;
    }
    db.products = [...created, ...db.products];
    if (neonDb.isConnected()) {
      await neonDb.upsertProductsBatch(created).catch(() => {});
    }
    void supabaseMirror.syncProductsBatch(created);
    saveDatabaseLocal(db);
    res.status(201).json({ products: created, skipped });
  });

  app.patch('/api/products/:id', async (req, res) => {
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (!canManageShop(req, prod.shop_id)) {
      res.status(403).json({ error: 'Only the owning shopkeeper or admin can edit this product.' });
      return;
    }
    const nextPrice =
      typeof req.body?.price_inr === 'number' && Number.isFinite(req.body.price_inr)
        ? Math.max(1, Math.round(req.body.price_inr))
        : prod.price_inr;
    const mrpProvided = typeof req.body?.mrp_inr === 'number' && Number.isFinite(req.body.mrp_inr);
    const nextDiscountActive =
      typeof req.body?.discount_active === 'boolean'
        ? req.body.discount_active
        : Boolean(prod.discount_active);
    const rawNextMrp = mrpProvided
      ? Math.max(1, Math.round(req.body.mrp_inr))
      : prod.mrp_inr;
    const discountCheck = validateProductDiscount({
      priceInr: nextPrice,
      mrpInr: nextDiscountActive ? rawNextMrp : Math.max(nextPrice, rawNextMrp),
      discountActive: nextDiscountActive,
    });
    if (!discountCheck.valid) {
      res.status(400).json({ error: discountCheck.error || 'Invalid product discount.' });
      return;
    }
    prod.price_inr = discountCheck.priceInr;
    prod.mrp_inr = discountCheck.mrpInr;
    prod.discount_active = discountCheck.discountActive;

    if (typeof req.body?.monthly_sub_price_inr === 'number' && Number.isFinite(req.body.monthly_sub_price_inr)) {
      if (req.body.monthly_sub_price_inr > 0) prod.monthly_sub_price_inr = Math.round(req.body.monthly_sub_price_inr);
      else delete prod.monthly_sub_price_inr;
    } else if (req.body?.monthly_sub_price_inr === null) {
      delete prod.monthly_sub_price_inr;
    }
    if (req.body?.stock_qty === null) {
      delete prod.stock_qty;
    } else if (req.body?.stock_qty !== undefined) {
      const nextQty = normalizeStockQty(req.body.stock_qty);
      if (nextQty !== undefined) {
        const resolvedStock = resolveStockFromQty(nextQty, true, false);
        prod.stock_qty = resolvedStock.stock_qty;
        prod.in_stock = resolvedStock.in_stock;
        prod.low_stock = resolvedStock.low_stock;
      }
    }
    if (typeof req.body?.in_stock === 'boolean') prod.in_stock = req.body.in_stock;
    if (typeof req.body?.low_stock === 'boolean') prod.low_stock = req.body.low_stock;
    if (typeof req.body?.is_milk === 'boolean') prod.is_milk = req.body.is_milk;
    if (typeof req.body?.unit_label === 'string' && req.body.unit_label.trim()) prod.unit_label = req.body.unit_label.trim();
    if (typeof req.body?.category === 'string') {
      const slug = slugifyCategoryId(req.body.category);
      if (slug && slug !== 'all') prod.category = slug;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      prod.name_i18n = { ...prod.name_i18n, en: req.body.name.trim().slice(0, 80) };
    }
    if (typeof req.body?.description === 'string') {
      const cleanDesc = req.body.description.trim().slice(0, 400);
      if (cleanDesc) prod.description = cleanDesc;
      else delete prod.description;
    }
    if (typeof req.body?.thumb_url === 'string') {
      const safeThumb = sanitizeProductThumbUrl(req.body.thumb_url);
      if (!safeThumb) {
        res.status(400).json({ error: 'Invalid image format. Upload PNG, JPEG, or WebP.' });
        return;
      }
      prod.thumb_url = safeThumb;
    }
    if (neonDb.isConnected()) await neonDb.upsertProduct(prod).catch(() => {});
    void supabaseMirror.syncProduct(prod);
    saveDatabaseLocal(db);
    res.json({ product: prod });
  });

  app.delete('/api/products/:id', async (req, res) => {
    const prod = db.products.find((p) => p.id === req.params.id);
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (!canManageShop(req, prod.shop_id)) {
      res.status(403).json({ error: 'Only the owning shopkeeper or admin can remove this product.' });
      return;
    }
    db.products = db.products.filter((p) => p.id !== req.params.id);
    if (neonDb.isConnected()) await neonDb.deleteProduct(req.params.id).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Protected Admin Routes (RBAC: verified admin Bearer token required)
  // -------------------------------------------------------------------------
  app.use('/api/admin', requireAdmin);

  app.post('/api/admin/change-code', async (req, res) => {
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
    await saveAdminSecretCode(newCode);
    res.json({ ok: true });
  });

  app.post('/api/admin/shops', async (req, res) => {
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
    if (neonDb.isConnected()) await neonDb.upsertShop(shop).catch(() => {});
    saveDatabaseLocal(db);
    res.status(201).json({ shop });
  });

  app.patch('/api/admin/shops/:id', async (req, res) => {
    const shop = db.shops.find((s) => s.id === req.params.id);
    if (!shop) {
      res.status(404).json({ error: 'Shop not found.' });
      return;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      const cleanName = req.body.name.trim().slice(0, 80);
      shop.name_i18n = { en: cleanName, te: cleanName, hi: cleanName, ur: cleanName };
    }
    if (req.body?.complex_id === 1 || req.body?.complex_id === 2 || req.body?.complex_id === 3) {
      shop.complex_id = req.body.complex_id;
    }
    if (typeof req.body?.category === 'string' && req.body.category.trim()) {
      shop.category = req.body.category.trim().slice(0, 50);
    }
    if (typeof req.body?.owner_phone === 'string' && req.body.owner_phone.trim()) {
      shop.owner_phone = normalizePhone(req.body.owner_phone);
    }
    if (req.body?.fulfillment_mode === 'self' || req.body?.fulfillment_mode === 'shared_rider') {
      shop.fulfillment_mode = req.body.fulfillment_mode;
    }
    if (typeof req.body?.is_open === 'boolean') shop.is_open = req.body.is_open;
    if (typeof req.body?.is_approved === 'boolean') shop.is_approved = req.body.is_approved;
    if (typeof req.body?.commission_pct === 'number' && Number.isFinite(req.body.commission_pct)) {
      shop.commission_pct = Math.max(0, Math.min(50, req.body.commission_pct));
    }
    if (typeof req.body?.holiday_note === 'string') {
      shop.holiday_note = req.body.holiday_note.trim().slice(0, 120);
    }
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
    if (neonDb.isConnected()) await neonDb.upsertShop(shop).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ shop });
  });

  app.delete('/api/admin/shops/:id', async (req, res) => {
    const id = req.params.id;
    db.shops = db.shops.filter((s) => s.id !== id);
    db.products = db.products.filter((p) => p.shop_id !== id);
    if (neonDb.isConnected()) await neonDb.deleteShop(id).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ ok: true });
  });

  // Admin: Delivery Drivers CRUD (fully editable)
  app.post('/api/admin/riders', async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    const phone = normalizePhone(String(req.body?.phone_e164 || ''));
    if (!name || phone.replace(/\D/g, '').length < 10) {
      res.status(400).json({ error: 'Driver name and valid 10-digit phone number are required.' });
      return;
    }
    const rawComplexes = Array.isArray(req.body?.assigned_complex_ids)
      ? req.body.assigned_complex_ids.map(Number).filter((c: number) => c === 1 || c === 2 || c === 3)
      : [1, 2, 3];
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'rider';
    const rider: RiderProfile = {
      id: `rider-${slug}-${Date.now().toString(36).slice(-4)}`,
      name,
      phone_e164: phone,
      assigned_complex_ids: (rawComplexes.length > 0 ? rawComplexes : [1, 2, 3]) as ComplexId[],
      cash_limit_inr: Math.max(500, Math.round(Number(req.body?.cash_limit_inr || 5000))),
      is_active: req.body?.is_active !== false,
    };
    db.riders.push(rider);
    if (neonDb.isConnected()) await neonDb.upsertRider(rider).catch(() => {});
    saveDatabaseLocal(db);
    res.status(201).json({ rider });
  });

  app.patch('/api/admin/riders/:id', async (req, res) => {
    const rider = db.riders.find((r) => r.id === req.params.id);
    if (!rider) {
      res.status(404).json({ error: 'Driver not found.' });
      return;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      rider.name = req.body.name.trim().slice(0, 60);
    }
    if (typeof req.body?.phone_e164 === 'string' && req.body.phone_e164.trim()) {
      const nextPhone = normalizePhone(req.body.phone_e164);
      if (nextPhone.replace(/\D/g, '').length >= 10) rider.phone_e164 = nextPhone;
    }
    if (Array.isArray(req.body?.assigned_complex_ids)) {
      const valid = req.body.assigned_complex_ids
        .map(Number)
        .filter((c: number): c is ComplexId => c === 1 || c === 2 || c === 3);
      if (valid.length > 0) rider.assigned_complex_ids = Array.from(new Set(valid));
    }
    if (typeof req.body?.cash_limit_inr === 'number' && Number.isFinite(req.body.cash_limit_inr)) {
      rider.cash_limit_inr = Math.max(500, Math.round(req.body.cash_limit_inr));
    }
    if (typeof req.body?.is_active === 'boolean') rider.is_active = req.body.is_active;
    if (neonDb.isConnected()) await neonDb.upsertRider(rider).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ rider });
  });

  app.delete('/api/admin/riders/:id', async (req, res) => {
    db.riders = db.riders.filter((r) => r.id !== req.params.id);
    if (neonDb.isConnected()) await neonDb.deleteRider(req.params.id).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/allowlist', async (req, res) => {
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
      const requestedShopId =
        typeof req.body?.shop_id === 'string' && req.body.shop_id.trim() ? req.body.shop_id.trim() : null;
      const ownedShop = db.shops.find((s) => s.owner_phone && normalizePhone(s.owner_phone) === phone);
      resolvedShopId = requestedShopId || prev?.shop_id || ownedShop?.id || null;
    }

    let resolvedRiderId: string | null = null;
    let touchedRider: RiderProfile | null = null;
    if (role === 'delivery') {
      const requestedRiderId =
        typeof req.body?.rider_id === 'string' && req.body.rider_id.trim() ? req.body.rider_id.trim() : null;
      const existingRider =
        (requestedRiderId && db.riders.find((r) => r.id === requestedRiderId)) ||
        (prev?.rider_id && db.riders.find((r) => r.id === prev.rider_id)) ||
        db.riders.find((r) => r.phone_e164 && normalizePhone(r.phone_e164) === phone) ||
        db.riders.find((r) => r.name.trim().toLowerCase() === cleanLabel.toLowerCase());

      if (existingRider) {
        existingRider.name = cleanLabel;
        existingRider.phone_e164 = phone;
        if (typeof req.body?.is_active === 'boolean') existingRider.is_active = req.body.is_active;
        resolvedRiderId = existingRider.id;
        touchedRider = existingRider;
      } else {
        const slug = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'rider';
        const newRider: RiderProfile = {
          id: `rider-${slug}-${Date.now().toString(36).slice(-4)}`,
          name: cleanLabel,
          phone_e164: phone,
          assigned_complex_ids: [1, 2, 3],
          cash_limit_inr: 5000,
          is_active: typeof req.body?.is_active === 'boolean' ? req.body.is_active : true,
        };
        db.riders.push(newRider);
        resolvedRiderId = newRider.id;
        touchedRider = newRider;
      }
    }

    const requestedCode = typeof req.body?.login_code === 'string' ? req.body.login_code.trim().slice(0, 16) : '';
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
    if (existingIdx >= 0) db.staff_allowlist[existingIdx] = { ...db.staff_allowlist[existingIdx], ...entry };
    else db.staff_allowlist.push(entry);

    if (neonDb.isConnected()) {
      if (touchedRider) await neonDb.upsertRider(touchedRider).catch(() => {});
      await neonDb.upsertAllowlist(entry, resolvedLoginCode).catch(() => {});
    }
    saveDatabaseLocal(db);
    res.status(201).json({ entry });
  });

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

  app.get('/api/admin/weekly-exports', (_req, res) => {
    res.json({
      schedule: getWeeklyScheduleInfo(new Date()),
      archives: listStoredWeeklyExports(),
    });
  });

  app.post('/api/admin/weekly-exports/run', async (_req, res) => {
    try {
      const result = await runWeeklyAdminExport(
        { ...db, server_time: new Date().toISOString() },
        new Date()
      );
      res.json({
        ok: true,
        ...result,
        schedule: getWeeklyScheduleInfo(new Date()),
        archives: listStoredWeeklyExports(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to run weekly export.',
      });
    }
  });

  app.get('/api/admin/weekly-exports/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    const file = readStoredWeeklyExport(filename);
    if (!file) {
      res.status(404).json({ error: 'Weekly export archive not found.' });
      return;
    }
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.content);
  });

  app.delete('/api/admin/allowlist/:phone', async (req, res) => {
    const target = normalizePhone(decodeURIComponent(req.params.phone || ''));
    if (target === '+919030197951') {
      res.status(400).json({ error: 'Primary admin Teja cannot be removed.' });
      return;
    }
    db.staff_allowlist = db.staff_allowlist.filter((s) => normalizePhone(s.phone_e164) !== target);
    if (neonDb.isConnected()) await neonDb.deleteAllowlist(target).catch(() => {});
    saveDatabaseLocal(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/clear-demo', async (_req, res) => {
    db.orders = [];
    db.ledger = [];
    if (neonDb.isConnected()) await neonDb.clearOrdersAndLedger().catch(() => {});
    saveDatabaseLocal(db);
    res.json({ ok: true });
  });

  app.patch('/api/admin/config', async (req, res) => {
    const updates = (req.body ?? {}) as Partial<PlatformConfig>;
    const rawMergedLayout = updates.layout
      ? normalizeLayoutConfig({ ...normalizeLayoutConfig(db.config.layout), ...updates.layout })
      : normalizeLayoutConfig(db.config.layout);

    const sanitizedHeroImg = rawMergedLayout.hero_image_url
      ? sanitizeProductThumbUrl(rawMergedLayout.hero_image_url) || ''
      : '';
    const sanitizedOffers = (rawMergedLayout.home_offers || []).map((offer) => ({
      ...offer,
      poster_image_url: sanitizeProductThumbUrl(offer.poster_image_url) || '',
    }));

    const mergedLayout = normalizeLayoutConfig({
      ...rawMergedLayout,
      hero_image_url: sanitizedHeroImg,
      home_offers: sanitizedOffers,
    });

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
    auditTrail.record({
      actor: extractVerifiedSession(req)?.phone_e164 || 'admin',
      role: 'admin',
      action: 'admin_config_updated',
      target: 'platform_config',
      outcome: 'ok',
    });
    if (neonDb.isConnected()) await neonDb.saveConfig(db.config).catch(() => {});
    void supabaseMirror.syncCategories(db.config.categories || []);
    saveDatabaseLocal(db);
    res.json({ config: db.config });
  });

  // Admin-only tamper-evident audit trail read endpoint (verified SHA-256 hash chain)
  app.get('/api/admin/audit-log', (req, res) => {
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 100) || 100));
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      integrity: auditTrail.verifyIntegrity(),
      entries: auditTrail.recent(limit),
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    logJson('info', 'server_listening', {
      port: PORT,
      db_engine: neonDb.isConnected() ? 'neon_postgres' : 'local_json',
      env: isProd ? 'production' : 'development',
    });
    startWeeklyMonday3AMScheduler(
      () => ({ ...db, server_time: new Date().toISOString() }),
      (event, data) => logJson('info', event, data)
    );
  });

  // Graceful shutdown: drain active requests & close Postgres pool cleanly on Render/Cloud Run restarts
  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logJson('info', 'server_shutdown_start', { signal });
    server.close(() => {
      void neonDb
        .close()
        .catch(() => {})
        .finally(() => {
          logJson('info', 'server_shutdown_complete', { signal });
          process.exit(0);
        });
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

void startServer();
