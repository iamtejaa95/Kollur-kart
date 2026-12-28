import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { toNodeHandler } from 'better-auth/node';
import { bearer, phoneNumber } from 'better-auth/plugins';
import { dash } from '@better-auth/infra';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type pg from 'pg';
import { dispatchSmsOtp, toE164Phone } from './sms.ts';
import { logJson } from './security.ts';

export const CUSTOM_AUTH_PATHS = new Set<string>([
  '/api/auth/otp/send',
  '/api/auth/otp',
  '/api/auth/phone-email',
  '/api/auth/admin/direct',
  '/api/auth/admin/claim',
  '/api/auth/admin/setup',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/me',
]);

export interface BetterAuthSetupOptions {
  pool: pg.Pool | null;
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
}

export async function createBetterAuthSetup(options: BetterAuthSetupOptions) {
  const cleanSecret =
    options.secret.trim().length >= 32
      ? options.secret.trim()
      : `${options.secret.trim()}-kollur-kart-fallback-secret-0123456789abcdef`.slice(0, 64);

  const authSecret = (process.env.BETTER_AUTH_SECRET || '').trim() || cleanSecret;
  const baseURL = (process.env.BETTER_AUTH_URL || '').trim().replace(/\/+$/, '') || options.baseURL;
  const dashApiKey = (process.env.BETTER_AUTH_API_KEY || '').trim();
  const isHttpsBase = baseURL.startsWith('https://');

  const auth = betterAuth({
    appName: 'Kollur Kart',
    secret: authSecret,
    baseURL,
    basePath: '/api/auth',
    trustedOrigins: options.trustedOrigins,
    ...(options.pool ? { database: options.pool } : {}),
    emailAndPassword: {
      enabled: false,
    },
    advanced: {
      useSecureCookies: isHttpsBase,
      defaultCookieAttributes: {
        sameSite: isHttpsBase ? 'none' : 'lax',
        secure: isHttpsBase,
      },
    },
    plugins: [
      bearer(),
      phoneNumber({
        otpLength: 4,
        expiresIn: 600,
        sendOTP: async ({ phoneNumber: rawPhone, code }) => {
          const e164 = toE164Phone(rawPhone);
          const result = await dispatchSmsOtp(e164, code);
          if (!result.sent) {
            logJson('warn', 'better_auth_otp_dispatch_failed', {
              error: result.error || 'No SMS provider delivered OTP',
            });
          }
        },
      }),
      dash(dashApiKey ? { apiKey: dashApiKey } : undefined),
    ],
  });

  if (options.pool) {
    try {
      const migrations = await getMigrations(auth.options);
      if (migrations.toBeCreated.length > 0 || migrations.toBeAdded.length > 0) {
        await migrations.runMigrations();
        logJson('info', 'better_auth_migrations_applied', {
          created: migrations.toBeCreated.length,
          altered: migrations.toBeAdded.length,
        });
      }
    } catch (err) {
      logJson('warn', 'better_auth_migration_skipped', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const nodeHandler = toNodeHandler(auth);
  return {
    auth,
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      await nodeHandler(req, res);
    },
    dashConfigured: Boolean(dashApiKey),
  };
}
