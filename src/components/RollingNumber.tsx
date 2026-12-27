import { useEffect, useRef, useState, type CSSProperties } from 'react';

interface RollingNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  localeFormat?: boolean;
  className?: string;
  style?: CSSProperties;
}

interface RollDigitState {
  curr: string;
  prev: string | null;
  dir: 'up' | 'down';
  nonce: number;
}

function formatNumericString(value: number, localeFormat: boolean): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (!localeFormat) return String(Math.round(safe));
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(safe));
}

/**
 * Satisfying vertical odometer number transition that strictly inherits
 * parent font, size, weight, and color.
 * - Value increases -> old digit fades & scrolls UP, new digit rises UP from below.
 * - Value decreases -> old digit fades & scrolls DOWN, new digit drops DOWN from above.
 */
export function RollingNumber({
  value,
  prefix = '',
  suffix = '',
  localeFormat = false,
  className = '',
  style,
}: RollingNumberProps) {
  const formatted = formatNumericString(value, localeFormat);
  const prevValueRef = useRef<number>(value);
  const prevFormattedRef = useRef<string>(formatted);
  const nonceRef = useRef(0);
  const [slots, setSlots] = useState<RollDigitState[]>(() =>
    formatted.split('').map((ch) => ({ curr: ch, prev: null, dir: 'up', nonce: 0 }))
  );

  useEffect(() => {
    const prevVal = prevValueRef.current;
    const prevStr = prevFormattedRef.current;
    if (prevStr === formatted && prevVal === value) return;

    const dir: 'up' | 'down' = value >= prevVal ? 'up' : 'down';
    nonceRef.current += 1;
    const nextNonce = nonceRef.current;

    const nextChars = formatted.split('');
    const prevChars = prevStr.split('');
    const maxLen = Math.max(nextChars.length, prevChars.length);
    const paddedPrev = [
      ...Array(maxLen - prevChars.length).fill(''),
      ...prevChars,
    ];
    const paddedNext = [
      ...Array(maxLen - nextChars.length).fill(''),
      ...nextChars,
    ];

    const updated: RollDigitState[] = [];
    for (let i = 0; i < maxLen; i += 1) {
      const nCh = paddedNext[i];
      const pCh = paddedPrev[i];
      if (!nCh) continue;
      updated.push({
        curr: nCh,
        prev: pCh && pCh !== nCh ? pCh : null,
        dir,
        nonce: pCh !== nCh ? nextNonce : 0,
      });
    }

    prevValueRef.current = value;
    prevFormattedRef.current = formatted;
    setSlots(updated);

    const timer = window.setTimeout(() => {
      setSlots((current) =>
        current.some((s) => s.prev !== null)
          ? current.map((s) => (s.prev !== null ? { ...s, prev: null } : s))
          : current
      );
    }, 310);
    return () => window.clearTimeout(timer);
  }, [value, formatted]);

  return (
    <span
      dir="ltr"
      aria-label={`${prefix}${formatted}${suffix}`}
      className={`inline-flex items-baseline tabular-nums leading-none ${className}`}
      style={style}
    >
      {prefix ? <span aria-hidden="true">{prefix}</span> : null}
      <span aria-hidden="true" className="inline-flex items-baseline">
        {slots.map((slot, idx) => {
          const isNumeric = /\d/.test(slot.curr);
          if (!isNumeric || slot.prev === null) {
            return (
              <span key={`s-${idx}-${slot.curr}`} className="inline-block">
                {slot.curr}
              </span>
            );
          }
          const inClass = slot.dir === 'up' ? 'kk-roll-in-up' : 'kk-roll-in-down';
          const outClass = slot.dir === 'up' ? 'kk-roll-out-up' : 'kk-roll-out-down';
          return (
            <span
              key={`r-${idx}`}
              className="relative inline-grid overflow-hidden align-baseline"
              style={{ height: '1.12em', lineHeight: '1.12em' }}
            >
              <span
                key={`out-${slot.nonce}-${slot.prev}`}
                className={`col-start-1 row-start-1 inline-block pointer-events-none ${outClass}`}
              >
                {slot.prev}
              </span>
              <span
                key={`in-${slot.nonce}-${slot.curr}`}
                className={`col-start-1 row-start-1 inline-block ${inClass}`}
              >
                {slot.curr}
              </span>
            </span>
          );
        })}
      </span>
      {suffix ? <span aria-hidden="true">{suffix}</span> : null}
    </span>
  );
}
