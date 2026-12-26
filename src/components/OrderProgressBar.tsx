import { X } from 'lucide-react';
import { playClickTick } from '../lib/audio';
import {
  computeContinuousOrderProgress,
  getOrderProgressMeta,
} from '../lib/orderProgress';
import { pickText } from '../lib/i18n';
import { MorphingOrderProgress } from './MorphingOrderProgress';
import type { Language, Order, RiderLocation, Shop } from '../types/schema';

interface OrderProgressBarProps {
  order: Order;
  shop?: Shop;
  riderLocation?: RiderLocation | null;
  lang: Language;
  /** Shifts upward cleanly when the floating Cart bar is also visible. */
  hasCartBar: boolean;
  onOpenTracker: () => void;
  onOpenMap?: () => void;
  onDismiss: () => void;
}

/**
 * Compact floating bottom progress bar shown on Home & non-Orders views
 * whenever a customer's order has been confirmed by the shop.
 * Features a continuous GPU-accelerated track with a shape-morphing icon
 * synced to live rider GPS coordinates.
 */
export function OrderProgressBar({
  order,
  shop,
  riderLocation,
  lang,
  hasCartBar,
  onOpenTracker,
  onDismiss,
}: OrderProgressBarProps) {
  const meta = getOrderProgressMeta(order.status);
  const progress = computeContinuousOrderProgress({
    order,
    shop,
    riderLocation: riderLocation ?? order.rider_location ?? null,
  });
  if (!meta || !progress) return null;

  const shopLabel = shop ? pickText(shop.name_i18n, lang) : 'Your shop';
  const minimalSubtitle =
    order.status === 'out_for_delivery'
      ? progress.hasLiveGps && progress.distanceMeters !== null && progress.distanceMeters <= 60
        ? 'Arriving at your door'
        : `${shopLabel} · On the way`
      : shopLabel;

  return (
    <aside
      data-testid="confirmed-order-progress-bar"
      aria-label={`Order ${order.order_code} progress: ${meta.label}`}
      className={`fixed inset-x-3 md:inset-x-auto md:end-5 md:w-[372px] z-40 kk-card-morph-in ${
        hasCartBar ? 'bottom-[198px] md:bottom-[204px]' : 'bottom-[78px] md:bottom-6'
      }`}
    >
      <div
        className="w-full rounded-2xl overflow-hidden border backdrop-blur-md"
        style={{
          backgroundColor: 'var(--kk-surface)',
          borderColor: 'var(--kk-border-strong)',
          boxShadow: 'var(--kk-shadow-dock)',
        }}
      >
        <div className="ps-3.5 pe-1.5 pt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              playClickTick();
              onOpenTracker();
            }}
            className="min-w-0 flex-1 flex items-center justify-between gap-2.5 text-start cursor-pointer min-h-[40px]"
          >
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
                className="block text-[11px] truncate mt-0.5 tabular-nums"
                style={{ color: 'var(--kk-ink-muted)' }}
              >
                {minimalSubtitle}
                {order.delivery_pin ? ` · PIN ${order.delivery_pin}` : ''}
              </span>
            </span>
          </button>

          <button
            type="button"
            aria-label="Hide order progress bar"
            onClick={() => {
              playClickTick();
              onDismiss();
            }}
            className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer hover:bg-black/5 active:scale-95 transition-colors"
            style={{ color: 'var(--kk-ink-subtle)' }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        {/* Continuous shape-morphing progress bar driven by live GPS */}
        <MorphingOrderProgress progress={progress} compact />
      </div>
    </aside>
  );
}
