import { ArrowRight, CheckCircle2, MapPin, PackageCheck, Truck, X } from 'lucide-react';
import { playClickTick } from '../lib/audio';
import { getOrderProgressMeta } from '../lib/orderProgress';
import { pickText } from '../lib/i18n';
import type { Language, Order, Shop } from '../types/schema';

interface OrderProgressBarProps {
  order: Order;
  shop?: Shop;
  lang: Language;
  /** Shifts upward cleanly when the floating Cart bar is also visible. */
  hasCartBar: boolean;
  onOpenTracker: () => void;
  onOpenMap: () => void;
  onDismiss: () => void;
}

/**
 * Minimal e-commerce-style rectangular bottom progress bar popup shown strictly
 * when a customer's order has been confirmed by the shop.
 */
export function OrderProgressBar({
  order,
  shop,
  lang,
  hasCartBar,
  onOpenTracker,
  onOpenMap,
  onDismiss,
}: OrderProgressBarProps) {
  const meta = getOrderProgressMeta(order.status);
  if (!meta) return null;

  const shopLabel = shop ? pickText(shop.name_i18n, lang) : 'Your shop';
  const showMapAction = order.status === 'ready_for_pickup' || order.status === 'out_for_delivery';

  const StatusIcon =
    order.status === 'out_for_delivery'
      ? Truck
      : order.status === 'ready_for_pickup'
        ? MapPin
        : order.status === 'packing'
          ? PackageCheck
          : CheckCircle2;

  return (
    <aside
      data-testid="confirmed-order-progress-bar"
      aria-label={`Order ${order.order_code} progress: ${meta.label}`}
      className={`fixed inset-x-3 md:inset-x-auto md:end-5 md:w-[360px] z-40 kk-card-morph-in ${
        hasCartBar ? 'bottom-[198px] md:bottom-[204px]' : 'bottom-[78px] md:bottom-6'
      }`}
    >
      <div
        className="w-full rounded-xl overflow-hidden border"
        style={{
          backgroundColor: 'var(--kk-surface)',
          borderColor: 'var(--kk-border-strong)',
          boxShadow: 'var(--kk-shadow-dock)',
        }}
      >
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => {
              playClickTick();
              if (showMapAction) {
                onOpenMap();
              } else {
                onOpenTracker();
              }
            }}
            className="min-w-0 flex-1 flex items-center gap-2.5 text-start cursor-pointer"
          >
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--kk-primary-soft)',
                color: 'var(--kk-primary)',
              }}
            >
              <StatusIcon size={16} aria-hidden="true" />
            </span>

            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  className="text-xs font-bold truncate"
                  style={{ color: 'var(--kk-ink)' }}
                >
                  {meta.label}
                </span>
                <span
                  className="text-[10px] font-semibold shrink-0 tabular-nums"
                  style={{ color: 'var(--kk-ink-subtle)' }}
                  dir="ltr"
                >
                  #{order.order_code}
                </span>
              </span>
              <span
                className="block text-[11px] truncate mt-0.5"
                style={{ color: 'var(--kk-ink-muted)' }}
              >
                {shopLabel} · {meta.shortHint}
                {order.delivery_pin ? ` · PIN ${order.delivery_pin}` : ''}
              </span>
            </span>

            <span
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 whitespace-nowrap"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              <span>{meta.ctaLabel}</span>
              <ArrowRight size={12} className="rtl:rotate-180" aria-hidden="true" />
            </span>
          </button>

          <button
            type="button"
            aria-label="Hide order progress bar"
            onClick={() => {
              playClickTick();
              onDismiss();
            }}
            className="w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 cursor-pointer"
            style={{ color: 'var(--kk-ink-subtle)' }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        {/* Crisp 4-segment rectangular progress indicator */}
        <div
          className="h-1.5 w-full flex gap-0.5 px-0"
          style={{ backgroundColor: 'var(--kk-surface-muted)' }}
          role="progressbar"
          aria-valuenow={meta.progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          {[1, 2, 3, 4].map((step) => {
            const filled = step <= meta.stepIndex;
            return (
              <div
                key={step}
                className="h-full flex-1 transition-all duration-500"
                style={{
                  backgroundColor: filled
                    ? step === 4
                      ? 'var(--kk-status-green)'
                      : 'var(--kk-primary)'
                    : 'transparent',
                }}
              />
            );
          })}
        </div>
      </div>
    </aside>
  );
}
