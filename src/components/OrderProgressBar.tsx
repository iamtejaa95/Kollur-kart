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
  /** True when the Home mobile bottom nav & cart bar are in compact split circle mode. */
  isNavSplit?: boolean;
  onOpenTracker: () => void;
  onOpenMap?: () => void;
  onDismiss: () => void;
}

/**
 * Minimal floating bottom progress bar shown outside Orders whenever an order
 * is confirmed. Displays the current stage, estimated arrival clock time, and
 * animated Pinterest-style cutout progress track — zero order-code hashes.
 */
export function OrderProgressBar({
  order,
  shop,
  riderLocation,
  lang,
  hasCartBar,
  isNavSplit = false,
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

  return (
    <aside
      data-testid="confirmed-order-progress-bar"
      aria-label={`Order progress: ${meta.label}, ${progress.arrivalTimeLabel}`}
      className={`fixed inset-x-3 md:inset-x-auto md:end-5 md:w-[372px] z-40 kk-card-morph-in ${
        hasCartBar
          ? isNavSplit
            ? 'bottom-[144px] md:bottom-[204px]'
            : 'bottom-[198px] md:bottom-[204px]'
          : 'bottom-[78px] md:bottom-6'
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
              <span className="flex items-center justify-between gap-2 min-w-0">
                <span
                  className="text-xs font-bold truncate"
                  style={{ color: 'var(--kk-ink)' }}
                >
                  {meta.label}
                </span>
                <span
                  className="text-[11px] font-semibold shrink-0 tabular-nums"
                  style={{ color: 'var(--kk-primary)' }}
                  dir="ltr"
                >
                  {progress.arrivalTimeLabel}
                </span>
              </span>
              <span
                className="block text-[11px] truncate mt-0.5 tabular-nums"
                style={{ color: 'var(--kk-ink-muted)' }}
              >
                {shopLabel}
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

        {/* Continuous animated cutout progress track */}
        <MorphingOrderProgress progress={progress} compact />
      </div>
    </aside>
  );
}
