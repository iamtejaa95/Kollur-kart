interface KolluruLogoProps {
  size?: number;
  className?: string;
}

/**
 * Dual-mode adaptive emblem: house roofline cradling a woven shopping basket.
 * Colors automatically adapt via CSS custom properties for OS light/dark mode.
 */
export function KolluruLogo({ size = 34, className = '' }: KolluruLogoProps) {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 rounded-xl ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: 'var(--kk-logo-bg)',
        border: '1px solid var(--kk-border)',
      }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.72)}
        height={Math.round(size * 0.72)}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Outer house roofline */}
        <path
          d="M4 14.5L16 5L28 14.5"
          stroke="var(--kk-logo-outer)"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Inner warm gable accent */}
        <path
          d="M9.5 13L16 8L22.5 13"
          stroke="var(--kk-logo-inner)"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Woven basket handle */}
        <path
          d="M12.5 18.5C12.5 16.3 14 14.8 16 14.8C18 14.8 19.5 16.3 19.5 18.5"
          stroke="var(--kk-logo-inner)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {/* Basket outer frame */}
        <path
          d="M8.5 18.5H23.5L21.7 26.2C21.5 27 20.8 27.5 20 27.5H12C11.2 27.5 10.5 27 10.3 26.2L8.5 18.5Z"
          stroke="var(--kk-logo-outer)"
          strokeWidth="2.3"
          strokeLinejoin="round"
        />
        {/* Basket weave cross-lines */}
        <path
          d="M13 21.5L13.6 25M19 21.5L18.4 25M11 22.8H21"
          stroke="var(--kk-logo-outer)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeOpacity="0.72"
        />
      </svg>
    </span>
  );
}
