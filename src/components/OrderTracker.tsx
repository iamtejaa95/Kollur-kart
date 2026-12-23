import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Milk,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Star,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import { DELIVERY_SLOT_OPTIONS, formatCountdown, getSlaRemainingSeconds } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { normalizeMilkSubscriptionRecord } from '../lib/subscriptions';
import {
  UPI_APPS,
  buildUpiAppIntentUrl,
  isUpiDoorMode,
  resolveShopUpiId,
  resolveShopUpiName,
} from '../lib/upi';
import { checkUpiNotificationAccess, openUpiNotificationSettings } from '../lib/permissions';
import type { Language, MilkSubscription, Order, OrderStatus, Shop, UpiAppId } from '../types/schema';

interface OrderTrackerProps {
  orders: Order[];
  shops: Shop[];
  milkSubscriptions?: MilkSubscription[];
  advancePctFallback?: number;
  lang: Language;
  dict: Dictionary;
  onReorderOtherShop: (order: Order) => void;
  onOpenReceipt: (order: Order) => void;
  onConfirmUpi?: (orderId: string, upiApp?: UpiAppId) => Promise<void>;
  onToggleMilkSubscription?: (id: string, status: 'active' | 'paused') => Promise<void>;
  onBrowseHome?: () => void;
}

const PROGRESS_STEPS: OrderStatus[] = [
  'placed',
  'accepted',
  'packing',
  'out_for_delivery',
  'delivered',
];

/**
 * Dedicated full-page Live Order Tracker with 3-minute acceptance SLA countdown.
 * Strictly omits any family-share receipt card.
 */
