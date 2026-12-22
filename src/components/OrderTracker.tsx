import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Milk, Receipt, RefreshCw, ShieldCheck, Star } from 'lucide-react';
import { IMAGES } from '../data/seed';
import { DELIVERY_SLOT_OPTIONS, formatCountdown, getSlaRemainingSeconds } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { normalizeMilkSubscriptionRecord } from '../lib/subscriptions';
import type { Language, MilkSubscription, Order, OrderStatus, Shop } from '../types/schema';

interface OrderTrackerProps {
  orders: Order[];
  shops: Shop[];
  milkSubscriptions?: MilkSubscription[];
  advancePctFallback?: number;
  lang: Language;
  dict: Dictionary;
  onReorderOtherShop: (order: Order) => void;
  onOpenReceipt: (order: Order) => void;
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
  onToggleMilkSubscription,
  onBrowseHome,
}: OrderTrackerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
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
                      <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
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
                      {order.door_pay_mode === 'cash' ? (
                        <span dir="ltr">Cash · {formatINR(order.booked_note_inr ?? order.total_inr)}</span>
                      ) : (
                        'Rider UPI QR'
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
                    Rider requested UPI QR payment at door (no change available).
                  </div>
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
                        : `Advance Due (${sub.payment_mode === 'rider_qr' ? 'Rider UPI QR' : 'Cash at Door'})`}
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
