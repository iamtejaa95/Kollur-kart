import { useId, type MouseEvent } from 'react';

interface ThemeMorphToggleProps {
  mode: 'light' | 'dark';
  onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

/**
 * Compact shape-morphing Sun / Moon toggle built purely with GPU transforms
 * and SVG mask morphing so light ↔ dark feels silky without layout shifts.
 */
export function ThemeMorphToggle({ mode, onToggle, className = '' }: ThemeMorphToggleProps) {
  const maskId = useId().replace(/:/g, '');
  const isDark = mode === 'dark';

  return (
    <button
      type="button"
      onClick={(e) => onToggle(e)}
      data-testid="theme-morph-toggle"
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Light mode' : 'Dark mode'}
      className={`kk-theme-toggle relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full morph-spring active:scale-90 ${className}`}
      data-mode={mode}
    >
      <span
        className="kk-theme-toggle-halo pointer-events-none absolute inset-0 rounded-full"
        aria-hidden="true"
      />
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        className="kk-theme-toggle-svg relative z-10"
        data-dark={isDark ? 'true' : 'false'}
        aria-hidden="true"
      >
        <mask id={`kk-moon-mask-${maskId}`}>
          <rect x="0" y="0" width="24" height="24" fill="#FFFFFF" />
          <circle
            cx={isDark ? '16.5' : '26'}
            cy={isDark ? '7.5' : '2'}
            r={isDark ? '6.5' : '0.1'}
            fill="#000000"
            className="kk-theme-mask-cut"
          />
        </mask>
        <circle
          cx="12"
          cy="12"
          r={isDark ? '7.6' : '4.6'}
          fill="currentColor"
          mask={`url(#kk-moon-mask-${maskId})`}
          className="kk-theme-core"
        />
        <g
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          className="kk-theme-rays"
          data-hidden={isDark ? 'true' : 'false'}
        >
          <line x1="12" y1="2.4" x2="12" y2="4.4" />
          <line x1="12" y1="19.6" x2="12" y2="21.6" />
          <line x1="4.93" y1="4.93" x2="6.35" y2="6.35" />
          <line x1="17.65" y1="17.65" x2="19.07" y2="19.07" />
          <line x1="2.4" y1="12" x2="4.4" y2="12" />
          <line x1="19.6" y1="12" x2="21.6" y2="12" />
          <line x1="4.93" y1="19.07" x2="6.35" y2="17.65" />
          <line x1="17.65" y1="6.35" x2="19.07" y2="4.93" />
        </g>
      </svg>
    </button>
  );
}
