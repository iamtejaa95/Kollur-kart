import crypto from 'crypto';
import { sendSMS as sendBetterAuthSms } from '@better-auth/infra';

export type SmsProvider =
  | 'twilio'
  | 'msg91'
  | 'fast2sms'
  | 'prismswift'
  | 'fast2factor'
  | 'betterauth'
  | null;

export const DEFAULT_PRISMSWIFT_URL = 'https://dbuddyz.prismswift.com/send/';

export function getSmsProviderName(): SmsProvider {
  if ((process.env.FAST2SMS_API_KEY || '').trim()) {
    return 'fast2sms';
  }
  return null;
}

/**
 * Returns the configured SMS provider chain.
 * Strictly uses Fast2SMS (`FAST2SMS_API_KEY`) for SMS OTPs when configured.
 */
export function getConfiguredSmsProviders(): Exclude<SmsProvider, null>[] {
  if ((process.env.FAST2SMS_API_KEY || '').trim()) {
    return ['fast2sms'];
  }
  return [];
}

export function isSmsConfigured(): boolean {
  return getConfiguredSmsProviders().length > 0;
}

export function formatIndianSmsDigits(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function toE164Phone(phone: string): string {
  const digits = formatIndianSmsDigits(phone);
  return digits ? `+${digits}` : phone.trim();
}

export interface SmsDispatchResult {
  sent: boolean;
  provider: SmsProvider;
  error?: string;
}

export interface Fast2SmsPayloadParams {
  last10: string;
  otpCode: string;
  messageText: string;
  route?: string;
  senderId?: string;
  templateId?: string;
}

/**
 * Builds the JSON payload for Fast2SMS POST https://www.fast2sms.com/dev/bulkV2.
 * - Uses `dlt` when both senderId and Fast2SMS template message ID are configured.
 * - Uses `otp` when FAST2SMS_ROUTE is explicitly set to "otp".
 * - Defaults to `q` (Quick SMS) for simple OTP testing without DLT template setup.
 */
export function buildFast2SmsPayload(params: Fast2SmsPayloadParams): Record<string, string | number> {
  const senderId = (params.senderId || '').trim();
  const templateId = (params.templateId || '').trim();
  const requestedRoute = (params.route || '').trim().toLowerCase();

  if (senderId && templateId) {
    return {
      route: 'dlt',
      sender_id: senderId,
      message: templateId,
      variables_values: params.otpCode,
      numbers: params.last10,
    };
  }

  if (requestedRoute === 'otp') {
    return {
      route: 'otp',
      variables_values: params.otpCode,
      numbers: params.last10,
    };
  }

  return {
    route: 'q',
    message: params.messageText,
    language: 'english',
    flash: 0,
    numbers: params.last10,
  };
}

export interface PrismSwiftPayloadParams {
  token: string;
  otpCode: string;
  toNumberE164: string;
}

/**
 * Builds multipart form fields for Prism Swift OTP (`https://dbuddyz.prismswift.com/send/`).
 */
export function buildPrismSwiftFields(params: PrismSwiftPayloadParams): {
  token: string;
  otp: string;
  tonumber: string;
} {
  return {
    token: params.token.trim(),
    otp: params.otpCode.trim(),
    tonumber: toE164Phone(params.toNumberE164),
  };
}

async function sendSingleFast2SmsAttempt(
  apiKey: string,
  payload: Record<string, string | number>,
  signal: AbortSignal
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
    method: 'POST',
    headers: {
      authorization: apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });
  let data: { return?: boolean; status_code?: number; message?: string | string[] } | null = null;
  const rawText = await res.text().catch(() => '');
  try {
    data = rawText ? (JSON.parse(rawText) as { return?: boolean; status_code?: number; message?: string | string[] }) : null;
  } catch {
    data = null;
  }
  const accepted = res.ok && (data?.return === true || Number(data?.status_code) === 200);
  if (!accepted) {
    const detail = Array.isArray(data?.message)
      ? data.message.join(' ')
      : typeof data?.message === 'string'
        ? data.message
        : rawText.slice(0, 140) || `HTTP ${res.status}`;
    return { ok: false, error: `Fast2SMS (${String(payload.route || 'q')}): ${detail}` };
  }
  return { ok: true };
}

export function buildFast2SmsFallbackPayload(
  primaryPayload: Record<string, string | number>,
  params: { last10: string; otpCode: string; messageText: string }
): Record<string, string | number> {
  if (primaryPayload.route === 'q') {
    return buildFast2SmsPayload({
      last10: params.last10,
      otpCode: params.otpCode,
      messageText: params.messageText,
      route: 'otp',
    });
  }
  return buildFast2SmsPayload({
    last10: params.last10,
    otpCode: params.otpCode,
    messageText: params.messageText,
  });
}

