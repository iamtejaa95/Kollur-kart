const BLOCKED_PROBE_PATTERNS: RegExp[] = [
  /^\/\.env(\..+)?$/i,
  /^\/\.git(\/|$)/i,
  /^\/\.htaccess$/i,
  /^\/\.htpasswd$/i,
  /^\/\.ds_store$/i,
  /^\/wp-(admin|login\.php|includes|content|config\.php)/i,
  /^\/xmlrpc\.php$/i,
  /^\/phpmyadmin/i,
  /^\/adminer(\.php)?$/i,
  /^\/server-(status|info)$/i,
  /^\/actuator(\/|$)/i,
  /^\/vendor\/phpunit/i,
  /^\/cgi-bin\//i,
  /^\/config\.(json|php|yml|yaml|ini)$/i,
  /^\/composer\.(json|lock)$/i,
];

/**
 * Blocks common automated bot/scanner probes before they hit app routes, DB, or SPA fallback.
 */
export function isBlockedProbePath(pathname: string): boolean {
  const clean = (pathname || '').trim().split('?')[0];
  if (!clean) return false;
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    return true;
  }
  const normalized = decoded.replace(/\/+/g, '/');
  return BLOCKED_PROBE_PATTERNS.some((re) => re.test(normalized));
}

/**
 * Detects null bytes, path traversal sequences, and obvious script injection attempts in raw request URLs.
 */
export function hasSuspiciousPathOrQuery(rawUrl: string): boolean {
  const url = String(rawUrl || '');
  if (!url) return false;
  if (url.includes('\0') || /%00/i.test(url)) return true;
  if (/(\.\.|%2e%2e)(\/|\\|%2f|%5c)/i.test(url) || /(^|\/|%2f)\.\.$/i.test(url)) return true;
  if (/<\s*script|javascript:/i.test(url)) return true;
  return false;
}

/**
 * Builds hardened HTTP security headers compatible with iframe previews,
 * Cloudinary CDN, Supabase REST/Storage, Google Fonts, and Phone.Email popups.
 */
export function buildSecurityHeaders(options: {
  isProd: boolean;
  isHttps: boolean;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-DNS-Prefetch-Control': 'off',
    'X-XSS-Protection': '0',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self)',
  };

  if (options.isProd || options.isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  if (options.isProd) {
    headers['Content-Security-Policy'] = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline' https://www.phone.email https://*.phone.email https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https: wss:",
      "frame-src 'self' https://www.phone.email https://*.phone.email https://accounts.google.com",
    ].join('; ');
  }

  return headers;
}

const SENSITIVE_KEY_RE =
  /(passw(or)?d|secret|token|authorization|cookie|api[_-]?key|database[_-]?url|pooler[_-]?url|otp|delivery_pin|login_code)/i;

/**
 * Redacts credentials, tokens, OTPs, and secret fields before emitting structured logs.
 */
export function maskSensitiveForLog(
  meta: Record<string, unknown> = {}
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = maskSensitiveForLog(value as Record<string, unknown>);
      continue;
    }
    if (typeof value === 'string' && /postgres(ql)?:\/\/[^@\s]+@/i.test(value)) {
      out[key] = value.replace(/(postgres(ql)?:\/\/[^:\s]+:)[^@\s]+@/i, '$1[REDACTED]@');
      continue;
    }
    out[key] = value;
  }
  return out;
}

/**
 * Verifies real binary magic bytes of a base64-encoded image upload so spoofed files are rejected.
 */
export function verifyImageMagicBytes(
  base64Body: string,
  declaredMime: 'png' | 'jpeg' | 'jpg' | 'webp'
): boolean {
  const clean = (base64Body || '').trim();
  if (clean.length < 16) return false;
  let bytes: Uint8Array;
  try {
    // Only need the first 16 bytes to inspect magic signatures
    const prefix = clean.slice(0, 24);
    const decoded =
      typeof Buffer !== 'undefined'
        ? Buffer.from(prefix, 'base64')
        : Uint8Array.from(atob(prefix), (c) => c.charCodeAt(0));
    bytes = new Uint8Array(decoded);
  } catch {
    return false;
  }
  if (bytes.length < 12) return false;

  const mime = declaredMime === 'jpg' ? 'jpeg' : declaredMime;
  if (mime === 'png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (mime === 'jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'webp') {
    const isRiff =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46;
    const isWebp =
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;
    return isRiff && isWebp;
  }
  return false;
}

/**
 * Coalesces concurrent duplicate async requests under the same key
 * to prevent cache stampedes and redundant backend hits.
 */
export class InFlightDeduper {
  private inflight = new Map<string, Promise<unknown>>();

  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) return existing as Promise<T>;
    const promise = fn().finally(() => {
      if (this.inflight.get(key) === promise) {
        this.inflight.delete(key);
      }
    });
    this.inflight.set(key, promise);
    return promise;
  }

  delete(key: string): void {
    this.inflight.delete(key);
  }

  clear(): void {
    this.inflight.clear();
  }

  size(): number {
    return this.inflight.size;
  }
}
