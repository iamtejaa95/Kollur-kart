import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  MapPin,
  MessageCircle,
  RotateCw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import {
  claimInitialAdminCode,
  sendWhatsAppOtp,
  setAuthToken,
  verifyAdminDirect,
  verifyOtpLogin,
} from '../lib/api';
import { authClient } from '../lib/authClient';
import { playClickTick } from '../lib/audio';
import { resolveAssetUrl } from '../lib/imageUpload';
import { isAndroidWebViewRuntime } from '../lib/upi';
import { useScrollLock } from '../lib/useScrollLock';
import type { Dictionary } from '../lib/i18n';
import type { PortalRole, SavedUserProfile } from '../types/schema';

interface AuthSheetProps {
  dict: Dictionary;
  currentPhone?: string | null;
  currentRole?: PortalRole | null;
  currentLabel?: string | null;
  savedAddressSummary?: string | null;
  onOpenPortal?: () => void;
  onAuthenticated: (session: {
    phone_e164: string;
    role: PortalRole;
    shop_id: string | null;
    rider_id: string | null;
    label: string;
    token: string;
    refresh_token?: string;
    refresh_expires_at?: number;
    profile?: SavedUserProfile | null;
  }) => void;
  onSignOut: () => void;
  onClose: () => void;
}

type AuthStep = 'phone' | 'otp' | 'admin_code' | 'admin_setup';

/**
 * Resident Phone + WhatsApp OTP Authentication & Saved Account view.
 * Authenticates via a 4-digit WhatsApp verification code, then persists session locally.
 */
