import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  ImagePlus,
  MapPin,
  Milk,
  Phone,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Star,
  X,
} from 'lucide-react';
import stickerDone from '../assets/images/sticker_stage_done.png';
import { LEGAL_DOCS, type LegalDoc } from '../data/legalDocs';
import { IMAGES } from '../data/seed';
import { DELIVERY_SLOT_OPTIONS, formatCountdown, getSlaRemainingSeconds } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { resolveAssetUrl, uploadCompressedImage } from '../lib/imageUpload';
import { normalizeMilkSubscriptionRecord } from '../lib/subscriptions';
import { useScrollLock } from '../lib/useScrollLock';
import {
  UPI_APPS,
  buildUpiAppIntentUrl,
  isAndroidWebViewRuntime,
  isUpiDoorMode,
  resolveShopUpiId,
  resolveShopUpiName,
} from '../lib/upi';
import { computeContinuousOrderProgress, formatDeliveredTimestamp } from '../lib/orderProgress';
import { CandyKollurLiveMap } from './CandyKollurLiveMap';
import { MorphingOrderProgress } from './MorphingOrderProgress';
import { ThemeMorphToggle } from './ThemeMorphToggle';
import type {
  Language,
  MilkSubscription,
  Order,
  RiderLocation,
  RiderProfile,
  Shop,
  UpiAppId,
} from '../types/schema';

interface OrderTrackerProps {
  orders: Order[];
  shops: Shop[];
  riders?: RiderProfile[];
  milkSubscriptions?: MilkSubscription[];
  advancePctFallback?: number;
  lang: Language;
  dict: Dictionary;
  themeMode?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onReorderOtherShop: (order: Order) => void;
  onOpenReceipt: (order: Order) => void;
  onConfirmUpi?: (orderId: string, upiApp?: UpiAppId) => Promise<void>;
  onUploadPaymentProof?: (orderId: string, screenshotUrl: string, upiApp?: UpiAppId) => Promise<void>;
  onCancelOrder?: (orderId: string) => Promise<void>;
  onToggleMilkSubscription?: (id: string, status: 'active' | 'paused') => Promise<void>;
  onBrowseHome?: () => void;
  focusMapOrderId?: string | null;
  onConsumeFocusMapOrder?: () => void;
}

/**
 * Dedicated full-page Live Order Tracker with 3-minute acceptance SLA countdown.
 * Strictly omits any family-share receipt card.
 */
