import { Check, Package } from 'lucide-react';
import type { ContinuousOrderProgress, MorphStage } from '../lib/orderProgress';

interface MorphingOrderProgressProps {
  progress: ContinuousOrderProgress;
  /** Compact variant sits cleanly at the lower edge of the Home floating bar. */
  compact?: boolean;
  /** Optional rider name shown subtly alongside live GPS readout in full mode. */
  riderName?: string | null;
}

function StageBikeIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="6.2" cy="17.2" r="3.1" />
      <circle cx="17.8" cy="17.2" r="3.1" />
      <path d="M6.2 17.2l3.8-6.4h4.8l3 6.4" />
      <path d="M10 10.8L8.8 7.6H11" />
      <path d="M14.8 10.8l1.6-3.4h2.1" />
    </svg>
  );
}

function StageRiderIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Speed streaks */}
      <path d="M1.8 10h2.8" opacity="0.65" className="kk-rider-streak" />
      <path d="M1 13.4h2.2" opacity="0.45" className="kk-rider-streak" />
      {/* Wheels */}
      <circle cx="7.4" cy="17.6" r="2.7" />
      <circle cx="18.2" cy="17.6" r="2.7" />
      {/* Scooter & rider silhouette */}
      <path d="M7.4 17.6h7.2l2.1-5.6h2.2" />
      <path d="M10.4 14.5l1.8-4.2 3 1.4" />
      <circle cx="13.2" cy="7.2" r="1.8" fill="currentColor" stroke="none" />
      <path d="M7.6 11.4l2.9-1.1" />
    </svg>
  );
}

function getBadgeShapeClass(stage: MorphStage, compact: boolean): string {
  const base = compact ? 'w-6 h-6' : 'w-8 h-8';
  return `kk-morph-badge ${base}`;
}

/**
 * Continuous GPU-composited order progress track with a moving,
 * shape-morphing icon badge transitioning smoothly from Confirmed -> Packing
 * -> Bike Ready -> Live GPS Riding -> Delivered.
 */
export function MorphingOrderProgress({
  progress,
  compact = false,
  riderName,
}: MorphingOrderProgressProps) {
  const pct = Math.max(0, Math.min(100, progress.progressPct));
  const clampedIconPct = compact ? Math.max(6, Math.min(94, pct)) : Math.max(5, Math.min(95, pct));
  const isDelivered = progress.morphStage === 'delivered';
  const isRiding = progress.morphStage === 'riding';
  const iconSize = compact ? 13 : 16;

  return (
    <div
      className={compact ? 'w-full px-3 pt-1 pb-2' : 'w-full space-y-2'}
      data-testid={compact ? 'morph-progress-compact' : 'morph-progress-full'}
      data-morph-stage={progress.morphStage}
    >
      {!compact && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="font-semibold truncate"
              style={{
                color: isDelivered ? 'var(--kk-status-green)' : 'var(--kk-ink)',
              }}
            >
              {progress.stageLabel}
            </span>
            {isRiding && progress.hasLiveGps && (
              <span
                className="inline-flex items-center gap-1 text-[11px] font-medium tabular-nums shrink-0"
                style={{ color: 'var(--kk-accent-ink)' }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full kk-rider-pulse"
                  style={{ backgroundColor: 'var(--kk-status-green)' }}
                  aria-hidden="true"
                />
                <span>Live GPS</span>
              </span>
            )}
          </div>
          <span
            className="text-[11px] tabular-nums truncate text-end"
            style={{ color: 'var(--kk-ink-muted)' }}
          >
            {isRiding && riderName && progress.hasLiveGps
              ? `${riderName} · ~${progress.etaMinutes} min (${progress.distanceMeters} m)`
              : progress.shortHint}
          </span>
        </div>
      )}

      {/* Continuous track & GPU-translated morphing icon layer */}
      <div
        className={`relative w-full flex items-center ${compact ? 'h-7' : 'h-9'}`}
        role="progressbar"
        aria-label={`Order progress: ${progress.stageLabel}`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {/* Base rounded track */}
        <div
          className={`relative w-full overflow-hidden rounded-full ${compact ? 'h-1.5' : 'h-2'}`}
          style={{
            backgroundColor: 'var(--kk-border-strong)',
          }}
        >
          {/* Smooth filled bar with compositor traveling sheen */}
          <div
            className="absolute inset-y-0 left-0 overflow-hidden rounded-full kk-progress-fill"
            data-delivered={isDelivered ? 'true' : 'false'}
            style={{
              width: `${pct.toFixed(1)}%`,
            }}
          >
            {!isDelivered && <div className="kk-progress-gleam" aria-hidden="true" />}
          </div>
        </div>

        {/* Moving icon container translated strictly on the GPU compositor */}
        <div
          className="absolute inset-0 pointer-events-none kk-progress-mover"
          style={{
            transform: `translate3d(${clampedIconPct.toFixed(2)}%, 0, 0)`,
          }}
          aria-hidden="true"
        >
          <div
            className={`flex items-center justify-center ${getBadgeShapeClass(
              progress.morphStage,
              compact
            )}`}
            data-stage={progress.morphStage}
            data-active={!isDelivered ? 'true' : 'false'}
          >
            {/* Crossfading / shape-morphing icon stack */}
            <span
              className="kk-morph-icon-layer kk-anim-confirm"
              data-active={progress.morphStage === 'confirmed' ? 'true' : 'false'}
            >
              <Check size={iconSize} strokeWidth={2.6} />
            </span>
            <span
              className="kk-morph-icon-layer kk-anim-pack"
              data-active={progress.morphStage === 'packing' ? 'true' : 'false'}
            >
              <Package size={iconSize} strokeWidth={2.2} />
            </span>
            <span
              className="kk-morph-icon-layer kk-anim-bike"
              data-active={progress.morphStage === 'ready_bike' ? 'true' : 'false'}
            >
              <StageBikeIcon size={iconSize + 1} />
            </span>
            <span
              className="kk-morph-icon-layer kk-anim-ride"
              data-active={progress.morphStage === 'riding' ? 'true' : 'false'}
            >
              <StageRiderIcon size={iconSize + 2} />
            </span>
            <span
              className="kk-morph-icon-layer kk-anim-done"
              data-active={progress.morphStage === 'delivered' ? 'true' : 'false'}
            >
              <Check size={iconSize} strokeWidth={3} />
            </span>
          </div>
        </div>
      </div>

      {/* Unboxed stage captions cleanly aligned below the continuous bar */}
      {!compact && (
        <div className="relative w-full h-4">
          {progress.checkpoints.map((cp, idx) => {
            const isLast = idx === progress.checkpoints.length - 1;
            const isFirst = idx === 0;
            return (
              <span
                key={cp.id}
                className="absolute top-0 text-[10px] leading-tight whitespace-nowrap"
                style={{
                  left: isLast ? undefined : `${cp.pct}%`,
                  right: isLast ? '0%' : undefined,
                  transform: isLast ? undefined : isFirst ? 'translateX(-40%)' : 'translateX(-50%)',
                  color: cp.reached ? 'var(--kk-ink)' : 'var(--kk-ink-subtle)',
                  fontWeight: cp.reached ? 600 : 400,
                }}
              >
                {cp.label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
