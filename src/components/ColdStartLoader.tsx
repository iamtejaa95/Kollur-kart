import { useEffect } from 'react';
import { KolluruLogo } from './KolluruLogo';

interface ColdStartLoaderProps {
  onDone: () => void;
}

/**
 * 750ms cold-start card-deck loader fanning three stacked cards apart
 * to reveal the adaptive Kolluru Kart emblem.
 */
export function ColdStartLoader({ onDone }: ColdStartLoaderProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, 760);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center kk-loader-exit"
      style={{ backgroundColor: 'var(--kk-canvas)' }}
      aria-label="Loading Kolluru Kart"
    >
      <div className="relative flex items-center justify-center w-44 h-44">
        <div
          className="absolute w-24 h-32 rounded-3xl kk-fan-left"
          style={{ backgroundColor: 'var(--kk-accent)' }}
        />
        <div
          className="absolute w-24 h-32 rounded-3xl kk-fan-right"
          style={{ backgroundColor: 'var(--kk-primary)' }}
        />
        <div
          className="relative z-10 w-28 h-28 rounded-3xl flex flex-col items-center justify-center gap-2 kk-fan-center"
          style={{
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow)',
          }}
        >
          <KolluruLogo size={54} />
          <span
            className="text-xs font-semibold tracking-tight"
            style={{ color: 'var(--kk-ink)' }}
          >
            Kolluru Kart
          </span>
        </div>
      </div>
    </div>
  );
}
