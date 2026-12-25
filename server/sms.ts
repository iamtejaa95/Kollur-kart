import crypto from 'crypto';

export type SmsProvider = 'twilio' | 'msg91' | 'fast2sms' | 'fast2factor' | null;

export function getSmsProviderName(): SmsProvider {
  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    return 'twilio';
  }
  if (process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) {
    return 'msg91';
  }
  if ((process.env.FAST2SMS_API_KEY || '').trim()) {
    return 'fast2sms';
  }
  if ((process.env.FAST2FACTOR_API_KEY || '').trim()) {
    return 'fast2factor';
  }
  return null;
}

export function isSmsConfigured(): boolean {
  return getSmsProviderName() !== null;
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

/**
 * Dispatches a numeric OTP via the configured server-side SMS gateway.
 * Supports Twilio, MSG91 (India), Fast2SMS (India), and Fast2Factor (India).
 * All API credentials remain strictly in server environment variables.
 */
export async function dispatchSmsOtp(
  phoneE164: string,
  otpCode: string,
  customMessage?: string
): Promise<SmsDispatchResult> {
  const provider = getSmsProviderName();
  if (!provider) {
    return { sent: false, provider: null };
  }
  const cleanDigits = formatIndianSmsDigits(phoneE164);
  const last10 = cleanDigits.slice(-10);
  const e164 = `+${cleanDigits}`;
  const text = customMessage || `${otpCode} is your Kollur Kart verification code. Valid for 10 minutes.`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    if (provider === 'twilio') {
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const token = process.env.TWILIO_AUTH_TOKEN!;
      const from = process.env.TWILIO_FROM_NUMBER!;
      const basicAuth = Buffer.from(`${sid}:${token}`).toString('base64');
      const body = new URLSearchParams({ To: e164, From: from, Body: text });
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
          mobile: cleanDigits,
          otp: otpCode,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        return { sent: false, provider, error: `MSG91 responded with ${res.status}` };
      }
      return { sent: true, provider };
    }

    if (provider === 'fast2sms') {
      const apiKey = process.env.FAST2SMS_API_KEY!.trim();
      const payload = buildFast2SmsPayload({
        last10,
        otpCode,
        messageText: text,
        route: process.env.FAST2SMS_ROUTE,
        senderId: process.env.FAST2SMS_SENDER_ID,
        templateId: process.env.FAST2SMS_TEMPLATE_ID,
      });
      const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          Authorization: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      let data: { return?: boolean; message?: string | string[] } | null = null;
      try {
        data = (await res.json()) as { return?: boolean; message?: string | string[] };
      } catch {
        data = null;
      }
      if (!res.ok || data?.return !== true) {
        const detail = Array.isArray(data?.message)
          ? data.message.join(' ')
          : typeof data?.message === 'string'
            ? data.message
            : `HTTP ${res.status}`;
        return { sent: false, provider, error: `Fast2SMS error: ${detail}` };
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
          variables_values: otpCode,
          numbers: last10,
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
