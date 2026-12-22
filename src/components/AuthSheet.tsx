import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, LogOut, MapPin, MessageCircle, Mic, ShieldCheck, UserCheck, X } from 'lucide-react';
import { IMAGES } from '../data/seed';
import { claimInitialAdminCode, loginWithWhatsApp, setAuthToken, verifyOtpLogin } from '../lib/api';
import { playClickTick } from '../lib/audio';
import type { Dictionary } from '../lib/i18n';
import {
  readMobilePermissions,
  requestAllMobilePermissions,
  type MobilePermissionsState,
} from '../lib/permissions';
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
    profile?: SavedUserProfile | null;
  }) => void;
  onSignOut: () => void;
  onClose: () => void;
}

type AuthStep = 'otp' | 'admin_code' | 'admin_setup';

/**
 * Clean resident Phone + OTP sign-in & Saved Account view.
 * Once verified on a device, stays signed in and saves address/preferences so
 * the user does not have to log in again and again.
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
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [step, setStep] = useState<AuthStep>('otp');
  const [phone, setPhone] = useState(currentPhone || '');
  const [otp, setOtp] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showManualOtp, setShowManualOtp] = useState(false);
  const [perms, setPerms] = useState<MobilePermissionsState | null>(null);
  const [requestingPerms, setRequestingPerms] = useState(false);

  const showingSavedAccount = Boolean(currentPhone) && !switchingAccount && step === 'otp';

  const handleWhatsAppInstantLogin = async () => {
    playClickTick();
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await loginWithWhatsApp(phone);

      // Open WhatsApp deep-link or notification if present
      if (res.whatsapp_url) {
        try {
          window.open(res.whatsapp_url, '_blank');
        } catch {
          // Ignore window.open error in mobile WebView
        }
      }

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
        profile: res.profile ?? null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in via WhatsApp.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!showingSavedAccount) return;
    let active = true;
    void readMobilePermissions().then((state) => {
      if (active) setPerms(state);
    });
    return () => {
      active = false;
    };
  }, [showingSavedAccount]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    playClickTick();
    setLoading(true);
    setError(null);
    try {
      if (step === 'admin_setup') {
        const res = await claimInitialAdminCode(phone, otp, newAdminCode, confirmAdminCode);
        setAuthToken(res.token);
        onAuthenticated({
          phone_e164: res.phone_e164,
          role: res.role,
          shop_id: res.shop_id,
          rider_id: res.rider_id,
          label: res.label,
          token: res.token,
          profile: res.profile ?? null,
        });
        onClose();
        return;
      }

      const res = await verifyOtpLogin(phone, otp, step === 'admin_code' ? adminCode : undefined);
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
        profile: res.profile ?? null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify code.');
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
                  : step === 'otp'
                    ? `${dict.signIn} · ${dict.brand}`
                    : step === 'admin_setup'
                      ? 'Set Private Owner Code'
                      : 'Enter Owner Code'}
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
                {showingSavedAccount
                  ? 'You are signed in on this device and your details stay saved automatically.'
                  : step === 'otp'
                    ? 'Sign in with your mobile number to order inside Kollur Double Bedroom (Complex 1–3).'
                    : step === 'admin_setup'
                      ? 'Choose a separate 4–12 digit code to protect your owner dashboard and approvals.'
                      : 'Confirm your private owner code to unlock shop and staff approvals.'}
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
              {perms && (
                <div
                  className="pt-2.5 mt-2 border-t flex items-center justify-between gap-2"
                  style={{ borderColor: 'var(--kk-border)' }}
                >
                  <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                    <Mic size={12} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                    <span>
                      Location ({perms.location}) · Mic ({perms.microphone})
                    </span>
                  </div>
                  {(perms.location !== 'granted' || perms.microphone !== 'granted' || perms.notifications === 'prompt') && (
                    <button
                      type="button"
                      disabled={requestingPerms}
                      onClick={async () => {
                        playClickTick();
                        setRequestingPerms(true);
                        try {
                          const next = await requestAllMobilePermissions();
                          setPerms(next);
                        } finally {
                          setRequestingPerms(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--kk-primary-soft)',
                        color: 'var(--kk-primary)',
                      }}
                    >
                      {requestingPerms ? 'Allowing...' : 'Allow Permissions'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <form id="auth-sheet-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {step === 'otp' && (
              <>
                <div>
                  <label
                    htmlFor="auth-phone"
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: 'var(--kk-ink-muted)' }}
                  >
                    Mobile number (WhatsApp)
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    dir="ltr"
                    autoComplete="tel"
                    className="w-full px-3.5 py-3 rounded-xl text-sm tabular-nums"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: '1px solid var(--kk-border)',
                      color: 'var(--kk-ink)',
                    }}
                    placeholder="+91 9XXXXXXXXX"
                  />
                </div>

                {/* Primary WhatsApp Instant Login Action (Sends OTP & Auto-Logs in without confirmation) */}
                <button
                  type="button"
                  onClick={() => void handleWhatsAppInstantLogin()}
                  disabled={loading}
                  className="w-full py-3.5 px-4 rounded-2xl font-semibold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 transition-all shadow-sm active:scale-[0.98] kk-morph-btn"
                  style={{
                    backgroundColor: '#1E6B47',
                    color: '#F5EFE6',
                  }}
                >
                  <MessageCircle size={18} aria-hidden="true" />
                  <span className="text-sm">
                    {loading ? 'Sending OTP & Logging In...' : 'Send OTP on WhatsApp & Instant Login'}
                  </span>
                </button>

                <p className="text-[11px] text-center" style={{ color: 'var(--kk-ink-muted)' }}>
                  ⚡ Dispatches OTP to WhatsApp and logs you in immediately without confirming code.
                </p>

                {/* Manual 4-Digit Code Option (Collapsible) */}
                <div className="pt-2 border-t" style={{ borderColor: 'var(--kk-border)' }}>
                  {!showManualOtp ? (
                    <button
                      type="button"
                      onClick={() => setShowManualOtp(true)}
                      className="w-full py-1 text-center text-xs font-semibold hover:underline cursor-pointer"
                      style={{ color: 'var(--kk-ink-muted)' }}
                    >
                      Or enter 4-digit code manually
                    </button>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label
                          htmlFor="auth-otp"
                          className="block text-xs font-medium mb-1.5"
                          style={{ color: 'var(--kk-ink-muted)' }}
                        >
                          4-digit verification code
                        </label>
                        <input
                          id="auth-otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={4}
                          value={otp}
                          onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                          dir="ltr"
                          placeholder="••••"
                          className="w-full px-3.5 py-3 rounded-xl text-sm tracking-widest tabular-nums"
                          style={{
                            backgroundColor: 'var(--kk-canvas)',
                            border: '1px solid var(--kk-border)',
                            color: 'var(--kk-ink)',
                          }}
                        />
                      </div>
                      <button
                        form="auth-sheet-form"
                        type="submit"
                        disabled={loading || otp.length !== 4}
                        className="w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 kk-morph-btn"
                        style={{
                          backgroundColor: 'var(--kk-primary-soft)',
                          color: 'var(--kk-primary)',
                        }}
                      >
                        Verify 4-Digit Code Manually
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {step === 'admin_code' && (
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
            )}

            {step === 'admin_setup' && (
              <>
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
              </>
            )}

            {error && (
              <p className="text-xs font-medium" style={{ color: 'var(--kk-status-red)' }}>
                {error}
              </p>
            )}
          </form>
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
                    setPhone('');
                    setOtp('');
                    setError(null);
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
              {step !== 'otp' && (
                <button
                  form="auth-sheet-form"
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 kk-morph-btn"
                  style={{
                    backgroundColor: 'var(--kk-primary)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  <KeyRound size={16} aria-hidden="true" />
                  <span>
                    {loading
                      ? 'Verifying...'
                      : step === 'admin_setup'
                        ? 'Save Code & Open Owner Panel'
                        : 'Confirm Owner Access'}
                  </span>
                </button>
              )}

              {(step !== 'otp' || switchingAccount) && (
                <button
                  type="button"
                  onClick={() => {
                    setStep('otp');
                    setSwitchingAccount(false);
                    if (currentPhone) setPhone(currentPhone);
                    setError(null);
                    setAdminCode('');
                  }}
                  className="w-full py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-1.5 rounded-xl cursor-pointer kk-morph-btn"
                  style={{
                    backgroundColor: 'var(--kk-surface-muted)',
                    color: 'var(--kk-ink-muted)',
                  }}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>{switchingAccount ? 'Back to saved account' : 'Use a different number'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
