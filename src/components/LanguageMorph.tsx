import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import type { Language } from '../types/schema';

interface LanguageMorphProps {
  value: Language;
  onChange: (lang: Language) => void;
}

/**
 * Circle-to-Squircle morphing language switcher.
 * Continuous corner-radius interpolation (24px -> 18px) into full native names.
 */
export function LanguageMorph({ value, onChange }: LanguageMorphProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const current = LANGUAGE_OPTIONS.find((opt) => opt.code === value) || LANGUAGE_OPTIONS[0];

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  return (
    <div ref={wrapRef} className="relative shrink-0" data-coach="language">
      <button
        type="button"
        onClick={() => {
          playClickTick();
          setOpen((prev) => !prev);
        }}
        aria-label={`Change language (current: ${current.nativeName})`}
        aria-expanded={open}
        className="flex items-center justify-center font-semibold text-xs morph-spring transition-all cursor-pointer select-none whitespace-nowrap"
        style={{
          width: open ? 'auto' : 40,
          minWidth: 40,
          height: 40,
          paddingInline: open ? 14 : 0,
          borderRadius: open ? 18 : 24,
          backgroundColor: open ? 'var(--kk-primary)' : 'var(--kk-surface-muted)',
          color: open ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
          border: '1px solid var(--kk-border)',
        }}
      >
        <span dir={current.dir === 'rtl' ? 'rtl' : 'ltr'}>{open ? current.nativeName : current.badge}</span>
      </button>

      {open && (
        <div
          role="menu"
          className="kk-sheet-in absolute end-0 mt-2 w-44 p-1.5 z-50"
          style={{
            borderRadius: 18,
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow)',
          }}
        >
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = opt.code === value;
            return (
              <button
                key={opt.code}
                type="button"
                role="menuitem"
                onClick={() => {
                  playClickTick();
                  onChange(opt.code);
                  setOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-xl morph-fast cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--kk-primary-soft)' : 'transparent',
                  color: active ? 'var(--kk-primary)' : 'var(--kk-ink)',
                }}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className="inline-flex items-center justify-center w-7 h-6 rounded-md text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--kk-surface-muted)',
                      color: 'var(--kk-ink-muted)',
                    }}
                  >
                    {opt.badge}
                  </span>
                  <span dir={opt.dir}>{opt.nativeName}</span>
                </span>
                {active && <Check size={15} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
