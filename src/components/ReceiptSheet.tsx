import { useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, ImagePlus, Phone, Receipt, ShieldCheck, Smartphone, Star, X } from 'lucide-react';
import { DELIVERY_SLOT_OPTIONS, formatFullFlatLabel } from '../lib/economics';
import { formatINR, pickText } from '../lib/i18n';
import { playClickTick, playSuccessChime } from '../lib/audio';
import { resolveAssetUrl, uploadCompressedImage } from '../lib/imageUpload';
import { useScrollLock } from '../lib/useScrollLock';
import {
  UPI_APPS,
  buildUpiAppIntentUrl,
  isAndroidWebViewRuntime,
  isUpiDoorMode,
  resolveShopUpiId,
  resolveShopUpiName,
} from '../lib/upi';
import type { Language, Order, Shop, UpiAppId } from '../types/schema';

interface ReceiptSheetProps {
  order: Order | null;
  shop?: Shop;
  lang: Language;
  onClose: () => void;
  onConfirmUpi?: (orderId: string, upiApp?: UpiAppId) => Promise<void>;
  onUploadPaymentProof?: (orderId: string, screenshotUrl: string, upiApp?: UpiAppId) => Promise<void>;
  onCancelOrder?: (orderId: string) => Promise<void>;
  onRateOrder: (orderId: string, stars: number, note: string) => Promise<void>;
}

