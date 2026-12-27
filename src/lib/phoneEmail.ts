export function validatePhoneEmailJsonUrl(
  rawUrl: unknown
): { ok: true; url: URL } | { ok: false; error: string } {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'Missing Phone.Email verification URL.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: 'Invalid Phone.Email verification URL.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Malformed Phone.Email verification URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Verification URL must use HTTPS.' };
  }
  if (parsed.hostname.toLowerCase() !== 'user.phone.email') {
    return { ok: false, error: 'Untrusted Phone.Email verification host.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Invalid credentials inside verification URL.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Invalid port in verification URL.' };
  }
  return { ok: true, url: parsed };
}

export function normalizePhoneEmailUser(
  raw: unknown
): { ok: true; phone_e164: string; full_name: string } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Phone.Email response did not contain user data.' };
  }
  const obj = raw as Record<string, unknown>;
  const ccDigits = String(obj.user_country_code ?? '91').replace(/\D/g, '') || '91';
  let phoneDigits = String(obj.user_phone_number ?? '').replace(/\D/g, '');
  if (!phoneDigits) {
    return { ok: false, error: 'Verified phone number missing from Phone.Email payload.' };
  }
  if (ccDigits === '91' && phoneDigits.length > 10) {
    phoneDigits = phoneDigits.slice(-10);
  }
  if (ccDigits === '91' && phoneDigits.length !== 10) {
    return { ok: false, error: 'Phone.Email returned an invalid Indian mobile number.' };
  }
  if (phoneDigits.length < 6 || phoneDigits.length > 15) {
    return { ok: false, error: 'Phone.Email returned an invalid mobile number length.' };
  }
  const first = typeof obj.user_first_name === 'string' ? obj.user_first_name.trim() : '';
  const last = typeof obj.user_last_name === 'string' ? obj.user_last_name.trim() : '';
  const fullName = [first, last].filter(Boolean).join(' ').trim().slice(0, 60) || 'Verified Resident';

  return {
    ok: true,
    phone_e164: `+${ccDigits}${phoneDigits}`,
    full_name: fullName,
  };
}
