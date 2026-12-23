import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { playClickTick, playSuccessChime } from '../lib/audio';

interface SlideToConfirmProps {
  label: string;
  confirmedLabel?: string;
  disabled?: boolean;
  tone?: 'primary' | 'green' | 'amber';
  onConfirm: () => Promise<void> | void;
}

const TONE_MAP = {
  primary: {
    trackBg: 'var(--kk-primary-soft)',
    fillBg: 'var(--kk-primary)',
    knobBg: 'var(--kk-primary)',
    knobFg: '#FFFFFF',
    textColor: 'var(--kk-primary)',
    border: 'var(--kk-primary)',
  },
  green: {
    trackBg: 'var(--kk-status-green-soft)',
    fillBg: 'var(--kk-status-green)',
    knobBg: 'var(--kk-status-green)',
    knobFg: '#FFFFFF',
    textColor: 'var(--kk-status-green)',
    border: 'var(--kk-status-green)',
  },
  amber: {
    trackBg: 'var(--kk-status-amber-soft)',
    fillBg: 'var(--kk-ochre)',
    knobBg: 'var(--kk-ochre)',
    knobFg: '#FFFFFF',
    textColor: 'var(--kk-accent-ink)',
    border: 'var(--kk-ochre)',
  },
} as const;

export function SlideToConfirm({
  label,
  confirmedLabel = 'Confirmed',
  disabled = false,
  tone = 'primary',
  onConfirm,
}: SlideToConfirmProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const palette = TONE_MAP[tone];
  const isLocked = disabled || busy || confirmed;

  const triggerConfirm = async () => {
    if (isLocked) return;
    setProgress(1);
    setBusy(true);
    setConfirmed(true);
    playSuccessChime();
    try {
      await onConfirm();
    } catch {
      setConfirmed(false);
      setProgress(0);
    } finally {
      setBusy(false);
    }
  };

  const computeProgress = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const width = Math.max(1, el.clientWidth - 48);
    const delta = clientX - startXRef.current;
    return Math.max(0, Math.min(1, delta / width));
  };

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (isLocked) return;
    playClickTick();
    draggingRef.current = true;
    startXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current || isLocked) return;
    const next = computeProgress(e.clientX);
    setProgress(next);
  };

  const handlePointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
    const finalProg = computeProgress(e.clientX);
    if (finalProg >= 0.78) {
      void triggerConfirm();
    } else {
      setProgress(0);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (isLocked) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight' || e.key === 'End') {
      e.preventDefault();
      void triggerConfirm();
    }
  };

  const knobPercent = Math.round(progress * 100);

  return (
    <div
      ref={trackRef}
      dir="ltr"
      className={`relative w-full min-h-[48px] h-12 rounded-2xl overflow-hidden select-none flex items-center transition-opacity ${
        disabled ? 'opacity-50' : 'opacity-100'
      }`}
      style={{
        backgroundColor: palette.trackBg,
        border: `1px solid ${palette.border}`,
        touchAction: 'pan-y',
      }}
    >
      {/* Dynamic progress fill */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 start-0 transition-[width] duration-75"
        style={{
          width: `${Math.max(0, Math.min(100, knobPercent))}%`,
          backgroundColor: palette.fillBg,
          opacity: 0.22,
        }}
      />

      {/* Centered prompt text */}
      <div
        className="w-full text-center ps-12 pe-4 text-xs font-bold tracking-tight pointer-events-none truncate"
        style={{ color: palette.textColor }}
      >
        {busy ? 'Updating...' : confirmed ? confirmedLabel : label}
      </div>

      {/* Tactile draggable thumb */}
      <button
        type="button"
        role="slider"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={knobPercent}
        disabled={isLocked}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        title={disabled ? 'Enter 4-digit PIN first' : `${label} (drag right or press Enter)`}
        className="absolute start-1 top-1 bottom-1 w-10 rounded-xl flex items-center justify-center shadow-sm cursor-grab active:cursor-grabbing disabled:cursor-not-allowed transition-transform duration-100"
        style={{
          backgroundColor: palette.knobBg,
          color: palette.knobFg,
          transform: `translateX(${progress * Math.max(120, (trackRef.current?.clientWidth || 240) - 50)}px)`,
        }}
      >
        {confirmed ? <Check size={18} strokeWidth={2.5} /> : <ChevronRight size={19} strokeWidth={2.5} />}
      </button>
    </div>
  );
}
