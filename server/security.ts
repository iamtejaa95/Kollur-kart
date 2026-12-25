import crypto from 'crypto';
import type { Request } from 'express';

// ---------------------------------------------------------------------------
// Scrypt password / PIN hashing + AES-256-GCM helper for admin-viewable codes
// ---------------------------------------------------------------------------

export function hashSecretCode(plain: string): string {
  const clean = plain.trim();
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifySecretCode(candidate: string, storedHash: string): boolean {
  const clean = candidate.trim();
  if (!clean || !storedHash) return false;
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    try {
      const computed = crypto.scryptSync(clean, salt, 64);
      const saved = Buffer.from(hexHash, 'hex');
      if (computed.length !== saved.length) return false;
      return crypto.timingSafeEqual(computed, saved);
    } catch {
      return false;
    }
  }
  return false;
}

function deriveEncryptionKey(masterSecret: string): Buffer {
  return crypto.createHash('sha256').update(`kk-enc:${masterSecret}`).digest();
}

export function encryptText(plain: string, masterSecret: string): string {
  const iv = crypto.randomBytes(12);
  const key = deriveEncryptionKey(masterSecret);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptText(payload: string | null | undefined, masterSecret: string): string | undefined {
  if (!payload || !payload.startsWith('v1.')) return undefined;
  const parts = payload.split('.');
  if (parts.length !== 4) return undefined;
  try {
    const [, ivB64, tagB64, dataB64] = parts;
    const key = deriveEncryptionKey(masterSecret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// In-memory TTL cache (invalidated immediately on every write)
// ---------------------------------------------------------------------------

export class TtlCache<T> {
  private entry: { value: T; expiresAt: number } | null = null;
  private readonly ttlMs: number;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  get(): T | null {
    if (!this.entry) return null;
    if (Date.now() > this.entry.expiresAt) {
      this.entry = null;
      return null;
    }
    return this.entry.value;
  }

  set(value: T): void {
    this.entry = { value, expiresAt: Date.now() + this.ttlMs };
  }

  invalidate(): void {
    this.entry = null;
  }
}

// ---------------------------------------------------------------------------
// Sliding-window rate limiter (prevents brute force / API abuse)
// ---------------------------------------------------------------------------

export class RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  allow(key: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const existing = this.buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (existing.count >= this.maxRequests) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }
    existing.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  prune(): void {
    const now = Date.now();
    for (const [k, v] of this.buckets.entries()) {
      if (now >= v.resetAt) this.buckets.delete(k);
    }
  }
}

export function getClientKey(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.ip || req.socket?.remoteAddress || 'local';
}

// ---------------------------------------------------------------------------
// Rolling latency metrics (p50 / p95) for /api/health observability
// ---------------------------------------------------------------------------

export class LatencyTracker {
  private samples: number[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 200) {
    this.maxSamples = maxSamples;
  }

  record(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    this.samples.push(Math.round(durationMs));
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }

  stats(): { count: number; p50_ms: number; p95_ms: number } {
    if (this.samples.length === 0) {
      return { count: 0, p50_ms: 0, p95_ms: 0 };
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    return { count: sorted.length, p50_ms: pick(0.5), p95_ms: pick(0.95) };
  }
}

// ---------------------------------------------------------------------------
// Circuit breaker for database health & graceful fallback
// ---------------------------------------------------------------------------

export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(failureThreshold = 4, cooldownMs = 15_000) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
  }

  isOpen(): boolean {
    if (this.openUntil === 0) return false;
    if (Date.now() >= this.openUntil) {
      this.openUntil = 0;
      this.failures = 0;
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openUntil = 0;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.openUntil = Date.now() + this.cooldownMs;
    }
  }
}

// ---------------------------------------------------------------------------
// Structured JSON logger
// ---------------------------------------------------------------------------

export function logJson(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  };
  if (level === 'error') {
    console.error(JSON.stringify(payload));
  } else if (level === 'warn') {
    console.warn(JSON.stringify(payload));
  } else {
    console.log(JSON.stringify(payload));
  }
}
