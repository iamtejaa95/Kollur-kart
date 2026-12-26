import stickerConfirmed from '../assets/images/sticker_stage_confirmed.png';
import stickerPacking from '../assets/images/sticker_stage_packing.png';
import stickerBike from '../assets/images/sticker_stage_bike.png';
import stickerRiding from '../assets/images/sticker_stage_riding.png';
import stickerDone from '../assets/images/sticker_stage_done.png';
import type { ContinuousOrderProgress, MorphStage } from '../lib/orderProgress';

interface MorphingOrderProgressProps {
  progress: ContinuousOrderProgress;
  /** Compact variant sits cleanly at the lower edge of the Home floating bar. */
  compact?: boolean;
  /** Optional rider name shown subtly alongside live GPS readout in full mode. */
  riderName?: string | null;
}

const STAGE_STICKERS: Record<MorphStage, { src: string; alt: string }> = {
  confirmed: { src: stickerConfirmed, alt: 'Order confirmed grocery bag' },
  packing: { src: stickerPacking, alt: 'Fresh vegetables and milk being packed' },
  ready_bike: { src: stickerBike, alt: 'Olive delivery scooter ready with groceries' },
  riding: { src: stickerRiding, alt: 'Delivery rider heading to your doorstep' },
  delivered: { src: stickerDone, alt: 'Delivered checkmark tick' },
};

const POP_SPARKS: readonly { dx: string; dy: string; size: number; delay: string }[] = [
  { dx: '-22px', dy: '-18px', size: 6, delay: '0ms' },
  { dx: '22px', dy: '-16px', size: 5.5, delay: '40ms' },
  { dx: '-18px', dy: '14px', size: 4.5, delay: '70ms' },
  { dx: '20px', dy: '13px', size: 5, delay: '90ms' },
];

/**
 * Continuous GPU-composited order progress track powered by hand-painted die-cut
 * cutout PNG illustrations that smoothly glide across the track, shape-morph pop
 * at every stage transition, and bloom into a botanical tick upon delivery.
 */
export function MorphingOrderProgress({
  progress,
  compact = false,
  riderName,
}: MorphingOrderProgressProps) {
  const pct = Math.max(0, Math.min(100, progress.progressPct));
  const clampedIconPct = compact ? Math.max(9, Math.min(91, pct)) : Math.max(7, Math.min(93, pct));
  const isDelivered = progress.morphStage === 'delivered';
  const isRiding = progress.morphStage === 'riding';
  const sticker = STAGE_STICKERS[progress.morphStage];
  const imgSize = compact ? 42 : 58;
  const burstSize = compact ? 40 : 54;

  return (
    <div
      className={compact ? 'w-full px-3 pt-1 pb-2.5' : 'w-full space-y-2.5'}
      data-testid={compact ? 'morph-progress-compact' : 'morph-progress-full'}
      data-morph-stage={progress.morphStage}
    >
      {!compact && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span
            className="font-semibold truncate"
            style={{
              color: isDelivered ? 'var(--kk-status-green)' : 'var(--kk-ink)',
            }}
          >
            {progress.stageLabel}
          </span>
          <span
            className="text-[11px] font-medium tabular-nums truncate text-end"
            style={{ color: isDelivered ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)' }}
          >
            {isRiding && riderName && progress.arrivalTimeLabel !== 'Arriving now'
              ? `${riderName} · ${progress.arrivalTimeLabel}`
              : progress.arrivalTimeLabel}
          </span>
        </div>
      )}

      {/* Continuous track & GPU-translated animated cutout sticker layer */}
      <div
        className={`relative w-full flex items-center ${compact ? 'h-12' : 'h-16'}`}
        role="progressbar"
        aria-label={`Order progress: ${progress.stageLabel}`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {/* Base rounded track */}
        <div
          className={`relative w-full overflow-hidden rounded-full ${compact ? 'h-2' : 'h-2.5'}`}
          style={{
            backgroundColor: 'var(--kk-border-strong)',
            boxShadow: 'inset 0 1px 2px rgba(32, 42, 16, 0.14)',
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

        {/* Moving animated cutout sticker container */}
        <div
          className="absolute inset-0 pointer-events-none kk-progress-mover"
          style={{
            transform: `translate3d(${clampedIconPct.toFixed(2)}%, 0, 0)`,
          }}
          aria-hidden="true"
        >
          {/* Persistent shape-morphing organic botanical backdrop that smoothly transforms across stages */}
          <span
            className="kk-morph-aura"
            data-stage={progress.morphStage}
            style={{
              width: compact ? 38 : 48,
              height: compact ? 38 : 48,
            }}
          />

          {/* Keyed by stage so every transition triggers a silky shape-morph pop + halo burst */}
          <div key={progress.morphStage} className="kk-cutout-anchor">
            {/* Expanding botanical halo burst on stage transition */}
            <span
              className="kk-cutout-burst"
              style={{ width: burstSize, height: burstSize }}
            />

            {/* Tiny floating leaf/sparkle dots popping outward on stage change */}
            {POP_SPARKS.map((sp, i) => (
              <span
                key={i}
                className="kk-cutout-spark"
                style={
                  {
                    width: sp.size,
                    height: sp.size,
                    animationDelay: sp.delay,
                    '--dx': sp.dx,
                    '--dy': sp.dy,
                  } as React.CSSProperties
                }
              />
            ))}

            {/* Soft animated wind wisps behind the rider (clear of the bar track) */}
            {isRiding && (
              <span className="absolute -left-3.5 top-[28%] flex flex-col gap-1 pointer-events-none opacity-80">
                <span
                  className="block w-3 h-[2px] rounded-full kk-rider-streak"
                  style={{ backgroundColor: '#7D9B41' }}
                />
                <span
                  className="block w-2 h-[2px] rounded-full kk-rider-streak"
                  style={{ backgroundColor: '#A6BE70', animationDelay: '0.28s' }}
                />
              </span>
            )}

            {/* Minimal edge-less Pinterest cutout PNG with calm per-stage motion */}
            <img
              src={sticker.src}
              alt={sticker.alt}
              data-testid="progress-cutout-sticker"
              data-stage={progress.morphStage}
              width={imgSize}
              height={imgSize}
              draggable={false}
              className={`kk-cutout-img kk-cutout-stage-${progress.morphStage}`}
              style={{
                width: imgSize,
                height: imgSize,
              }}
            />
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
