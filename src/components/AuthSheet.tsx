import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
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
import { playClickTick } from '../lib/audio';
import { useFirebase } from './FirebaseProvider';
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
 * Strict Resident Phone + WhatsApp OTP Authentication & Saved Account view.
 * The resident must authenticate the 4-digit OTP sent via WhatsApp before access is granted.
 * Once authenticated, account and address stay permanently saved so they don't log in again.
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
  const { firebaseUser, isFirebaseAdmin, signInWithGoogle, signOutFirebase } = useFirebase();
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [step, setStep] = useState<AuthStep>('phone');
  const [phone, setPhone] = useState(currentPhone || '');
  const [otp, setOtp] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [adminShortcutMode, setAdminShortcutMode] = useState(false);

  const showingSavedAccount = Boolean(currentPhone) && !switchingAccount && (step === 'phone' || step === 'otp');

  const handleGoogleSignIn = async () => {
    playClickTick();
    setLoading(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await signInWithGoogle();
      if (currentPhone && currentRole) {
        setInfoMessage(`Cloud backup linked (${res.user.email || 'Google'}).`);
        return;
      }
      onAuthenticated({
        phone_e164: res.profile?.phone_e164 || `uid:${res.user.uid.slice(0, 12)}`,
        role: res.role,
        shop_id: null,
        rider_id: null,
        label: res.user.displayName || res.profile?.full_name || 'Verified Resident',
        token: await res.user.getIdToken(),
        refresh_expires_at: Date.now() + 90 * 24 * 3600 * 1000,
        profile: res.profile,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete Google sign in.');
    } finally {
      setLoading(false);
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
      setError('Please enter a valid 10-digit mobile number or assigned partner code.');
      return;
    }
    setLoading(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await sendWhatsAppOtp(cleaned);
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
      if (res.openwa_sent) {
        setStep('otp');
        setOtp('');
        setInfoMessage(res.message || '4-digit OTP sent to your WhatsApp automatically.');
        return;
      }
      if (res.whatsapp_url) {
        try {
          window.open(res.whatsapp_url, '_blank');
        } catch {
          // Safe in webview
        }
      }
      setStep('otp');
      setOtp('');
      setInfoMessage(res.message || '4-digit verification code sent to your WhatsApp.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please check your number or partner code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    playClickTick();
    if (step === 'admin_code' && adminShortcutMode) {
      if (adminCode.trim().length < 4) {
        setError('Please enter your Admin Security Code.');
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
        setError(err instanceof Error ? err.message : 'Incorrect admin security code.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (otp.trim().length !== 4) {
      setError('Please enter the 4-digit verification code sent to your WhatsApp.');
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
      setError(err instanceof Error ? err.message : 'Incorrect verification code. Please check your WhatsApp.');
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
      setError(err instanceof Error ? err.message : 'Unable to configure owner code.');
    } finally {
      setLoading(false);
    }
  };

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
                      ? 'Verify WhatsApp OTP'
                    : step === 'admin_setup'
                      ? 'Private Setup'
                      : 'Private Verification'}
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
                {showingSavedAccount
                  ? 'You are signed in on this device and your details stay saved automatically.'
                  : step === 'phone'
                    ? 'Sign in with your WhatsApp number to order inside Kollur Double Bedroom (Complex 1–3).'
                    : step === 'otp'
                      ? `Enter the 4-digit verification code sent to ${phone} to authenticate your sign in.`
                      : step === 'admin_setup'
                        ? 'Choose a separate 4–12 digit security code.'
                        : 'Enter your private security code to continue.'}
              </p>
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
                src={IMAGES.artWelcome}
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
                Signed in for up to 90 days automatically — no repeat WhatsApp OTP needed.
              </p>
              <div
                className="pt-2 mt-1 flex items-center justify-between gap-2 text-xs"
                style={{ borderTop: '1px solid var(--kk-border)' }}
              >
                <span style={{ color: 'var(--kk-ink-muted)' }}>
                  {firebaseUser
                    ? `Cloud sync: ${firebaseUser.email || 'Connected'}${isFirebaseAdmin ? ' (Admin)' : ''}`
                    : 'Cloud backup not linked'}
                </span>
                {firebaseUser ? (
                  <button
                    type="button"
                    onClick={() => void signOutFirebase()}
                    className="font-semibold cursor-pointer hover:underline"
                    style={{ color: 'var(--kk-ink-muted)' }}
                  >
                    Unlink
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleGoogleSignIn()}
                    className="font-semibold cursor-pointer hover:underline disabled:opacity-60"
                    style={{ color: 'var(--kk-primary)' }}
                  >
                    Connect Google
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* STEP 1: Phone number entry & Send WhatsApp OTP */}
              {step === 'phone' && (
                <form id="auth-phone-form" onSubmit={(e) => void handleSendOtp(e)} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="auth-phone"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Mobile number (WhatsApp) or Partner Code
                    </label>
                    <input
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
                      className="w-full px-3.5 py-3 rounded-xl text-sm tabular-nums"
                      style={{
                        backgroundColor: 'var(--kk-canvas)',
                        border: '1px solid var(--kk-border)',
                        color: 'var(--kk-ink)',
                      }}
                      placeholder="+91 9XXXXXXXXX or partner code"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading || phone.trim().length < 4}
                    className="w-full py-3.5 px-4 rounded-2xl font-semibold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 transition-all shadow-sm active:scale-[0.98] kk-morph-btn"
                    style={{
                      backgroundColor: 'var(--kk-primary)',
                      color: 'var(--kk-primary-contrast)',
                    }}
                  >
                    <MessageCircle size={18} aria-hidden="true" />
                    <span className="text-sm">
                      {loading ? 'Checking...' : 'Continue with WhatsApp or Code'}
                    </span>
                  </button>

                  <p className="text-[11px] text-center" style={{ color: 'var(--kk-ink-muted)' }}>
                    Residents verify once via WhatsApp · Shopkeepers &amp; riders can sign in directly with their assigned code.
                  </p>

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t" style={{ borderColor: 'var(--kk-border)' }} />
                    <span className="px-2.5 text-[11px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                      or sign in instantly
                    </span>
                    <div className="flex-grow border-t" style={{ borderColor: 'var(--kk-border)' }} />
                  </div>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleGoogleSignIn()}
                    className="w-full py-3 px-4 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 transition-all kk-morph-btn"
                    style={{
                      backgroundColor: 'var(--kk-surface-muted)',
                      border: '1px solid var(--kk-border-strong)',
                      color: 'var(--kk-ink)',
                    }}
                  >
                    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </button>
                </form>
              )}

              {/* STEP 2: Strict 4-digit OTP Entry & Verification */}
              {step === 'otp' && (
                <form id="auth-otp-form" onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-3.5">
                  <div
                    className="p-3 rounded-xl flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <div className="min-w-0">
                      <span className="text-[11px] block" style={{ color: 'var(--kk-ink-muted)' }}>
                        Code sent to WhatsApp
                      </span>
                      <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {phone}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStep('phone');
                        setError(null);
                        setInfoMessage(null);
                      }}
                      className="text-xs font-semibold hover:underline cursor-pointer px-2 py-1"
                      style={{ color: 'var(--kk-primary)' }}
                    >
                      Change
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="auth-otp"
                      className="block text-xs font-medium mb-1.5"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Enter 4-digit verification code
                    </label>
                    <input
                      id="auth-otp"
                      type="text"
                      required
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={4}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                      dir="ltr"
                      placeholder="••••"
                      className="w-full px-3.5 py-3 rounded-xl text-center text-lg tracking-[0.3em] font-bold tabular-nums"
                      style={{
                        backgroundColor: 'var(--kk-canvas)',
                        border: '1px solid var(--kk-border)',
                        color: 'var(--kk-ink)',
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading || otp.length !== 4}
                    className="w-full py-3.5 px-4 rounded-2xl font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-all shadow-sm active:scale-[0.98] kk-morph-btn"
                    style={{
                      backgroundColor: 'var(--kk-primary)',
                      color: 'var(--kk-primary-contrast)',
                    }}
                  >
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span className="text-sm">
                      {loading ? 'Authenticating...' : 'Verify OTP & Sign In'}
                    </span>
                  </button>

                  <div className="flex items-center justify-center pt-1">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleSendOtp()}
                      className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline cursor-pointer disabled:opacity-50"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      <RotateCw size={12} aria-hidden="true" />
                      <span>Resend code via WhatsApp</span>
                    </button>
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
                      id="auth-admin-code"
                      type="password"
                      required
                      autoFocus
                      inputMode="numeric"
                      autoComplete="off"
                      minLength={4}
                      maxLength={12}
                      value={adminCode}
                      onChange={(e) => setAdminCode(e.target.value.replace(/\D/g, ''))}
                      dir="ltr"
                      placeholder="Enter your separate code"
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
                <p className="text-xs font-medium text-center" style={{ color: 'var(--kk-status-red)' }}>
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
              {(step !== 'phone' || switchingAccount) && (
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