async function dispatchToSingleProvider(
  provider: Exclude<SmsProvider, null>,
  params: {
    cleanDigits: string;
    last10: string;
    e164: string;
    otpCode: string;
    text: string;
  }
): Promise<SmsDispatchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    if (provider === 'prismswift') {
      const token = (process.env.PRISMSWIFT_TOKEN || '').trim();
      const endpoint = (process.env.PRISMSWIFT_URL || DEFAULT_PRISMSWIFT_URL).trim();
      if (!token || !endpoint) {
        return { sent: false, provider, error: 'Prism Swift token is missing.' };
      }
      const fields = buildPrismSwiftFields({
        token,
        otpCode: params.otpCode,
        toNumberE164: params.e164,
      });
      const form = new FormData();
      form.append('token', fields.token);
      form.append('otp', fields.otp);
      form.append('tonumber', fields.tonumber);

      const res = await fetch(endpoint, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      const rawText = await res.text().catch(() => '');
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }
      const explicitFailure =
        parsed !== null &&
        (parsed.status === false ||
          parsed.success === false ||
          parsed.ok === false ||
          String(parsed.status || '').toLowerCase() === 'error' ||
          String(parsed.status || '').toLowerCase() === 'failed');

      if (!res.ok || explicitFailure) {
        const msg =
          (parsed && (parsed.message || parsed.error || parsed.detail)) ||
          rawText.slice(0, 140) ||
          `HTTP ${res.status}`;
        return { sent: false, provider, error: `Prism Swift error: ${String(msg)}` };
      }
      return { sent: true, provider };
    }

    if (provider === 'fast2sms') {
      const apiKey = (process.env.FAST2SMS_API_KEY || '').trim();
      if (!apiKey) {
        return { sent: false, provider, error: 'Fast2SMS API key is missing.' };
      }
      const primaryPayload = buildFast2SmsPayload({
        last10: params.last10,
        otpCode: params.otpCode,
        messageText: params.text,
        route: process.env.FAST2SMS_ROUTE,
        senderId: process.env.FAST2SMS_SENDER_ID,
        templateId: process.env.FAST2SMS_TEMPLATE_ID,
      });
      const firstAttempt = await sendSingleFast2SmsAttempt(apiKey, primaryPayload, controller.signal);
      if (firstAttempt.ok) {
        return { sent: true, provider };
      }

      // Bidirectional Fast2SMS failover:
      // - If 'q' (Quick SMS) fails (account uses OTP route), retry with 'otp'.
      // - If 'otp' or 'dlt' fails, retry with 'q' (Quick SMS).
      const fallbackPayload = buildFast2SmsFallbackPayload(primaryPayload, {
        last10: params.last10,
        otpCode: params.otpCode,
        messageText: params.text,
      });
      const retryAttempt = await sendSingleFast2SmsAttempt(apiKey, fallbackPayload, controller.signal);
      if (retryAttempt.ok) {
        return { sent: true, provider };
      }
      return {
        sent: false,
        provider,
        error: `${firstAttempt.error || 'Fast2SMS failed'} | Retry: ${retryAttempt.error || 'failed'}`,
      };
    }

    if (provider === 'betterauth') {
      const apiKey = (process.env.BETTER_AUTH_API_KEY || '').trim();
      if (!apiKey) {
        return { sent: false, provider, error: 'Better Auth API key is missing.' };
      }
      const res = await sendBetterAuthSms(
        {
          to: params.e164,
          code: params.otpCode,
          template: 'sign-in-otp',
        },
        { apiKey }
      );
      if (!res.success) {
        return {
          sent: false,
          provider,
          error: res.error || 'Better Auth SMS failed.',
        };
      }
      return { sent: true, provider };
    }

    if (provider === 'twilio') {
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const token = process.env.TWILIO_AUTH_TOKEN!;
      const from = process.env.TWILIO_FROM_NUMBER!;
      const basicAuth = Buffer.from(`${sid}:${token}`).toString('base64');
      const body = new URLSearchParams({ To: params.e164, From: from, Body: params.text });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        return { sent: false, provider, error: `Twilio responded with ${res.status}` };
      }
      return { sent: true, provider };
    }

    if (provider === 'msg91') {
      const authKey = process.env.MSG91_AUTH_KEY!;
      const templateId = process.env.MSG91_TEMPLATE_ID!;
      const res = await fetch('https://control.msg91.com/api/v5/otp', {
        method: 'POST',
        headers: {
          authkey: authKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          template_id: templateId,
          mobile: params.cleanDigits,
          otp: params.otpCode,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        return { sent: false, provider, error: `MSG91 responded with ${res.status}` };
      }
      return { sent: true, provider };
    }

    if (provider === 'fast2factor') {
      const apiKey = process.env.FAST2FACTOR_API_KEY!.trim();
      const res = await fetch('https://www.fast2factor.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          route: 'otp',
          variables_values: params.otpCode,
          numbers: params.last10,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        return { sent: false, provider, error: `Fast2Factor responded with ${res.status}` };
      }
      return { sent: true, provider };
    }

    return { sent: false, provider: null };
  } catch (err) {
    return {
      sent: false,
      provider,
      error: err instanceof Error ? err.message : 'SMS request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Dispatches a numeric OTP across configured server-side SMS gateways with automatic failover.
 * Supports Prism Swift (`PRISMSWIFT_TOKEN`), Fast2SMS (`FAST2SMS_API_KEY`), Twilio, MSG91, and Fast2Factor.
 * All API credentials remain strictly in server environment variables.
 */
export async function dispatchSmsOtp(
  phoneE164: string,
  otpCode: string,
  customMessage?: string
): Promise<SmsDispatchResult> {
  const providers = getConfiguredSmsProviders();
  if (providers.length === 0) {
    return { sent: false, provider: null };
  }
  const cleanDigits = formatIndianSmsDigits(phoneE164);
  const last10 = cleanDigits.slice(-10);
  const e164 = `+${cleanDigits}`;
  const text = customMessage || `${otpCode} is your Kollur Kart verification code. Valid for 10 minutes.`;

  const errors: string[] = [];
  for (const provider of providers) {
    const attempt = await dispatchToSingleProvider(provider, {
      cleanDigits,
      last10,
      e164,
      otpCode,
      text,
    });
    if (attempt.sent) {
      return attempt;
    }
    if (attempt.error) {
      errors.push(`${provider}: ${attempt.error}`);
    }
  }

  return {
    sent: false,
    provider: providers[0],
    error: errors.join(' | ') || 'All configured SMS providers failed.',
  };
}

export type Fast2SmsWhatsAppMode = 'template' | 'smart_otp' | null;

export interface Fast2SmsWhatsAppDispatchResult {
  sent: boolean;
  provider: 'fast2sms_whatsapp' | null;
  mode: Fast2SmsWhatsAppMode;
  error?: string;
}

export function isFast2SmsConfigured(): boolean {
  return Boolean((process.env.FAST2SMS_API_KEY || '').trim());
}

export function getFast2SmsWhatsAppMode(): Fast2SmsWhatsAppMode {
  if (!isFast2SmsConfigured()) return null;
  const msgId = (process.env.FAST2SMS_WA_MESSAGE_ID || '').trim();
  const phoneNumberId = (process.env.FAST2SMS_WA_PHONE_NUMBER_ID || '').trim();
  if (msgId && phoneNumberId) return 'template';
  if ((process.env.FAST2SMS_SMART_OTP_ID || '').trim()) return 'smart_otp';
  return null;
}

export function isFast2SmsWhatsAppConfigured(): boolean {
  return getFast2SmsWhatsAppMode() !== null;
}

export interface Fast2SmsWhatsAppRequestSpec {
  mode: Exclude<Fast2SmsWhatsAppMode, null>;
  url: string;
  method: 'POST';
  headers: Record<string, string>;
  body: Record<string, string | number>;
}

/**
 * Builds the HTTP request for Fast2SMS WhatsApp OTP delivery:
 * - Template API (`POST https://www.fast2sms.com/dev/whatsapp`) when
 *   `FAST2SMS_WA_MESSAGE_ID` and `FAST2SMS_WA_PHONE_NUMBER_ID` are set.
 * - Smart OTP API (`POST https://www.fast2sms.com/dev/otp/send`) when
 *   `FAST2SMS_SMART_OTP_ID` is set.
 * All credentials and template identifiers remain strictly in server env vars.
 */
export function buildFast2SmsWhatsAppRequest(params: {
  apiKey: string;
  last10: string;
  otpCode: string;
  waMessageId?: string;
  waPhoneNumberId?: string;
  smartOtpId?: string;
}): Fast2SmsWhatsAppRequestSpec | null {
  const apiKey = params.apiKey.trim();
  const last10 = params.last10.replace(/\D/g, '').slice(-10);
  const otpCode = params.otpCode.trim();
  if (!apiKey || last10.length !== 10 || !otpCode) return null;

  const waMessageId = (params.waMessageId || '').trim();
  const waPhoneNumberId = (params.waPhoneNumberId || '').trim();
  const smartOtpId = (params.smartOtpId || '').trim();

  if (waMessageId && waPhoneNumberId) {
    return {
      mode: 'template',
      url: 'https://www.fast2sms.com/dev/whatsapp',
      method: 'POST',
      headers: {
        Authorization: apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: {
        message_id: waMessageId,
        phone_number_id: waPhoneNumberId,
        numbers: last10,
        variables_values: otpCode,
      },
    };
  }

  if (smartOtpId) {
    return {
      mode: 'smart_otp',
      url: 'https://www.fast2sms.com/dev/otp/send',
      method: 'POST',
      headers: {
        Authorization: apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: {
        mobile: last10,
        otp_id: smartOtpId,
        otp: otpCode,
        otp_length: otpCode.length,
        variables_values: otpCode,
      },
    };
  }

  return null;
}

/**
 * Dispatches an OTP directly via Fast2SMS WhatsApp Template API or Smart OTP API.
 * Does not touch SMS routes (`bulkV2`).
 */
export async function dispatchFast2SmsWhatsAppOtp(
  phoneE164: string,
  otpCode: string
): Promise<Fast2SmsWhatsAppDispatchResult> {
  const apiKey = (process.env.FAST2SMS_API_KEY || '').trim();
  const cleanDigits = formatIndianSmsDigits(phoneE164);
  const last10 = cleanDigits.slice(-10);

  const reqSpec = buildFast2SmsWhatsAppRequest({
    apiKey,
    last10,
    otpCode,
    waMessageId: process.env.FAST2SMS_WA_MESSAGE_ID,
    waPhoneNumberId: process.env.FAST2SMS_WA_PHONE_NUMBER_ID,
    smartOtpId: process.env.FAST2SMS_SMART_OTP_ID,
  });

  if (!reqSpec) {
    return { sent: false, provider: null, mode: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(reqSpec.url, {
      method: reqSpec.method,
      headers: reqSpec.headers,
      body: JSON.stringify(reqSpec.body),
      signal: controller.signal,
    });
    const rawText = await res.text().catch(() => '');
    let data: { return?: boolean; status_code?: number; success?: boolean; message?: string | string[] } | null = null;
    try {
      data = rawText
        ? (JSON.parse(rawText) as { return?: boolean; status_code?: number; success?: boolean; message?: string | string[] })
        : null;
    } catch {
      data = null;
    }
    const accepted =
      res.ok &&
      (data?.return === true ||
        data?.success === true ||
        Number(data?.status_code) === 200 ||
        (data !== null && data.return === undefined && data.success === undefined && !data.status_code));
    if (!accepted) {
      const detail = Array.isArray(data?.message)
        ? data.message.join(' ')
        : typeof data?.message === 'string'
          ? data.message
          : rawText.slice(0, 140) || `HTTP ${res.status}`;
      return {
        sent: false,
        provider: 'fast2sms_whatsapp',
        mode: reqSpec.mode,
        error: `Fast2SMS WhatsApp (${reqSpec.mode}): ${detail}`,
      };
    }
    return { sent: true, provider: 'fast2sms_whatsapp', mode: reqSpec.mode };
  } catch (err) {
    return {
      sent: false,
      provider: 'fast2sms_whatsapp',
      mode: reqSpec.mode,
      error: err instanceof Error ? err.message : 'Fast2SMS WhatsApp request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifies incoming Neon Auth webhook requests using either:
 * - HMAC-SHA256 hex signature in `x-neon-signature` / `x-webhook-signature`, OR
 * - exact shared secret in `x-webhook-secret`.
 */
export function verifyNeonWebhookSignature(params: {
  rawBody: string;
  secret: string;
  signatureHeader?: string;
  secretHeader?: string;
}): boolean {
  const secret = params.secret.trim();
  if (!secret) return false;

  const sig = (params.signatureHeader || '').trim().replace(/^sha256=/i, '');
  if (sig) {
    const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex');
    try {
      const a = Buffer.from(sig, 'hex');
      const b = Buffer.from(expected, 'hex');
      if (a.length === b.length && a.length > 0) {
        return crypto.timingSafeEqual(a, b);
      }
    } catch {
      return false;
    }
  }

  const direct = (params.secretHeader || '').trim();
  if (direct) {
    const a = Buffer.from(direct, 'utf8');
    const b = Buffer.from(secret, 'utf8');
    if (a.length === b.length) {
      return crypto.timingSafeEqual(a, b);
    }
  }

  return false;
}