export function OrderTracker({
  orders,
  shops,
  riders = [],
  milkSubscriptions = [],
  advancePctFallback,
  lang,
  dict,
  themeMode,
  onToggleTheme,
  onReorderOtherShop,
  onOpenReceipt,
  onConfirmUpi,
  onUploadPaymentProof,
  onCancelOrder,
  onToggleMilkSubscription,
  onBrowseHome,
  focusMapOrderId = null,
  onConsumeFocusMapOrder,
}: OrderTrackerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedApps, setSelectedApps] = useState<Record<string, UpiAppId>>({});
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [uploadingProofId, setUploadingProofId] = useState<string | null>(null);
  const [proofError, setProofError] = useState<Record<string, string>>({});
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null);
  const [copiedUpiOrderId, setCopiedUpiOrderId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(10);
  const [expandedDeliveredIds, setExpandedDeliveredIds] = useState<Record<string, boolean>>({});
  const [activeLegalDocId, setActiveLegalDocId] = useState<LegalDoc['id'] | null>(null);
  const activeLegalDoc = activeLegalDocId
    ? LEGAL_DOCS.find((doc) => doc.id === activeLegalDocId) ?? null
    : null;
  useScrollLock(Boolean(previewProofUrl) || Boolean(activeLegalDoc));
  const [expandedMapOrderId, setExpandedMapOrderId] = useState<string | null>(null);
  const autoOpenedMapRef = useRef(false);
  const isAndroidDevice =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-open live candy map when arriving via floating order progress bar
  useEffect(() => {
    if (!focusMapOrderId) return;
    const match = orders.find((o) => o.id === focusMapOrderId);
    if (
      match &&
      ['accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(match.status)
    ) {
      setExpandedMapOrderId(match.id);
      autoOpenedMapRef.current = true;
      window.setTimeout(() => {
        const el = document.querySelector(`[data-order-id="${match.id}"]`);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 120);
    }
    onConsumeFocusMapOrder?.();
  }, [focusMapOrderId, orders, onConsumeFocusMapOrder]);

  // Open the active out-for-delivery candy map once on initial Orders visit
  useEffect(() => {
    if (autoOpenedMapRef.current || focusMapOrderId) return;
    const liveDelivery = orders.find((o) => o.status === 'out_for_delivery');
    if (liveDelivery) {
      setExpandedMapOrderId(liveDelivery.id);
      autoOpenedMapRef.current = true;
    }
  }, [orders, focusMapOrderId]);

  const handleProofFileChange = async (orderId: string, appId: UpiAppId, file?: File) => {
    if (!file || !onUploadPaymentProof) return;
    setUploadingProofId(orderId);
    setProofError((prev) => ({ ...prev, [orderId]: '' }));
    try {
      const uploadedUrl = await uploadCompressedImage(file, {
        maxDim: 720,
        minDim: 540,
        quality: 0.72,
        targetMaxBytes: 65 * 1024,
        enhance: false,
        folder: 'proofs',
        refId: orderId,
      });
      await onUploadPaymentProof(orderId, uploadedUrl, appId);
    } catch (err) {
      setProofError((prev) => ({
        ...prev,
        [orderId]: err instanceof Error ? err.message : 'Unable to upload screenshot.',
      }));
    } finally {
      setUploadingProofId(null);
    }
  };

  const handleCopyUpi = (orderId: string, upiId: string) => {
    playClickTick();
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(upiId).catch(() => {});
    }
    setCopiedUpiOrderId(orderId);
    window.setTimeout(() => {
      setCopiedUpiOrderId((curr) => (curr === orderId ? null : curr));
    }, 1800);
  };

  const visibleOrders = orders.slice(0, visibleLimit);
  const hasMoreOrders = orders.length > visibleLimit;
  const normalizedMilkSubs = milkSubscriptions.map((sub) =>
    normalizeMilkSubscriptionRecord(sub, advancePctFallback)
  );

  return (
    <section
      id="orders-section"
      data-coach="tracker"
      className="kk-page-enter space-y-6"
      aria-label={dict.orderTrackerTitle}
    >
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate" style={{ color: 'var(--kk-ink)' }}>
          {dict.orderTrackerTitle}
        </h1>
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-xs tabular-nums whitespace-nowrap" style={{ color: 'var(--kk-ink-subtle)' }}>
            <span dir="ltr">{visibleOrders.length}</span> {visibleOrders.length === 1 ? 'order' : 'orders'}
          </span>
          {themeMode && onToggleTheme && (
            <ThemeMorphToggle mode={themeMode} onToggle={onToggleTheme} />
          )}
        </div>
      </div>

      {visibleOrders.length === 0 && normalizedMilkSubs.length === 0 ? (
        <div
          className="p-8 sm:p-10 rounded-3xl text-center space-y-4 kk-glass-card"
          style={{
            color: 'var(--kk-ink-muted)',
          }}
        >
          <div className="flex justify-center">
            <div className="kk-sticker-plate">
              <img
                src={resolveAssetUrl(IMAGES.artEmptyOrders)}
                alt="Cute kitten peeking out of a fresh grocery bag"
                className="h-32 w-auto object-contain kk-sticker"
              />
            </div>
          </div>
          <p className="text-sm font-medium max-w-sm mx-auto">{dict.emptyCartBody}</p>
          {onBrowseHome && (
            <button
              type="button"
              onClick={onBrowseHome}
              className="px-6 py-2.5 text-sm font-semibold cursor-pointer kk-morph-btn"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              Browse fresh items
            </button>
          )}
        </div>
      ) : (
        <>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleOrders.map((order) => {
            const shop = shops.find((s) => s.id === order.shop_id);
            const remainingSec = getSlaRemainingSeconds(order.accept_deadline_at, nowMs);
            const isAutoRejected = ['auto_rejected', 'rejected', 'cancelled'].includes(order.status);
            const isDelivered = order.status === 'delivered';
            const isUpiPaidForRefund =
              isUpiDoorMode(order.door_pay_mode) &&
              (order.payment_status === 'paid' || Boolean(order.payment_screenshot_url));
            const canCancel = !isAutoRejected && !isDelivered && Boolean(onCancelOrder);
            const shopPhone = shop?.owner_phone?.trim() || '';
            const shopDialHref = shopPhone ? `tel:${shopPhone.replace(/[^\d+]/g, '')}` : '';
            const assignedRider = riders.find((r) => r.id === order.rider_id);
            const fallbackRiderLoc: RiderLocation | null =
              typeof assignedRider?.last_lat === 'number' && typeof assignedRider?.last_lng === 'number'
                ? {
                    lat: assignedRider.last_lat,
                    lng: assignedRider.last_lng,
                    updated_at: assignedRider.last_location_at || new Date().toISOString(),
                  }
                : null;
            const liveRiderLoc = order.rider_location || fallbackRiderLoc;
            const continuousProgress = computeContinuousOrderProgress({
              order,
              shop,
              riderLocation: liveRiderLoc,
              nowMs,
            });
            const shopTitle = shop ? pickText(shop.name_i18n, lang) : 'Shop';
            const totalItemsCount = order.items.reduce((sum, item) => sum + item.qty, 0);
            const deliveredIso =
              order.events?.find((e) => e.status === 'delivered')?.created_at ?? order.created_at;
            const deliveredTimeText = formatDeliveredTimestamp(deliveredIso, nowMs);
            const isDeliveredExpanded = Boolean(expandedDeliveredIds[order.id]);

            if (isDelivered && !isDeliveredExpanded) {
              return (
                <article
                  key={order.id}
                  data-order-id={order.id}
                  data-testid="delivered-order-compact"
                  className="rounded-2xl kk-glass-card overflow-hidden transition-transform"
                >
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      setExpandedDeliveredIds((prev) => ({ ...prev, [order.id]: true }));
                    }}
                    aria-expanded="false"
                    className="w-full px-4 py-3.5 flex items-center gap-3 text-start cursor-pointer"
                  >
                    <img
                      src={stickerDone}
                      alt="Delivered"
                      width={34}
                      height={34}
                      draggable={false}
                      className="w-[34px] h-[34px] object-contain shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                        {shopTitle}
                      </p>
                      <p className="text-[11px] truncate tabular-nums mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                        Delivered {deliveredTimeText !== 'Delivered' ? deliveredTimeText : ''}
                        {deliveredTimeText !== 'Delivered' ? ' · ' : ' '}
                        {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span dir="ltr" className="text-sm font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {formatINR(order.total_inr)}
                      </span>
                      <ChevronDown size={16} style={{ color: 'var(--kk-ink-subtle)' }} aria-hidden="true" />
                    </div>
                  </button>
                </article>
              );
            }

            return (
              <article
                key={order.id}
                data-order-id={order.id}
                data-testid={isDelivered ? 'delivered-order-expanded' : 'active-order-card'}
                className="p-5 rounded-3xl flex flex-col gap-4 kk-glass-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate" style={{ color: 'var(--kk-ink-muted)' }}>
                      {shopTitle}
                    </p>
                    <h3
                      className="text-base font-semibold mt-0.5 flex items-center gap-2"
                      style={{
                        color: isAutoRejected
                          ? 'var(--kk-status-red)'
                          : isDelivered
                            ? 'var(--kk-status-green)'
                            : order.status === 'placed'
                              ? 'var(--kk-status-amber)'
                              : 'var(--kk-primary)',
                      }}
                    >
                      {isAutoRejected ? (
                        <AlertTriangle size={16} aria-hidden="true" />
                      ) : isDelivered ? (
                        <CheckCircle2 size={16} aria-hidden="true" />
                      ) : (
                        <Clock size={16} aria-hidden="true" />
                      )}
                      <span>{dict.statusLabels[order.status]}</span>
                      {order.status === 'placed' && (
                        <span
                          dir="ltr"
                          className="font-mono text-sm tabular-nums"
                          style={{ color: 'var(--kk-status-amber)' }}
                        >
                          {formatCountdown(remainingSec)}
                        </span>
                      )}
                    </h3>
                  </div>

                  <div className="flex items-start gap-2 shrink-0">
                    <div className="text-end">
                      <div
                        dir="ltr"
                        className="text-base font-semibold tabular-nums"
                        style={{ color: 'var(--kk-ink)' }}
                      >
                        {formatINR(order.total_inr)}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                        {!isUpiDoorMode(order.door_pay_mode) ? (
                          <span dir="ltr">Cash · {formatINR(order.booked_note_inr ?? order.total_inr)}</span>
                        ) : order.payment_status === 'paid' ? (
                          <span className="font-semibold" style={{ color: 'var(--kk-status-green)' }}>
                            Paid via UPI ✓
                          </span>
                        ) : (
                          <span style={{ color: 'var(--kk-accent)' }}>UPI Pending</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onOpenReceipt(order);
                      }}
                      aria-label="View receipt"
                      title="View receipt"
                      data-testid="order-receipt-icon-btn"
                      className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer transition-transform active:scale-90"
                      style={{
                        backgroundColor: 'var(--kk-surface-muted)',
                        color: 'var(--kk-ink-muted)',
                        border: '1px solid var(--kk-border)',
                      }}
                    >
                      <Receipt size={15} aria-hidden="true" />
                    </button>
                    {isDelivered && (
                      <button
                        type="button"
                        aria-label="Collapse order details"
                        onClick={() => {
                          playClickTick();
                          setExpandedDeliveredIds((prev) => ({ ...prev, [order.id]: false }));
                        }}
                        className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer"
                        style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink-subtle)' }}
                      >
                        <ChevronDown size={15} className="rotate-180" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Continuous Shape-Morphing Animated Progress Bar */}
                {!isAutoRejected && continuousProgress ? (
                  <div className="pt-1 pb-0.5">
                    <MorphingOrderProgress
                      progress={continuousProgress}
                      riderName={assignedRider?.name || null}
                    />
                  </div>
                ) : (
                  <div
                    className="p-3.5 rounded-xl space-y-2.5"
                    style={{
                      backgroundColor: 'var(--kk-status-red-soft)',
                      color: 'var(--kk-status-red)',
                      border: '1px solid rgba(185, 28, 28, 0.2)',
                    }}
                  >
                    <p className="text-xs font-semibold leading-relaxed">
                      {order.status === 'auto_rejected' ? `${dict.autoRejectedNote} ` : ''}
                      {isUpiPaidForRefund
                        ? `Refund will be done in 24 hrs${shopPhone ? `, or contact ${shopPhone}.` : '.'}`
                        : `Order cancelled. No online payment was charged${shopPhone ? `. Contact ${shopPhone} for help.` : '.'}`}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {shopDialHref && (
                        <a
                          href={shopDialHref}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0"
                          style={{
                            backgroundColor: 'var(--kk-surface)',
                            color: 'var(--kk-status-red)',
                            border: '1px solid var(--kk-status-red)',
                          }}
                        >
                          <Phone size={13} aria-hidden="true" />
                          <span>Call Shop · <span dir="ltr">{shopPhone}</span></span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onReorderOtherShop(order)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                        style={{
                          backgroundColor: 'var(--kk-primary)',
                          color: 'var(--kk-primary-contrast)',
                        }}
                      >
                        <RefreshCw size={13} aria-hidden="true" />
                        <span>{dict.reorderOtherShop}</span>
                      </button>
                    </div>
                  </div>
                )}

                {order.rider_no_change_qr_requested && order.status === 'out_for_delivery' && (
                  <div
                    className="p-2.5 rounded-xl text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--kk-status-amber-soft)',
                      color: 'var(--kk-accent-ink)',
                    }}
                  >
                    Rider requested Shop UPI payment at door (no change available).
                  </div>
                )}

                {/* Direct Shop UPI Payment Banner */}
                {!isAutoRejected && isUpiDoorMode(order.door_pay_mode) && (
                  order.payment_status === 'paid' ? (
                    <div
                      className="px-3.5 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-semibold"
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
                            onClick={() => setPreviewProofUrl(order.payment_screenshot_url || null)}
                            className="underline cursor-pointer text-[11px]"
                          >
                            View Screenshot
                          </button>
                        )}
                        {order.payment_ref && (
                          <span dir="ltr" className="font-mono text-[11px]">
                            Ref: {order.payment_ref}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    (() => {
                      const activeApp = selectedApps[order.id] || order.upi_app || 'gpay';
                      const shopUpiId = resolveShopUpiId(shop);
                      const shopUpiName = resolveShopUpiName(shop);
                      const { primaryUrl, appMeta } = buildUpiAppIntentUrl({
                        appId: activeApp,
                        upiId: shopUpiId,
                        payeeName: shopUpiName,
                        amountInr: order.total_inr,
                        note: `Order ${order.order_code}`,
                        txnRef: order.order_code,
                        isAndroid: isAndroidDevice,
                        isWebView: isAndroidWebViewRuntime(),
                      });
                      return (
                        <div
                          className="p-3.5 rounded-xl space-y-2.5"
                          style={{
                            backgroundColor: 'var(--kk-canvas)',
                            border: '1px solid var(--kk-border)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--kk-ink)' }}>
                              <Smartphone size={14} style={{ color: 'var(--kk-primary)' }} />
                              <span>Pay {formatINR(order.total_inr)} to {shopUpiName}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyUpi(order.id, shopUpiId)}
                              className="inline-flex items-center gap-1 font-mono text-[11px] cursor-pointer hover:underline shrink-0"
                              style={{ color: 'var(--kk-teal)' }}
                            >
                              <span dir="ltr">{copiedUpiOrderId === order.id ? 'Copied!' : shopUpiId}</span>
                              {copiedUpiOrderId === order.id ? <Check size={11} /> : <Copy size={11} />}
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {UPI_APPS.map((app) => {
                              const active = activeApp === app.id;
                              return (
                                <button
                                  key={app.id}
                                  type="button"
                                  onClick={() => {
                                    playClickTick();
                                    setSelectedApps((prev) => ({ ...prev, [order.id]: app.id }));
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                                  style={{
                                    backgroundColor: active ? 'var(--kk-surface)' : 'var(--kk-surface-muted)',
                                    color: active ? app.accentColor : 'var(--kk-ink-muted)',
                                    border: `1px solid ${active ? app.accentColor : 'var(--kk-border)'}`,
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
                              className="flex-1 min-w-[160px] min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5"
                              style={{
                                backgroundColor: appMeta.accentColor,
                                color: '#FFFFFF',
                              }}
                            >
                              <span>Pay via {appMeta.label}</span>
                              <ExternalLink size={13} />
                            </a>
                            <span
                              className="text-[11px] font-medium px-2"
                              style={{ color: 'var(--kk-ink-muted)' }}
                            >
                              Confirmed by shop or server webhook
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
                                    onClick={() => setPreviewProofUrl(order.payment_screenshot_url || null)}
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
                                        Waiting for shop confirmation · tap to view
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
                                    <span>{uploadingProofId === order.id ? 'Saving...' : 'Replace'}</span>
                                    <input
                                      type="file"
                                      accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                                      className="sr-only"
                                      onChange={(e) => {
                                        const input = e.currentTarget;
                                        const file = input.files?.[0];
                                        void handleProofFileChange(order.id, activeApp, file).finally(() => {
                                          input.value = '';
                                        });
                                      }}
                                    />
                                  </label>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                                    After paying, upload your payment screenshot so the shop can confirm.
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
                                    <span>
                                      {uploadingProofId === order.id ? 'Uploading...' : 'Upload Screenshot'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                                      className="sr-only"
                                      onChange={(e) => {
                                        const input = e.currentTarget;
                                        const file = input.files?.[0];
                                        void handleProofFileChange(order.id, activeApp, file).finally(() => {
                                          input.value = '';
                                        });
                                      }}
                                    />
                                  </label>
                                </div>
                              )}
                              {proofError[order.id] && (
                                <p className="text-[11px]" style={{ color: 'var(--kk-status-red)' }}>
                                  {proofError[order.id]}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )
                )}

                {/* Delivery Handover PIN & Slot */}
                {!isAutoRejected && (order.delivery_pin || (order.delivery_slot && order.delivery_slot !== 'now')) && (
                  <div
                    className="px-3 py-2 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs"
                    style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                  >
                    {order.delivery_pin && !isDelivered && (
                      <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--kk-primary)' }}>
                        <ShieldCheck size={14} />
                        Handover PIN: <span dir="ltr" className="font-mono tracking-widest text-sm">{order.delivery_pin}</span>
                      </span>
                    )}
                    {order.delivery_slot && order.delivery_slot !== 'now' && (
                      <span style={{ color: 'var(--kk-ink-muted)' }}>
                        {DELIVERY_SLOT_OPTIONS.find((s) => s.id === order.delivery_slot)?.label || order.delivery_slot}
                      </span>
                    )}
                  </div>
                )}

                {order.delivery_instructions && order.delivery_instructions.length > 0 && (
                  <p className="text-[11px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                    Instructions: {order.delivery_instructions.join(', ')}
                    {order.delivery_note ? ` · ${order.delivery_note}` : ''}
                  </p>
                )}

                <div
                  className="text-xs flex flex-wrap gap-x-2 gap-y-1"
                  style={{ color: 'var(--kk-ink-muted)' }}
                >
                  {order.items.map((item) => (
                    <span
                      key={item.id}
                      className={item.status === 'auto_dropped_oos' ? 'line-through opacity-60' : ''}
                    >
                      {item.qty}× {item.title_snapshot}
                      {item.status === 'auto_dropped_oos' ? ' (OOS)' : ''}
                    </span>
                  ))}
                </div>

                <div className="pt-2.5 flex flex-wrap items-center justify-between gap-2" style={{ borderTop: '1px solid var(--kk-border)' }}>
                  {/* Left side: Cancel Order (separated far from top-right Receipt icon) + View Map / Rate */}
                  <div className="flex flex-wrap items-center gap-2">
                    {canCancel && onCancelOrder && (
                      confirmCancelId === order.id ? (
                        <div className="flex items-center gap-1.5 kk-error-shake">
                          <button
                            type="button"
                            disabled={cancellingId === order.id}
                            onClick={async () => {
                              playClickTick();
                              setCancellingId(order.id);
                              try {
                                await onCancelOrder(order.id);
                                setConfirmCancelId(null);
                              } finally {
                                setCancellingId(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 transition-transform active:scale-95"
                            style={{
                              backgroundColor: 'var(--kk-status-red)',
                              color: '#FFFFFF',
                            }}
                          >
                            {cancellingId === order.id ? 'Cancelling...' : 'Yes, Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--kk-surface-muted)',
                              color: 'var(--kk-ink)',
                            }}
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            setConfirmCancelId(order.id);
                          }}
                          className="kk-cancel-btn inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          <X size={13} aria-hidden="true" />
                          <span>Cancel Order</span>
                        </button>
                      )
                    )}
                    {['accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(order.status) && (
                      <button
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setExpandedMapOrderId((prev) => (prev === order.id ? null : order.id));
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor:
                            expandedMapOrderId === order.id
                              ? 'var(--kk-primary)'
                              : 'var(--kk-primary-soft)',
                          color:
                            expandedMapOrderId === order.id
                              ? 'var(--kk-primary-contrast)'
                              : 'var(--kk-primary)',
                        }}
                      >
                        <MapPin size={13} aria-hidden="true" />
                        <span>{expandedMapOrderId === order.id ? 'Hide Map' : 'View Map'}</span>
                      </button>
                    )}
                    {isDelivered && (
                      <button
                        type="button"
                        onClick={() => onOpenReceipt(order)}
                        className="inline-flex items-center gap-1 text-xs font-semibold cursor-pointer"
                        style={{ color: order.rating ? '#D97706' : 'var(--kk-primary)' }}
                      >
                        <Star size={13} fill={order.rating ? '#D97706' : 'none'} />
                        <span>{order.rating ? `${order.rating.stars}/5 rated` : 'Rate delivery'}</span>
                      </button>
                    )}
                  </div>

                  {/* Right side: Muted color Call Shop button */}
                  {shopDialHref && !isAutoRejected && (
                    <a
                      href={shopDialHref}
                      data-testid="order-call-shop-btn"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-transform active:scale-95 ms-auto"
                      style={{
                        backgroundColor: 'var(--kk-surface-muted)',
                        color: 'var(--kk-ink-muted)',
                        border: '1px solid var(--kk-border-strong)',
                      }}
                    >
                      <Phone size={13} aria-hidden="true" />
                      <span>Call Shop</span>
                    </a>
                  )}
                </div>

                {expandedMapOrderId === order.id && (() => {
                  const assignedRider = riders.find((r) => r.id === order.rider_id);
                  const fallbackLoc: RiderLocation | null =
                    typeof assignedRider?.last_lat === 'number' && typeof assignedRider?.last_lng === 'number'
                      ? {
                          lat: assignedRider.last_lat,
                          lng: assignedRider.last_lng,
                          updated_at: assignedRider.last_location_at || new Date().toISOString(),
                        }
                      : null;
                  return (
                    <div className="pt-2">
                      <CandyKollurLiveMap
                        order={order}
                        shop={shop}
                        riderLocation={order.rider_location || fallbackLoc}
                        lang={lang}
                      />
                    </div>
                  );
                })()}
              </article>
            );
          })}
        </div>
        {hasMoreOrders && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => {
                playClickTick();
                setVisibleLimit((prev) => prev + 10);
              }}
              className="px-5 py-2 rounded-full text-xs font-semibold cursor-pointer kk-morph-btn"
              style={{
                backgroundColor: 'var(--kk-surface)',
                color: 'var(--kk-ink)',
                border: '1px solid var(--kk-border)',
              }}
            >
              Show more orders ({orders.length - visibleLimit} remaining)
            </button>
          </div>
        )}
        </>
      )}

      {normalizedMilkSubs.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between gap-2">
            <h2
              className="text-base sm:text-lg font-bold flex items-center gap-2"
              style={{ color: 'var(--kk-ink)' }}
            >
              <Milk size={18} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
              <span>My Monthly Milk Subscriptions</span>
            </h2>
            <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
              {normalizedMilkSubs.length} {normalizedMilkSubs.length === 1 ? 'plan' : 'plans'}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {normalizedMilkSubs.map((sub) => {
              const shop = shops.find((s) => s.id === sub.shop_id);
              const isActive = sub.status === 'active';
              const advancePaid = sub.payment_status === 'advance_paid';
              return (
                <article
                  key={sub.id}
                  className="p-4 sm:p-5 rounded-2xl space-y-3"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    border: '1px solid var(--kk-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold" style={{ color: 'var(--kk-ink)' }}>
                        {sub.qty}× {sub.product_title} ·{' '}
                        <span dir="ltr">
                          {sub.months} {sub.months === 1 ? 'Month' : 'Months'}
                        </span>
                      </p>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                        {sub.slot === 'morning_6_8' ? 'Morning 6–8 AM' : 'Evening 5–7 PM'} ·{' '}
                        {shop ? pickText(shop.name_i18n, lang) : 'Shop'}
                      </p>
                      <p dir="ltr" className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                        {sub.starts_on} → {sub.ends_on} · C{sub.complex_id} {sub.block_tower} {sub.flat_no}
                      </p>
                    </div>

                    <span
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
                      style={{
                        backgroundColor: isActive ? 'var(--kk-status-green-soft)' : 'var(--kk-surface-muted)',
                        color: isActive ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)',
                      }}
                    >
                      {isActive ? 'Active' : 'Paused'}
                    </span>
                  </div>

                  <div
                    className="p-3 rounded-xl grid grid-cols-3 gap-2 text-xs"
                    style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                  >
                    <div>
                      <p className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                        Monthly Rate
                      </p>
                      <p dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {formatINR(sub.monthly_price_inr)}/mo
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                        Start Advance ({sub.advance_pct}%)
                      </p>
                      <p dir="ltr" className="font-bold tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                        {formatINR(sub.upfront_amount_inr)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                        Remaining
                      </p>
                      <p dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {formatINR(sub.remaining_balance_inr)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      className="px-2.5 py-1 rounded-lg font-semibold"
                      style={{
                        backgroundColor: advancePaid
                          ? 'var(--kk-status-green-soft)'
                          : 'var(--kk-status-amber-soft)',
                        color: advancePaid ? 'var(--kk-status-green)' : 'var(--kk-accent-ink)',
                      }}
                    >
                      {advancePaid
                        ? 'Advance Paid'
                        : `Advance Due (${isUpiDoorMode(sub.payment_mode) ? 'UPI Online' : 'Cash at Door'})`}
                    </span>

                    {onToggleMilkSubscription && (
                      <button
                        type="button"
                        onClick={() => void onToggleMilkSubscription(sub.id, isActive ? 'paused' : 'active')}
                        className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--kk-surface-muted)',
                          color: 'var(--kk-ink)',
                        }}
                      >
                        {isActive ? 'Pause Plan' : 'Resume Plan'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Dimmed legal policy headings exclusively at the bottom of Orders */}
      <nav
        aria-label="Legal policies"
        data-testid="orders-legal-links"
        className="pt-5 mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
        style={{ borderTop: '1px solid var(--kk-border)' }}
      >
        {LEGAL_DOCS.map((doc) => (
          <button
            key={doc.id}
            type="button"
            onClick={() => {
              playClickTick();
              setActiveLegalDocId(doc.id);
            }}
            className="text-[11px] font-medium tracking-wide cursor-pointer hover:opacity-90 transition-opacity opacity-55 whitespace-nowrap"
            style={{ color: 'var(--kk-ink-muted)' }}
          >
            {doc.title}
          </button>
        ))}
      </nav>

      {/* Readable legal document popup card modal */}
      {activeLegalDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={activeLegalDoc.title}
          data-testid="legal-doc-modal"
          onClick={() => setActiveLegalDocId(null)}
        >
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" />
          <div
            className="relative z-10 w-full max-w-md max-h-[82vh] flex flex-col rounded-3xl overflow-hidden kk-card-morph-in"
            style={{
              backgroundColor: 'var(--kk-surface)',
              border: '1px solid var(--kk-border-strong)',
              boxShadow: 'var(--kk-shadow-dock)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-4 flex items-center justify-between gap-3 shrink-0"
              style={{ borderBottom: '1px solid var(--kk-border)' }}
            >
              <div className="min-w-0">
                <h2 className="text-base font-bold truncate" style={{ color: 'var(--kk-ink)' }}>
                  {activeLegalDoc.title}
                </h2>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--kk-ink-subtle)' }}>
                  Updated {activeLegalDoc.updatedAt}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close legal policy"
                onClick={() => setActiveLegalDocId(null)}
                className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer shrink-0"
                style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="px-5 py-4 overflow-y-auto space-y-4">
              {activeLegalDoc.sections.map((section) => (
                <div key={section.heading} className="space-y-1">
                  <h3 className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
                    {section.heading}
                  </h3>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
                    {section.body}
                  </p>
                </div>
              ))}
            </div>
            <div
              className="px-5 py-3 flex justify-end shrink-0"
              style={{ borderTop: '1px solid var(--kk-border)' }}
            >
              <button
                type="button"
                onClick={() => setActiveLegalDocId(null)}
                className="px-5 py-2 rounded-full text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--kk-primary)',
                  color: 'var(--kk-primary-contrast)',
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {previewProofUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Payment screenshot preview"
          onClick={() => setPreviewProofUrl(null)}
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
                onClick={() => setPreviewProofUrl(null)}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
              >
                <X size={14} />
              </button>
            </div>
            <img
              src={resolveAssetUrl(previewProofUrl)}
              alt="UPI payment screenshot full preview"
              className="w-full max-h-[70vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </section>
  );
}
