import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import { IMAGES } from '../data/seed';
import { formatCountdown, getSlaRemainingSeconds } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import type { Language, Order, OrderStatus, Shop } from '../types/schema';

interface OrderTrackerProps {
  orders: Order[];
  shops: Shop[];
  lang: Language;
  dict: Dictionary;
  onReorderOtherShop: (order: Order) => void;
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
  lang,
  dict,
  onReorderOtherShop,
  onBrowseHome,
}: OrderTrackerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const visibleOrders = orders.slice(0, 10);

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

      {visibleOrders.length === 0 ? (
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
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
