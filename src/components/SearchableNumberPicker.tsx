import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { playClickTick } from '../lib/audio';
import { useScrollLock } from '../lib/useScrollLock';

export interface PickerOption {
  value: string;
  label: string;
  searchText?: string;
}

interface SearchableNumberPickerProps {
  id: string;
  label: string;
  value: string;
  options: PickerOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  allowCustomValue?: boolean;
  customPrefix?: string;
  onChange: (value: string) => void;
}

/**
 * Tactile, keyboard-aware searchable number picker for mobile & desktop.
 * Anchors inside the active visualViewport above the mobile soft keyboard
 * and provides a 1-tap instant selection pill right below the search bar.
 */
export function SearchableNumberPicker({
  id,
  label,
  value,
  options,
  placeholder = 'Select...',
  searchPlaceholder = 'Type number...',
  disabled = false,
  allowCustomValue = false,
  customPrefix = '',
  onChange,
}: SearchableNumberPickerProps) {
  const [open, setOpen] = useState(false);
  useScrollLock(open);
  const [query, setQuery] = useState('');
  const [viewportBox, setViewportBox] = useState<{ top: number; height: number } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setViewportBox(null);
      return undefined;
    }

    setQuery('');
    const updateViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setViewportBox({
          top: Math.max(0, Math.round(vv.offsetTop)),
          height: Math.max(240, Math.round(vv.height)),
        });
      } else {
        setViewportBox({
          top: 0,
          height: window.innerHeight,
        });
      }
    };

    updateViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);

    const t = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      window.clearTimeout(t);
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [open]);

  const selectedOption = options.find((o) => o.value === value);
  const displayLabel = selectedOption
    ? selectedOption.label
    : value
      ? `${customPrefix}${value}`.trim()
      : placeholder;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const digitsOnly = q.replace(/\D/g, '');
    return options
      .filter((opt) => {
        const hay = `${opt.label} ${opt.value} ${opt.searchText || ''}`.toLowerCase();
        if (hay.includes(q)) return true;
        if (digitsOnly && hay.includes(digitsOnly)) return true;
        return false;
      })
      .sort((a, b) => {
        if (!digitsOnly) return 0;
        const aExact = a.value.replace(/\D/g, '') === digitsOnly ? 0 : 1;
        const bExact = b.value.replace(/\D/g, '') === digitsOnly ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aStarts = a.value.replace(/\D/g, '').startsWith(digitsOnly) ? 0 : 1;
        const bStarts = b.value.replace(/\D/g, '').startsWith(digitsOnly) ? 0 : 1;
        return aStarts - bStarts;
      });
  }, [options, query]);

  const cleanCustom = query.trim().toUpperCase();
  const canUseCustom =
    allowCustomValue &&
    cleanCustom.length > 0 &&
    !options.some((o) => o.value.toUpperCase() === cleanCustom);

  const quickPickTarget =
    query.trim().length > 0
      ? filtered[0] ?? (canUseCustom ? { value: cleanCustom, label: `${customPrefix}${cleanCustom}`.trim() } : null)
      : null;

  const pickValue = (val: string) => {
    playClickTick();
    onChange(val);
    setOpen(false);
  };

  const maxCardHeight = viewportBox
    ? Math.max(210, Math.min(480, viewportBox.height - 24))
    : undefined;

  return (
    <>
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => {
          playClickTick();
          setOpen(true);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${displayLabel}`}
        className="w-full px-2.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-between gap-1.5 cursor-pointer disabled:opacity-50 kk-morph-btn"
        style={{
          backgroundColor: 'var(--kk-canvas)',
          border: '1px solid var(--kk-border)',
          color: value ? 'var(--kk-ink)' : 'var(--kk-ink-subtle)',
        }}
      >
        <span dir="ltr" className="truncate tabular-nums">
          {displayLabel}
        </span>
        <ChevronDown size={14} className="shrink-0 opacity-70" aria-hidden="true" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-x-0 z-[120] flex items-start sm:items-center justify-center px-3 pb-3 sm:p-4"
            style={{
              top: viewportBox ? `${viewportBox.top}px` : 0,
              height: viewportBox ? `${viewportBox.height}px` : '100dvh',
              paddingTop: 'max(0.75rem, var(--kk-safe-top, 0px))',
            }}
            role="dialog"
            aria-modal="true"
            aria-label={`Search and select ${label}`}
          >
            <div
              className="fixed inset-0"
              style={{ backgroundColor: 'rgba(10, 15, 6, 0.72)' }}
              onClick={() => setOpen(false)}
            />

            <div
              className="relative z-10 w-full sm:max-w-sm flex flex-col overflow-hidden rounded-[28px] kk-picker-solid kk-picker-morph-in"
              style={{
                maxHeight: maxCardHeight ? `${maxCardHeight}px` : '75dvh',
              }}
            >
              <div
                className="p-3.5 sm:p-4 pb-3 space-y-2.5 shrink-0"
                style={{ borderBottom: '1px solid var(--kk-border)' }}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-base font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
                    Select {label}
                  </h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close picker"
                  className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--kk-surface-muted)',
                    color: 'var(--kk-ink)',
                  }}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="relative">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--kk-ink-subtle)' }}
                />
                <input
                  ref={inputRef}
                  type="text"
                  inputMode={allowCustomValue ? 'text' : 'numeric'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (filtered.length > 0) {
                        pickValue(filtered[0].value);
                      } else if (canUseCustom) {
                        pickValue(cleanCustom);
                      }
                    }
                  }}
                  dir="ltr"
                  placeholder={searchPlaceholder}
                  className="w-full ps-9 pe-9 py-2.5 rounded-xl text-base sm:text-sm tabular-nums"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    border: '1px solid var(--kk-border-strong)',
                    color: 'var(--kk-ink)',
                  }}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 cursor-pointer"
                    style={{ color: 'var(--kk-ink-subtle)' }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {quickPickTarget && (
                <button
                  type="button"
                  onClick={() => pickValue(quickPickTarget.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-between cursor-pointer kk-morph-btn"
                  style={{
                    backgroundColor: 'var(--kk-primary)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  <span dir="ltr">Select {quickPickTarget.label}</span>
                  <Check size={15} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2" role="listbox">
              {canUseCustom && quickPickTarget?.value !== cleanCustom && (
                <button
                  type="button"
                  onClick={() => pickValue(cleanCustom)}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-between cursor-pointer"
                  style={{
                    backgroundColor: 'var(--kk-primary)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  <span dir="ltr">
                    Use {customPrefix}
                    {cleanCustom}
                  </span>
                  <Check size={15} aria-hidden="true" />
                </button>
              )}

              {filtered.length === 0 && !canUseCustom ? (
                <p
                  className="py-6 text-center text-xs font-medium"
                  style={{ color: 'var(--kk-ink-subtle)' }}
                >
                  No matching number found.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {filtered.map((opt) => {
                    const selected = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => pickValue(opt.value)}
                        className="min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold tabular-nums flex items-center justify-center gap-1 cursor-pointer kk-morph-btn"
                        style={{
                          backgroundColor: selected
                            ? 'var(--kk-primary)'
                            : 'var(--kk-canvas)',
                          color: selected
                            ? 'var(--kk-primary-contrast)'
                            : 'var(--kk-ink)',
                          border: `1px solid ${selected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                        }}
                      >
                        <span dir="ltr" className="truncate">
                          {opt.label}
                        </span>
                        {selected && <Check size={12} className="shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>,
          document.body
        )}
    </>
  );
}