export function OrderTracker({
  orders,
  shops,
  milkSubscriptions = [],
  advancePctFallback,
  lang,
  dict,
  onReorderOtherShop,
  onOpenReceipt,
  onConfirmUpi,
  onToggleMilkSubscription,
  onBrowseHome,
}: OrderTrackerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedApps, setSelectedApps] = useState<Record<string, UpiAppId>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [upiReader, setUpiReader] = useState<{ supported: boolean; granted: boolean }>({
    supported: false,
    granted: false,
  });
  const isAndroidDevice =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    const syncAccess = () => {
      void checkUpiNotificationAccess().then((res) => {
        if (active) setUpiReader(res);
      });
    };
    syncAccess();
    window.addEventListener('focus', syncAccess);
    return () => {
      active = false;
      window.removeEventListener('focus', syncAccess);
    };
  }, []);

  const visibleOrders = orders.slice(0, 10);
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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
            {dict.orderTrackerTitle}
          </h1>
          <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
            Live 3-minute shop confirmation &amp; doorstep delivery updates
          </p>
        </div>
        <span className="text-xs tabular-nums pb-0.5" style={{ color: 'var(--kk-ink-subtle)' }}>
          <span dir="ltr">{visibleOrders.length}</span> recent
        </span>
      </div>

      {visibleOrders.length === 0 && normalizedMilkSubs.length === 0 ? (
        <div
          className="p-8 sm:p-10 rounded-3xl text-center space-y-4"
          style={{
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            color: 'var(--kk-ink-muted)',
          }}
        >
          <div className="flex justify-center">
            <div className="kk-sticker-plate">
              <img
                src={IMAGES.artEmptyOrders}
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
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleOrders.map((order) => {
            const shop = shops.find((s) => s.id === order.shop_id);
            const remainingSec = getSlaRemainingSeconds(order.accept_deadline_at, nowMs);
            const isAutoRejected = order.status === 'auto_rejected' || order.status === 'rejected';
            const isDelivered = order.status === 'delivered';
            const currentStepIdx = PROGRESS_STEPS.indexOf(
              order.status === 'ready_for_pickup' ? 'packing' : order.status
            );

            return (
              <article
                key={order.id}
                className="p-5 rounded-2xl flex flex-col gap-4"
                style={{
                  backgroundColor: 'var(--kk-surface)',
                  border: '1px solid var(--kk-border)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                      <span dir="ltr" className="font-semibold tabular-nums whitespace-nowrap shrink-0" style={{ color: 'var(--kk-ink)' }}>
                        {order.order_code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{shop ? pickText(shop.name_i18n, lang) : 'Shop'}</span>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr">
                        C{order.complex_id} {order.block_tower}-{order.flat_no}
                      </span>
                    </div>
                    <h3
                      className="text-base font-semibold mt-1 flex items-center gap-2"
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

                  <div className="text-end shrink-0">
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
                </div>

                {/* Progress Steps */}
                {!isAutoRejected ? (
                  <div className="grid grid-cols-5 gap-1.5" aria-label="Order progress">
                    {PROGRESS_STEPS.map((st, idx) => {
                      const done = currentStepIdx >= idx;
                      return (
                        <div key={st} className="space-y-1">
                          <div
                            className="h-1.5 rounded-full transition-all duration-300"
                            style={{
                              backgroundColor: done ? 'var(--kk-primary)' : 'var(--kk-border)',
                            }}
                          />
                          <div
                            className="text-[10px] truncate"
                            style={{
                              color: done ? 'var(--kk-ink)' : 'var(--kk-ink-subtle)',
                              fontWeight: done ? 600 : 400,
                            }}
                          >
                            {dict.statusLabels[st]}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className="p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--kk-status-red-soft)',
                      color: 'var(--kk-status-red)',
                    }}
                  >
                    <p className="text-xs font-medium">{dict.autoRejectedNote}</p>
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
                      className="px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--kk-status-green-soft)',
                        color: 'var(--kk-status-green)',
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Check size={15} />
                        <span>
                          {order.payment_confirm_source === 'customer_alert'
                            ? `Paid via UPI alert (${(order.upi_app || 'UPI').toUpperCase()})`
                            : `Paid via UPI (${(order.upi_app || 'UPI').toUpperCase()})`}
                        </span>
                      </span>
                      {order.payment_ref && (
                        <span dir="ltr" className="font-mono text-[11px]">
                          Ref: {order.payment_ref}
                        </span>
                      )}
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
                            <span dir="ltr" className="font-mono text-[11px]" style={{ color: 'var(--kk-teal)' }}>
                              {shopUpiId}
                            </span>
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
                            {onConfirmUpi && (
                              <button
                                type="button"
                                disabled={confirmingId === order.id}
                                onClick={async () => {
                                  playClickTick();
                                  setConfirmingId(order.id);
                                  try {
                                    await onConfirmUpi(order.id, activeApp);
                                  } finally {
                                    setConfirmingId(null);
                                  }
                                }}
                                className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                                style={{
                                  backgroundColor: 'var(--kk-primary-soft)',
                                  color: 'var(--kk-primary)',
                                  border: '1px solid var(--kk-primary)',
                                }}
                              >
                                {confirmingId === order.id ? 'Confirming...' : 'I Have Paid'}
                              </button>
                            )}
                          </div>
                          {upiReader.supported && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                              <span style={{ color: upiReader.granted ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)' }}>
                                {upiReader.granted
                                  ? 'Auto-confirm active — reads payment alert in memory only.'
                                  : 'Auto-confirm payment for the shopkeeper (reads UPI alert only, nothing saved).'}
                              </span>
                              {!upiReader.granted && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    playClickTick();
                                    void openUpiNotificationSettings();
                                  }}
                                  className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer shrink-0"
                                  style={{
                                    backgroundColor: 'var(--kk-surface)',
                                    color: 'var(--kk-primary)',
                                    border: '1px solid var(--kk-border-strong)',
                                  }}
                                >
                                  Enable Auto-Confirm
                                </button>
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

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2" style={{ borderTop: '1px solid var(--kk-border)' }}>
                  <button
                    type="button"
                    onClick={() => onOpenReceipt(order)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--kk-surface-muted)',
                      color: 'var(--kk-ink)',
                    }}
                  >
                    <Receipt size={13} />
                    <span>View Receipt</span>
                  </button>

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
              </article>
            );
          })}
        </div>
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
    </section>
  );
}
