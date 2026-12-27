import { useEffect, useRef, useState, type ReactNode } from 'react';

interface HoldConfirmButtonProps {
  label: string;
  holdingLabel?: string;
  holdMs?: number;
  disabled?: boolean;
  onConfirm: () => void;
  className?: string;
  style?: React.CSSProperties;
  children?: ReactNode;
}

/**
 * Press-and-hold destructive confirm button: fills progressively over `holdMs`
 * and cleanly cancels if released early (preventing accidental taps).
 */
export function HoldConfirmButton({
  label,
  holdingLabel = 'Keep holding...',
  holdMs = 1100,
  disabled = false,
  onConfirm,
  className = '',
  style,
  children,
}: HoldConfirmButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const cancelHold = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    setProgress(0);
  };

  useEffect(() => () => cancelHold(), []);

  const startHold = () => {
    if (disabled || holding) return;
    setHolding(true);
    setProgress(0);
    startRef.current = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startRef.current;
      const pct = Math.min(1, elapsed / holdMs);
      setProgress(pct);
      if (pct >= 1) {
        cancelHold();
        onConfirm();
        return;
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };
    rafRef.current = window.requestAnimationFrame(tick);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={cancelHold}
      aria-label={label}
      className={`relative overflow-hidden select-none touch-none cursor-pointer disabled:opacity-50 ${className}`}
      style={style}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 start-0 transition-none"
        style={{
          width: `${Math.round(progress * 100)}%`,
          backgroundColor: 'rgba(184, 58, 45, 0.22)',
        }}
      />
      <span className="relative z-10 inline-flex items-center gap-1.5">
        {children ?? (holding ? holdingLabel : label)}
      </span>
    </button>
  );
}