export function AuthSheet({
  dict,
  currentPhone,
  currentRole,
  currentLabel,
  savedAddressSummary,
  onOpenPortal,
  onAuthenticated,
  onSignOut,
  onClose,
}: AuthSheetProps) {
  useScrollLock(true);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [step, setStep] = useState<AuthStep>('phone');
  const [phone, setPhone] = useState(currentPhone || '');
  const [otp, setOtp] = useState('');
  const [otpFocused, setOtpFocused] = useState(false);
  const [errorShakeKey, setErrorShakeKey] = useState(0);
  const [adminCode, setAdminCode] = useState('');
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [adminShortcutMode, setAdminShortcutMode] = useState(false);
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);

  useEffect(() => {
    // Passively prime Better Auth Infra Sentinel fingerprint & session telemetry without blocking OTP login
    void authClient.getSession().catch(() => {});
  }, []);

  const showingSavedAccount = Boolean(currentPhone) && !switchingAccount && (step === 'phone' || step === 'otp');

  const triggerError = (msg: string) => {
    setError(msg);
    setErrorShakeKey((k) => k + 1);
  };

  const openWhatsAppTarget = (targetUrl: string) => {
    if (typeof window === 'undefined' || !targetUrl) return;
    if (isAndroidWebViewRuntime()) {
      window.location.href = targetUrl;
    } else {
      const opened = window.open(targetUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        const link = document.createElement('a');
        link.href = targetUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    }
  };

  const handleSendOtp = async (e?: FormEvent, overrideInput?: string) => {
    if (e) e.preventDefault();
    if (loading) return;
    playClickTick();
    const cleaned = (overrideInput ?? phone).trim();
    const digits = cleaned.replace(/\D/g, '');
    const isShortStaffOrAdminCode =
      cleaned.toLowerCase() === '9963' ||
      (cleaned.length >= 4 && cleaned.length <= 16 && /^[a-z0-9_-]+$/i.test(cleaned) && !/^\d{10,12}$/.test(cleaned));
    if (!isShortStaffOrAdminCode && digits.length < 10) {
      triggerError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setLoading(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await sendWhatsAppOtp(cleaned, 'whatsapp');
      if (res.is_admin_shortcut) {
        setAdminShortcutMode(true);
        setAdminCode('');
        setStep(res.admin_setup_required ? 'admin_setup' : 'admin_code');
        setInfoMessage(res.message);
        return;
      }
      if (res.is_staff_code_login && res.status === 'authenticated' && res.token && res.role) {
        setAdminShortcutMode(false);
        setAuthToken(res.token);
        onAuthenticated({
          phone_e164: res.phone_e164,
          role: res.role,
          shop_id: res.shop_id ?? null,
          rider_id: res.rider_id ?? null,
          label: res.label || 'Partner Staff',
          token: res.token,
          refresh_token: res.refresh_token,
          refresh_expires_at: res.refresh_expires_at,
          profile: res.profile ?? null,
        });
        onClose();
        return;
      }
      setAdminShortcutMode(false);
      setWhatsappUrl(res.whatsapp_url || null);
      const automatedWaSent = Boolean(res.whatsapp_sent || res.openwa_sent);
      setStep('otp');
      setOtp('');
      setInfoMessage(res.message || null);

      if (!automatedWaSent && res.whatsapp_url) {
        openWhatsAppTarget(res.whatsapp_url);
      }
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Unable to sign in. Please check your mobile number.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    playClickTick();

    if (step === 'admin_code' && adminShortcutMode) {
      if (adminCode.trim().length < 4) {
        triggerError('Please enter your Admin Security Code.');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await verifyAdminDirect(phone.trim(), adminCode.trim());
        if (res.status !== 'authenticated') {
          setStep(res.status === 'admin_setup_required' ? 'admin_setup' : 'admin_code');
          return;
        }
        setAuthToken(res.token);
        onAuthenticated({
          phone_e164: res.phone_e164,
          role: res.role,
          shop_id: res.shop_id,
          rider_id: res.rider_id,
          label: res.label,
          token: res.token,
          refresh_token: res.refresh_token,
          refresh_expires_at: res.refresh_expires_at,
          profile: res.profile ?? null,
        });
        onClose();
      } catch (err) {
        triggerError(err instanceof Error ? err.message : 'Incorrect admin security code.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (otp.trim().length !== 4) {
      triggerError('Please enter the 4-digit verification code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await verifyOtpLogin(phone.trim(), otp, step === 'admin_code' ? adminCode : undefined);
      if (res.status !== 'authenticated') {
        setStep(res.status === 'admin_setup_required' ? 'admin_setup' : 'admin_code');
        return;
      }

      setAuthToken(res.token);
      onAuthenticated({
        phone_e164: res.phone_e164,
        role: res.role,
        shop_id: res.shop_id,
        rider_id: res.rider_id,
        label: res.label,
        token: res.token,
        refresh_token: res.refresh_token,
        refresh_expires_at: res.refresh_expires_at,
        profile: res.profile ?? null,
      });
      onClose();
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Incorrect verification code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetup = async (e: FormEvent) => {
    e.preventDefault();
    playClickTick();
    setLoading(true);
    setError(null);
    try {
      const res = await claimInitialAdminCode(phone, otp, newAdminCode, confirmAdminCode);
      setAuthToken(res.token);
      onAuthenticated({
        phone_e164: res.phone_e164,
        role: res.role,
        shop_id: res.shop_id,
        rider_id: res.rider_id,
        label: res.label,
        token: res.token,
        refresh_token: res.refresh_token,
        refresh_expires_at: res.refresh_expires_at,
        profile: res.profile ?? null,
      });
      onClose();
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Unable to configure owner code.');
    } finally {
      setLoading(false);
    }
  };

  const activeOtpSlot = Math.min(otp.length, 3);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={showingSavedAccount ? 'Saved account' : 'Resident phone sign in'}
    >
      <div
        className="absolute inset-0 backdrop-blur-xs"
        style={{ backgroundColor: 'var(--kk-backdrop)' }}
        onClick={onClose}
      />

      <div
        className="relative z-10 w-full sm:max-w-lg max-h-[85vh] overflow-y-auto p-6 pb-safe rounded-t-3xl kk-sheet-in flex flex-col justify-between gap-4"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          borderBottom: 'none',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold" style={{ color: 'var(--kk-ink)' }}>
                {showingSavedAccount
                  ? 'Account Saved'
                  : step === 'phone'
                    ? `${dict.signIn} · ${dict.brand}`
                    : step === 'otp'
                      ? 'Verify with WhatsApp'
                      : step === 'admin_setup'
                        ? 'Private Setup'
                        : 'Private Verification'}
              </h2>
              {(showingSavedAccount || step === 'admin_setup' || step === 'admin_code') && (
                <p className="text-xs mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
                  {showingSavedAccount
                    ? 'You are signed in on this device and your details stay saved automatically.'
                    : step === 'admin_setup'
                      ? 'Choose a separate 4–12 digit security code.'
                      : 'Enter your private security code to continue.'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={dict.close}
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer kk-morph-btn"
              style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex justify-center py-1 kk-sticker-pop">
            <div className="kk-sticker-plate">
              <img
                src={resolveAssetUrl(IMAGES.artWelcome)}
                alt="Smiling grocery basket waving hello"
                className="h-24 sm:h-28 w-auto object-contain kk-sticker"
              />
            </div>
          </div>

          {showingSavedAccount ? (
            <div
              className="p-4 rounded-2xl space-y-2.5"
              style={{
                backgroundColor: 'var(--kk-canvas)',
                border: '1px solid var(--kk-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 size={17} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                  <span className="text-sm font-bold truncate" style={{ color: 'var(--kk-ink)' }}>
                    {currentLabel || 'Verified Resident'}
                  </span>
                </div>
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
                  style={{
                    backgroundColor: 'var(--kk-primary-soft)',
                    color: 'var(--kk-primary)',
                  }}
                >
                  {currentRole === 'admin'
                    ? dict.portalAdmin
                    : currentRole === 'shop'
                      ? dict.portalShop
                      : currentRole === 'delivery'
                        ? dict.portalRider
                        : 'Resident'}
                </span>
              </div>
              <p dir="ltr" className="text-xs font-medium tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                {currentPhone}
              </p>
              {savedAddressSummary && (
                <p className="text-xs flex items-center gap-1.5" style={{ color: 'var(--kk-ink)' }}>
                  <MapPin size={13} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                  <span>{savedAddressSummary}</span>
                </p>
              )}
              <p className="text-[11px] pt-1" style={{ color: 'var(--kk-ink-muted)' }}>
                Signed in for up to 90 days automatically — no repeat OTP needed.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* STEP 1: Minimal Phone Entry & WhatsApp Button */}
              {step === 'phone' && (
                <form id="auth-phone-form" onSubmit={(e) => void handleSendOtp(e)} className="space-y-4">
                  <div>
                    <label
                      htmlFor="auth-phone"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Mobile number
                    </label>
                    <input
                      key={`phone-in-${error ? errorShakeKey : 'ok'}`}
                      id="auth-phone"
                      type="text"
                      required
                      autoFocus
                      value={phone}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPhone(val);
                        setError(null);
                        if (step === 'phone' && !loading && val.trim() === '9963') {
                          void handleSendOtp(undefined, '9963');
                        }
                      }}
                      dir="ltr"
                      autoComplete="tel"
                      className={`w-full px-4 py-3.5 rounded-2xl text-sm font-medium tabular-nums ${error ? 'kk-input-error' : ''}`}
                      style={{
                        backgroundColor: 'var(--kk-canvas)',
                        border: '1px solid var(--kk-border)',
                        color: 'var(--kk-ink)',
                      }}
                      placeholder="+91 9XXXXXXXXX"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading || phone.trim().length < 4}
                    className="w-full py-3.5 px-4 rounded-full font-semibold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 kk-morph-btn"
                    style={{
                      background: 'var(--kk-primary-grad)',
                      color: 'var(--kk-primary-contrast)',
                    }}
                  >
                    <MessageCircle size={18} aria-hidden="true" />
                    <span className="text-sm">
                      {loading ? 'Opening WhatsApp...' : 'Continue with WhatsApp'}
                    </span>
                  </button>
                </form>
              )}

              {/* STEP 2: Premium Minimal 4-Digit Animated OTP Card */}
              {step === 'otp' && (
                <form id="auth-otp-form" onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
                  <div
                    className="px-3.5 py-2.5 rounded-2xl flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                      {phone}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        setStep('phone');
                        setOtp('');
                        setError(null);
                        setInfoMessage(null);
                      }}
                      className="text-xs font-semibold hover:underline cursor-pointer px-2 py-0.5"
                      style={{ color: 'var(--kk-primary)' }}
                    >
                      Change
                    </button>
                  </div>

                  <div className="space-y-2.5 py-1">
                    <label
                      htmlFor="auth-otp"
                      className="block text-xs font-medium text-center"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Enter 4-digit code
                    </label>

                    <div
                      key={`otp-slots-${error ? errorShakeKey : 'ok'}`}
                      className={`relative max-w-[244px] mx-auto ${error ? 'kk-error-shake' : ''}`}
                    >
                      <div aria-hidden="true" className="grid grid-cols-4 gap-3">
                        {[0, 1, 2, 3].map((slotIdx) => {
                          const digit = otp[slotIdx];
                          const isFilled = digit !== undefined;
                          const isActive = otpFocused && !error && slotIdx === activeOtpSlot && (otp.length < 4 || slotIdx === 3);
                          return (
                            <div
                              key={slotIdx}
                              className="h-14 rounded-2xl flex items-center justify-center text-2xl font-bold tabular-nums kk-otp-box"
                              style={{
                                backgroundColor: error
                                  ? 'var(--kk-status-red-soft)'
                                  : isFilled
                                    ? 'var(--kk-canvas)'
                                    : 'var(--kk-canvas)',
                                border: error
                                  ? '1.5px solid var(--kk-status-red)'
                                  : isActive
                                    ? '1.5px solid var(--kk-accent)'
                                    : isFilled
                                      ? '1.5px solid var(--kk-primary)'
                                      : '1px solid var(--kk-border-strong)',
                                boxShadow: error
                                  ? '0 0 0 3px var(--kk-status-red-soft)'
                                  : isActive
                                    ? '0 0 0 3px var(--kk-accent-soft)'
                                    : isFilled
                                      ? '0 8px 18px -12px rgba(34, 47, 22, 0.28)'
                                      : 'none',
                                transform: isActive || isFilled ? 'translateY(-1px)' : 'translateY(0)',
                                color: error ? 'var(--kk-status-red)' : 'var(--kk-ink)',
                              }}
                            >
                              {isFilled ? (
                                <span
                                  key={`digit-${slotIdx}-${digit}`}
                                  className="kk-otp-digit inline-block"
                                >
                                  {digit}
                                </span>
                              ) : isActive ? (
                                <span
                                  className="w-[2px] h-6 rounded-full kk-otp-caret"
                                  style={{ backgroundColor: 'var(--kk-primary)' }}
                                />
                              ) : (
                                <span
                                  className="w-1.5 h-1.5 rounded-full opacity-25"
                                  style={{ backgroundColor: 'var(--kk-ink-muted)' }}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <input
                        id="auth-otp"
                        type="text"
                        required
                        autoFocus
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="one-time-code"
                        maxLength={4}
                        value={otp}
                        onFocus={() => setOtpFocused(true)}
                        onBlur={() => setOtpFocused(false)}
                        onChange={(e) => {
                          const next = e.target.value.replace(/\D/g, '').slice(0, 4);
                          if (next !== otp) playClickTick();
                          setOtp(next);
                          if (error) setError(null);
                        }}
                        dir="ltr"
                        aria-label="4-digit verification code"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-text"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || otp.length !== 4}
                    className="w-full py-3.5 px-4 rounded-full font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 kk-morph-btn"
                    style={{
                      background: 'var(--kk-primary-grad)',
                      color: 'var(--kk-primary-contrast)',
                    }}
                  >
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span className="text-sm">
                      {loading ? 'Verifying...' : 'Verify & Sign In'}
                    </span>
                  </button>

                  <div className={`grid gap-2 pt-0.5 ${whatsappUrl ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleSendOtp(undefined)}
                      className="py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 kk-morph-btn whitespace-nowrap"
                      style={{
                        backgroundColor: 'var(--kk-surface-muted)',
                        color: 'var(--kk-ink)',
                        border: '1px solid var(--kk-border)',
                      }}
                    >
                      <RotateCw size={13} aria-hidden="true" />
                      <span>Resend Code</span>
                    </button>

                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => playClickTick()}
                        className="py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 kk-morph-btn whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--kk-primary-soft)',
                          color: 'var(--kk-primary)',
                          border: '1px solid var(--kk-border-strong)',
                        }}
                      >
                        <MessageCircle size={13} aria-hidden="true" />
                        <span>Open WhatsApp</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </form>
              )}

              {/* STEP 3: Admin code confirmation (if staff role requires it) */}
              {step === 'admin_code' && (
                <form id="auth-admin-form" onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="auth-admin-code"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Private Admin OTP / Security Code
                    </label>
                    <input
                      key={`admin-in-${error ? errorShakeKey : 'ok'}`}
                      id="auth-admin-code"
                      type="password"
                      required
                      autoFocus
                      inputMode="numeric"
                      autoComplete="off"
                      minLength={4}
                      maxLength={12}
                      value={adminCode}
                      onChange={(e) => {
                        setAdminCode(e.target.value.replace(/\D/g, ''));
                        if (error) setError(null);
                      }}
                      dir="ltr"
                      placeholder="Enter your separate code"
                      className={`w-full px-3.5 py-3 rounded-xl text-sm tracking-widest tabular-nums ${error ? 'kk-input-error' : ''}`}
                      style={{
                        backgroundColor: 'var(--kk-canvas)',
                        border: '1px solid var(--kk-border)',
                        color: 'var(--kk-ink)',
                      }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading || adminCode.length < 4}
                    className="w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 kk-morph-btn"
                    style={{
                      backgroundColor: 'var(--kk-primary)',
                      color: 'var(--kk-primary-contrast)',
                    }}
                  >
                    <KeyRound size={16} aria-hidden="true" />
                    <span>{loading ? 'Verifying...' : 'Confirm Owner Access'}</span>
                  </button>
                </form>
              )}

              {/* STEP 4: Admin initial setup */}
              {step === 'admin_setup' && (
                <form id="auth-admin-setup-form" onSubmit={(e) => void handleAdminSetup(e)} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="auth-new-admin-code"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Create Admin Code (4–12 digits)
                    </label>
                    <input
                      id="auth-new-admin-code"
                      type="password"
                      required
                      inputMode="numeric"
                      autoComplete="new-password"
                      minLength={4}
                      maxLength={12}
                      value={newAdminCode}
                      onChange={(e) => setNewAdminCode(e.target.value.replace(/\D/g, ''))}
                      dir="ltr"
                      placeholder="••••••"
                      className="w-full px-3.5 py-3 rounded-xl text-sm tracking-widest tabular-nums"
                      style={{
                        backgroundColor: 'var(--kk-canvas)',
                        border: '1px solid var(--kk-border)',
                        color: 'var(--kk-ink)',
                      }}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-confirm-admin-code"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Confirm Admin Code
                    </label>
                    <input
                      id="auth-confirm-admin-code"
                      type="password"
                      required
                      inputMode="numeric"
                      autoComplete="new-password"
                      minLength={4}
                      maxLength={12}
                      value={confirmAdminCode}
                      onChange={(e) => setConfirmAdminCode(e.target.value.replace(/\D/g, ''))}
                      dir="ltr"
                      placeholder="••••••"
                      className="w-full px-3.5 py-3 rounded-xl text-sm tracking-widest tabular-nums"
                      style={{
                        backgroundColor: 'var(--kk-canvas)',
                        border: '1px solid var(--kk-border)',
                        color: 'var(--kk-ink)',
                      }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading || newAdminCode.length < 4 || confirmAdminCode.length < 4}
                    className="w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 kk-morph-btn"
                    style={{
                      backgroundColor: 'var(--kk-primary)',
                      color: 'var(--kk-primary-contrast)',
                    }}
                  >
                    <KeyRound size={16} aria-hidden="true" />
                    <span>{loading ? 'Saving...' : 'Save Code & Open Owner Panel'}</span>
                  </button>
                </form>
              )}

              {infoMessage && (
                <p className="text-xs font-medium text-center" style={{ color: 'var(--kk-primary)' }}>
                  {infoMessage}
                </p>
              )}

              {error && (
                <p
                  key={`auth-err-${errorShakeKey}-${error}`}
                  role="alert"
                  className="text-xs font-semibold text-center px-3 py-2 rounded-xl border kk-input-error"
                  style={{
                    backgroundColor: 'var(--kk-status-red-soft)',
                    color: 'var(--kk-status-red)',
                  }}
                >
                  {error}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          {showingSavedAccount ? (
            <>
              {onOpenPortal && (
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    onOpenPortal();
                  }}
                  className="w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer kk-morph-btn"
                  style={{
                    backgroundColor: 'var(--kk-primary)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  <UserCheck size={16} aria-hidden="true" />
                  <span>
                    Open {currentRole === 'admin' ? dict.portalAdmin : currentRole === 'shop' ? dict.portalShop : dict.portalRider} Panel
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  onClose();
                }}
                className="w-full py-3 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer kk-morph-btn"
                style={{
                  backgroundColor: onOpenPortal ? 'var(--kk-primary-soft)' : 'var(--kk-primary)',
                  color: onOpenPortal ? 'var(--kk-primary)' : 'var(--kk-primary-contrast)',
                }}
              >
                <ShieldCheck size={16} aria-hidden="true" />
                <span>Continue Shopping</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setSwitchingAccount(true);
                    setStep('phone');
                    setPhone('');
                    setOtp('');
                    setError(null);
                    setInfoMessage(null);
                  }}
                  className="py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 rounded-xl cursor-pointer kk-morph-btn"
                  style={{
                    backgroundColor: 'var(--kk-surface-muted)',
                    color: 'var(--kk-ink)',
                  }}
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  <span>Switch Number</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setAuthToken(null);
                    onSignOut();
                    onClose();
                  }}
                  className="py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 rounded-xl cursor-pointer kk-morph-btn"
                  style={{
                    backgroundColor: 'var(--kk-status-red-soft)',
                    color: 'var(--kk-status-red)',
                  }}
                >
                  <LogOut size={13} aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </>
          ) : (
            <>
              {(step === 'admin_code' || step === 'admin_setup' || switchingAccount) && (
                <button
                  type="button"
                  onClick={() => {
                    if (step === 'otp' || step === 'admin_code' || step === 'admin_setup') {
                      setStep('phone');
                      setAdminShortcutMode(false);
                    } else if (switchingAccount) {
                      setSwitchingAccount(false);
                      if (currentPhone) setPhone(currentPhone);
                    }
                    setError(null);
                    setInfoMessage(null);
                    setOtp('');
                    setAdminCode('');
                  }}
                  className="w-full py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-1.5 rounded-xl cursor-pointer kk-morph-btn"
                  style={{
                    backgroundColor: 'var(--kk-surface-muted)',
                    color: 'var(--kk-ink-muted)',
                  }}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>{switchingAccount && step === 'phone' ? 'Back to saved account' : 'Change mobile number'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