export function ReceiptSheet({
  order,
  shop,
  lang,
  onClose,
  onConfirmUpi,
  onUploadPaymentProof,
  onCancelOrder,
  onRateOrder,
}: ReceiptSheetProps) {
  useScrollLock(Boolean(order));
  const [stars, setStars] = useState(5);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedApp, setSelectedApp] = useState<UpiAppId>(order?.upi_app || 'gpay');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const [previewProof, setPreviewProof] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);

  if (!order) return null;

  const handleProofUpload = async (file?: File) => {
    if (!file || !onUploadPaymentProof) return;
    setUploadingProof(true);
    setProofError(null);
    try {
      const uploadedUrl = await uploadCompressedImage(file, {
        maxDim: 900,
        quality: 0.78,
        folder: 'proofs',
        refId: order.id,
      });
      await onUploadPaymentProof(order.id, uploadedUrl, selectedApp);
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'Unable to upload screenshot.');
    } finally {
      setUploadingProof(false);
    }
  };

  const isCancelledOrRejected = ['auto_rejected', 'rejected', 'cancelled'].includes(order.status);
  const isUpiPaidForRefund =
    isUpiDoorMode(order.door_pay_mode) &&
    (order.payment_status === 'paid' || Boolean(order.payment_screenshot_url));
  const canCancel = !isCancelledOrRejected && order.status !== 'delivered' && Boolean(onCancelOrder);
  const shopPhone = shop?.owner_phone?.trim() || '';
  const shopDialHref = shopPhone ? `tel:${shopPhone.replace(/[^\d+]/g, '')}` : '';
  const slotLabel =
    DELIVERY_SLOT_OPTIONS.find((s) => s.id === (order.delivery_slot || 'now'))?.label || 'Deliver Now';
  const createdLabel = new Date(order.created_at).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const handleSubmitRating = async () => {
    setSaving(true);
    try {
      await onRateOrder(order.id, stars, note);
      playSuccessChime();
      setNote('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Receipt ${order.order_code}`}
    >
      <div
        className="absolute inset-0 backdrop-blur-xs"
        style={{ backgroundColor: 'var(--kk-backdrop)' }}
        onClick={onClose}
      />
      <div
        className="relative z-10 w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl kk-sheet-in"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--kk-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <Receipt size={18} style={{ color: 'var(--kk-primary)' }} />
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                Saved Receipt · {order.order_code}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                {createdLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
          {/* Shop & Address */}
          <div
            className="p-3.5 rounded-2xl space-y-1.5"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <p className="font-bold text-sm" style={{ color: 'var(--kk-ink)' }}>
                  {shop ? pickText(shop.name_i18n, lang) : 'Kollur Kart Partner'}
                </p>
                <p style={{ color: 'var(--kk-ink-muted)' }}>
                  C{order.complex_id} · {order.block_tower} · {formatFullFlatLabel(order.flat_no)}
                </p>
              </div>
              {shopDialHref && (
                <a
                  href={shopDialHref}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold shrink-0"
                  style={{
                    backgroundColor: 'var(--kk-primary-soft)',
                    color: 'var(--kk-primary)',
                  }}
                >
                  <Phone size={12} aria-hidden="true" />
                  <span>Call Shop</span>
                </a>
              )}
            </div>
            <p style={{ color: 'var(--kk-ink-muted)' }}>
              Slot: <strong>{slotLabel}</strong>
            </p>
            {order.delivery_instructions && order.delivery_instructions.length > 0 && (
              <p style={{ color: 'var(--kk-ink-muted)' }}>
                Instructions: {order.delivery_instructions.join(', ')}
              </p>
            )}
            {order.delivery_note && (
              <p style={{ color: 'var(--kk-ink-muted)' }}>Note: {order.delivery_note}</p>
            )}
          </div>

          {isCancelledOrRejected && (
            <div
              className="p-3.5 rounded-2xl space-y-2.5"
              style={{
                backgroundColor: 'var(--kk-status-red-soft)',
                color: 'var(--kk-status-red)',
                border: '1px solid rgba(185, 28, 28, 0.2)',
              }}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                <p className="font-semibold leading-relaxed">
                  {isUpiPaidForRefund
                    ? `Order cancelled. Refund will be done in 24 hrs${shopPhone ? `, or contact ${shopPhone}.` : '.'}`
                    : `Order cancelled. No online payment was charged${shopPhone ? `. Contact ${shopPhone} for help.` : '.'}`}
                </p>
              </div>
              {shopDialHref && (
                <a
                  href={shopDialHref}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    color: 'var(--kk-status-red)',
                    border: '1px solid var(--kk-status-red)',
                  }}
                >
                  <Phone size={13} aria-hidden="true" />
                  <span>Call Shopkeeper · <span dir="ltr">{shopPhone}</span></span>
                </a>
              )}
            </div>
          )}

          {/* 4-digit Handover PIN */}
          {!isCancelledOrRejected && order.delivery_pin && (
            <div
              className="p-3.5 rounded-2xl flex items-center justify-between"
              style={{
                backgroundColor: 'var(--kk-primary-soft)',
                border: '1px solid var(--kk-primary)',
              }}
            >
              <div className="flex items-center gap-2" style={{ color: 'var(--kk-primary)' }}>
                <ShieldCheck size={16} />
                <span className="font-semibold">Delivery Handover PIN</span>
              </div>
              <span
                dir="ltr"
                className="font-mono text-lg font-extrabold tracking-widest"
                style={{ color: 'var(--kk-primary)' }}
              >
                {order.delivery_pin}
              </span>
            </div>
          )}

          {/* Direct Shop UPI Payment Action Card */}
          {!isCancelledOrRejected && isUpiDoorMode(order.door_pay_mode) && (
            order.payment_status === 'paid' ? (
              <div
                className="p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-2 font-semibold"
                style={{
                  backgroundColor: 'var(--kk-status-green-soft)',
                  color: 'var(--kk-status-green)',
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Check size={15} />
                  <span>Paid via UPI ({(order.upi_app || 'UPI').toUpperCase()})</span>
                </span>
                <div className="flex items-center gap-2">
                  {order.payment_screenshot_url && (
                    <button
                      type="button"
                      onClick={() => setPreviewProof(true)}
                      className="underline cursor-pointer text-[11px]"
                    >
                      View Screenshot
                    </button>
                  )}
                  {order.payment_ref && (
                    <span dir="ltr" className="font-mono text-[11px]">
                      {order.payment_ref}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              (() => {
                const shopUpiId = resolveShopUpiId(shop);
                const shopUpiName = resolveShopUpiName(shop);
                const { primaryUrl, appMeta } = buildUpiAppIntentUrl({
                  appId: selectedApp,
                  upiId: shopUpiId,
                  payeeName: shopUpiName,
                  amountInr: order.total_inr,
                  note: `Order ${order.order_code}`,
                  txnRef: order.order_code,
                  isAndroid: typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || ''),
                  isWebView: isAndroidWebViewRuntime(),
                });
                return (
                  <div
                    className="p-3.5 rounded-2xl space-y-2.5"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: 'var(--kk-ink)' }}>
                        <Smartphone size={14} style={{ color: 'var(--kk-primary)' }} />
                        <span>Pay {formatINR(order.total_inr)} directly via UPI</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          playClickTick();
                          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                            void navigator.clipboard.writeText(shopUpiId).catch(() => {});
                          }
                          setCopiedUpi(true);
                          window.setTimeout(() => setCopiedUpi(false), 1800);
                        }}
                        className="inline-flex items-center gap-1 font-mono text-[11px] cursor-pointer hover:underline shrink-0"
                        style={{ color: 'var(--kk-teal)' }}
                      >
                        <span dir="ltr">{copiedUpi ? 'Copied!' : shopUpiId}</span>
                        {copiedUpi ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {UPI_APPS.map((app) => {
                        const chosen = selectedApp === app.id;
                        return (
                          <button
                            key={app.id}
                            type="button"
                            onClick={() => {
                              playClickTick();
                              setSelectedApp(app.id);
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                            style={{
                              backgroundColor: chosen ? 'var(--kk-surface)' : 'var(--kk-surface-muted)',
                              color: chosen ? app.accentColor : 'var(--kk-ink-muted)',
                              border: `1px solid ${chosen ? app.accentColor : 'var(--kk-border)'}`,
                            }}
                          >
                            {app.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={primaryUrl}
                        className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl font-bold inline-flex items-center justify-center gap-1.5"
                        style={{ backgroundColor: appMeta.accentColor, color: '#FFFFFF' }}
                      >
                        <span>Open {appMeta.label}</span>
                        <ExternalLink size={13} />
                      </a>
                      <span className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                        Verified by shop or webhook
                      </span>
                    </div>
                    {onUploadPaymentProof && (
                      <div
                        className="pt-2.5 mt-1 space-y-2"
                        style={{ borderTop: '1px solid var(--kk-border)' }}
                      >
                        {order.payment_screenshot_url ? (
                          <div className="flex items-center justify-between gap-2.5">
                            <button
                              type="button"
                              onClick={() => setPreviewProof(true)}
                              className="flex items-center gap-2.5 text-start cursor-pointer min-w-0"
                            >
                              <img
                                src={resolveAssetUrl(order.payment_screenshot_url)}
                                alt="Uploaded UPI payment screenshot"
                                loading="lazy"
                                decoding="async"
                                className="w-11 h-11 rounded-lg object-cover shrink-0"
                                style={{ border: '1px solid var(--kk-status-green)' }}
                              />
                              <span className="text-[11px] leading-snug">
                                <strong className="block" style={{ color: 'var(--kk-status-green)' }}>
                                  Screenshot saved ✓
                                </strong>
                                <span style={{ color: 'var(--kk-ink-muted)' }}>
                                  Tap to view full image
                                </span>
                              </span>
                            </button>
                            <label
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
                              style={{
                                backgroundColor: 'var(--kk-surface)',
                                color: 'var(--kk-primary)',
                                border: '1px solid var(--kk-border-strong)',
                              }}
                            >
                              <span>{uploadingProof ? 'Saving...' : 'Replace'}</span>
                              <input
                                type="file"
                                accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                                className="sr-only"
                                onChange={(e) => {
                                  const input = e.currentTarget;
                                  const file = input.files?.[0];
                                  void handleProofUpload(file).finally(() => {
                                    input.value = '';
                                  });
                                }}
                              />
                            </label>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                              Upload payment screenshot after paying.
                            </span>
                            <label
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
                              style={{
                                backgroundColor: 'var(--kk-surface)',
                                color: 'var(--kk-primary)',
                                border: '1px solid var(--kk-primary)',
                              }}
                            >
                              <ImagePlus size={13} />
                              <span>{uploadingProof ? 'Uploading...' : 'Upload Screenshot'}</span>
                              <input
                                type="file"
                                accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                                className="sr-only"
                                onChange={(e) => {
                                  const input = e.currentTarget;
                                  const file = input.files?.[0];
                                  void handleProofUpload(file).finally(() => {
                                    input.value = '';
                                  });
                                }}
                              />
                            </label>
                          </div>
                        )}
                        {proofError && (
                          <p className="text-[11px]" style={{ color: 'var(--kk-status-red)' }}>
                            {proofError}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            )
          )}

          {/* Items */}
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wide text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
              Items
            </p>
            {order.items.map((item) => (
              <div
                key={item.id}
                className={`flex justify-between gap-2 ${item.status === 'auto_dropped_oos' ? 'line-through opacity-55' : ''}`}
                style={{ color: 'var(--kk-ink)' }}
              >
                <span>
                  {item.qty}× {item.title_snapshot} ({item.unit_label})
                  {item.status === 'auto_dropped_oos' ? ' · OOS' : ''}
                </span>
                <span dir="ltr" className="tabular-nums font-medium">
                  {formatINR(item.unit_price_inr * item.qty)}
                </span>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="pt-3 space-y-1.5" style={{ borderTop: '1px solid var(--kk-border)' }}>
            <div className="flex justify-between" style={{ color: 'var(--kk-ink-muted)' }}>
              <span>Subtotal</span>
              <span dir="ltr" className="tabular-nums">{formatINR(order.subtotal_inr)}</span>
            </div>
            <div className="flex justify-between" style={{ color: 'var(--kk-ink-muted)' }}>
              <span>Delivery fee</span>
              <span dir="ltr" className="tabular-nums">
                {order.delivery_fee_inr === 0 ? 'FREE' : formatINR(order.delivery_fee_inr)}
              </span>
            </div>
            {(order.surge_fee_inr || 0) > 0 && (
              <div className="flex justify-between" style={{ color: 'var(--kk-status-amber)' }}>
                <span>Rain / busy hour fee</span>
                <span dir="ltr" className="tabular-nums">+{formatINR(order.surge_fee_inr || 0)}</span>
              </div>
            )}
            {(order.discount_inr || 0) > 0 && (
              <div className="flex justify-between" style={{ color: 'var(--kk-status-green)' }}>
                <span>Coupon {order.coupon_code ? `(${order.coupon_code})` : ''}</span>
                <span dir="ltr" className="tabular-nums">-{formatINR(order.discount_inr || 0)}</span>
              </div>
            )}
            <div
              className="pt-2 flex justify-between text-sm font-bold"
              style={{ borderTop: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            >
              <span>
                Total (
                {!isUpiDoorMode(order.door_pay_mode)
                  ? 'Cash'
                  : order.payment_status === 'paid'
                    ? 'Paid via UPI'
                    : 'UPI Online'}
                )
              </span>
              <span dir="ltr" className="tabular-nums">{formatINR(order.total_inr)}</span>
            </div>
          </div>

          {/* Rating Section */}
          {order.status === 'delivered' && (
            <div
              className="p-3.5 rounded-2xl space-y-2.5"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
            >
              {order.rating ? (
                <div className="space-y-1">
                  <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                    Your rating
                  </p>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        size={16}
                        fill={n <= order.rating!.stars ? '#D97706' : 'none'}
                        color={n <= order.rating!.stars ? '#D97706' : 'var(--kk-border)'}
                      />
                    ))}
                  </div>
                  {order.rating.note && (
                    <p style={{ color: 'var(--kk-ink-muted)' }}>{order.rating.note}</p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                    Rate this delivery
                  </p>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setStars(n);
                        }}
                        aria-label={`Rate ${n} stars`}
                        className="cursor-pointer p-1"
                      >
                        <Star
                          size={22}
                          fill={n <= stars ? '#D97706' : 'none'}
                          color={n <= stars ? '#D97706' : 'var(--kk-ink-subtle)'}
                        />
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional feedback for shop & rider"
                    className="w-full px-3 py-2 rounded-xl text-xs"
                    style={{
                      backgroundColor: 'var(--kk-surface)',
                      border: '1px solid var(--kk-border)',
                      color: 'var(--kk-ink)',
                    }}
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSubmitRating}
                    className="w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                  >
                    {saving ? 'Saving...' : 'Submit rating'}
                  </button>
                </div>
              )}
            </div>
          )}
          {/* Customer Cancel Order Button (available anytime before delivery) */}
          {canCancel && onCancelOrder && (
            <div className="pt-2">
              {confirmCancel ? (
                <div
                  className="p-3 rounded-2xl flex flex-wrap items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--kk-status-red-soft)',
                    border: '1px solid rgba(185, 28, 28, 0.2)',
                  }}
                >
                  <span className="text-xs font-semibold" style={{ color: 'var(--kk-status-red)' }}>
                    Cancel this order?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={async () => {
                        playClickTick();
                        setCancelling(true);
                        try {
                          await onCancelOrder(order.id);
                          setConfirmCancel(false);
                        } finally {
                          setCancelling(false);
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--kk-status-red)', color: '#FFFFFF' }}
                    >
                      {cancelling ? 'Cancelling...' : 'Yes, Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCancel(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-surface)', color: 'var(--kk-ink)' }}
                    >
                      Keep Order
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setConfirmCancel(true);
                  }}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--kk-status-red-soft)',
                    color: 'var(--kk-status-red)',
                    border: '1px solid rgba(185, 28, 28, 0.2)',
                  }}
                >
                  <X size={14} aria-hidden="true" />
                  <span>Cancel Order</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {previewProof && order.payment_screenshot_url && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Payment screenshot preview"
          onClick={() => setPreviewProof(false)}
        >
          <div className="absolute inset-0 bg-black/75" />
          <div
            className="relative z-10 max-w-sm w-full rounded-2xl overflow-hidden p-3 space-y-2"
            style={{ backgroundColor: 'var(--kk-surface)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
                Saved Payment Screenshot
              </span>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setPreviewProof(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
              >
                <X size={14} />
              </button>
            </div>
            <img
              src={resolveAssetUrl(order.payment_screenshot_url)}
              alt="UPI payment screenshot full preview"
              className="w-full max-h-[70vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
