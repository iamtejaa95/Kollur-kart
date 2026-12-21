import { useEffect, useState } from 'react';
import { IMAGES } from '../data/seed';
import type { Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';

interface StepConfig {
  selector: string | null;
  art: string;
}

const STEP_CONFIGS: StepConfig[] = [
  { selector: '[data-coach="language"]', art: IMAGES.artWelcome },
  { selector: '[data-coach="complex"]', art: IMAGES.artDelivery },
  { selector: '[data-coach="search"]', art: IMAGES.artWelcome },
  { selector: '[data-coach="categories"]', art: IMAGES.artHappyCart },
  { selector: '[data-coach="catalog-grid"]', art: IMAGES.artHappyCart },
  { selector: '[data-coach="map-btn"]', art: IMAGES.artDelivery },
  { selector: null, art: IMAGES.artHappyCart }, // Cart card + ₹299 free delivery bar
  { selector: null, art: IMAGES.artDelivery }, // Transparent bill & Cash/QR door payment
  { selector: '[data-tab="orders"]', art: IMAGES.artEmptyOrders },
];

interface CoachmarkOverlayProps {
  dict: Dictionary;
  onFinish: () => void;
}

/**
 * Complete 9-step dimmed coachmark explaining the entire app:
 * homescreen, language, complex/block/door, search, categories, product cards,
 * map directory, cart & ₹299 free-delivery bar, transparent bill & door payment,
 * and live 3-minute order tracker. Every step asks for "OK" to continue.
 */
export function CoachmarkOverlay({ dict, onFinish }: CoachmarkOverlayProps) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const steps = dict.coachSteps;
  const current = steps[step] || steps[0];
  const cfg = STEP_CONFIGS[step] || STEP_CONFIGS[0];

  useEffect(() => {
    const selector = cfg.selector;
    const el = selector ? document.querySelector(selector) : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const measure = () => {
        const box = el.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) {
          setRect(box);
        } else {
          setRect(null);
        }
      };
      measure();
      const id = window.setTimeout(measure, 240);
      window.addEventListener('resize', measure);
      window.addEventListener('scroll', measure, { passive: true });
      return () => {
        window.clearTimeout(id);
        window.removeEventListener('resize', measure);
        window.removeEventListener('scroll', measure);
      };
    }
    setRect(null);
    return undefined;
  }, [cfg.selector, step]);

  const handleOk = () => {
    playClickTick();
    if (step >= steps.length - 1) {
      onFinish();
    } else {
      setStep((s) => s + 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90]"
      role="dialog"
      aria-modal="true"
      aria-label={current.title}
    >
      {/* Dimmed backdrop (keep spotlighted element crisp without blur) */}
      <div
        className={`absolute inset-0 transition-opacity duration-200 ${rect ? '' : 'backdrop-blur-[1px]'}`}
        style={{ backgroundColor: rect ? 'transparent' : 'rgba(38, 25, 17, 0.78)' }}
      />

      {rect && (
        <div
          className="fixed pointer-events-none transition-all duration-200 kk-spot-pulse"
          style={{
            top: Math.max(8, rect.top - 8),
            left: Math.max(8, rect.left - 8),
            width: Math.min(window.innerWidth - 16, rect.width + 16),
            height: rect.height + 16,
            borderRadius: 18,
            backgroundColor: 'transparent',
          }}
        />
      )}

      <div
        className={`fixed inset-x-4 flex justify-center pointer-events-none z-10 pb-safe ${
          rect ? 'bottom-6' : 'inset-y-0 items-center'
        }`}
      >
        <div
          key={step}
          className="pointer-events-auto w-full max-w-md p-5 kk-card-morph-in"
          style={{
            borderRadius: 24,
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow)',
          }}
        >
          <div className="flex items-center justify-between gap-4 mb-2.5">
            <span
              className="text-xs font-semibold tabular-nums"
              style={{ color: 'var(--kk-primary)' }}
            >
              <span dir="ltr">
                {step + 1} / {steps.length}
              </span>
            </span>
            <button
              type="button"
              onClick={onFinish}
              className="text-xs font-medium underline underline-offset-4 cursor-pointer"
              style={{ color: 'var(--kk-ink-muted)' }}
            >
              {dict.coachSkip}
            </button>
          </div>

          <div className="flex justify-center mb-3 kk-sticker-pop">
            <div className="kk-sticker-plate">
              <img
                src={cfg.art}
                alt=""
                aria-hidden="true"
                className="h-24 sm:h-28 w-auto object-contain kk-sticker"
              />
            </div>
          </div>

          <h3 className="text-base font-semibold mb-1.5" style={{ color: 'var(--kk-ink)' }}>
            {current.title}
          </h3>
          <p className="text-sm leading-relaxed mb-4" style={{ color: 'var(--kk-ink-muted)' }}>
            {current.body}
          </p>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1" aria-hidden="true">
              {steps.map((_, idx) => (
                <span
                  key={idx}
                  className="h-1.5 rounded-full transition-all duration-200"
                  style={{
                    width: idx === step ? 18 : 6,
                    backgroundColor: idx === step ? 'var(--kk-primary)' : 'var(--kk-border)',
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={handleOk}
              className="px-6 py-2.5 text-sm font-semibold kk-morph-btn cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              {dict.coachOk}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ContextualSpotlightProps {
  title: string;
  body: string;
  okLabel: string;
  targetSelector?: string;
  onDismiss: () => void;
}

/**
 * Single-step first-time dimmed spotlight shown when a customer visits
 * any new screen/sheet (Map, Product Detail, Cart, Orders).
 */
export function ContextualSpotlight({
  title,
  body,
  okLabel,
  targetSelector,
  onDismiss,
}: ContextualSpotlightProps) {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!targetSelector) {
      setRect(null);
      return undefined;
    }
    const measure = () => {
      const el = document.querySelector(targetSelector);
      if (el) {
        const box = el.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) {
          setRect(box);
          return;
        }
      }
      setRect(null);
    };
    measure();
    const id = window.setTimeout(measure, 180);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('resize', measure);
    };
  }, [targetSelector]);

  return (
    <div
      className="fixed inset-0 z-[95]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`absolute inset-0 ${rect ? '' : 'backdrop-blur-[1px]'}`}
        style={{ backgroundColor: rect ? 'transparent' : 'rgba(38, 25, 17, 0.78)' }}
      />

      {rect && (
        <div
          className="fixed pointer-events-none transition-all duration-200 kk-spot-pulse"
          style={{
            top: Math.max(8, rect.top - 6),
            left: Math.max(8, rect.left - 6),
            width: Math.min(window.innerWidth - 16, rect.width + 12),
            height: Math.min(window.innerHeight - 16, rect.height + 12),
            borderRadius: 20,
            backgroundColor: 'transparent',
          }}
        />
      )}

      <div className="fixed inset-x-4 bottom-6 flex justify-center pointer-events-none z-10 pb-safe">
        <div
          className="pointer-events-auto w-full max-w-sm p-5 kk-card-morph-in space-y-3"
          style={{
            borderRadius: 24,
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow)',
          }}
        >
          <div className="flex justify-center kk-sticker-pop">
            <div className="kk-sticker-plate">
              <img
                src={IMAGES.artHappyCart}
                alt=""
                aria-hidden="true"
                className="h-20 w-auto object-contain kk-sticker"
              />
            </div>
          </div>
          <h3 className="text-base font-semibold" style={{ color: 'var(--kk-ink)' }}>
            {title}
          </h3>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
            {body}
          </p>
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                playClickTick();
                onDismiss();
              }}
              className="px-6 py-2.5 text-sm font-semibold kk-morph-btn cursor-pointer"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              {okLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

