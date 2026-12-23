import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import noInternetArt from '../assets/images/sticker_no_internet.png?inline';
import { KolluruLogo } from './KolluruLogo';

interface ColdStartLoaderProps {
  isDataReady: boolean;
  isOnline: boolean;
  onRetryConnection: () => void;
  onDone: () => void;
}

/**
 * Cold-start loader that stays visible until:
 * 1) the card-deck splash animation completes,
 * 2) initial app bootstrap/loading completes, and
 * 3) an active internet connection is present.
 */
export function ColdStartLoader({
  isDataReady,
  isOnline,
  onRetryConnection,
  onDone,
}: ColdStartLoaderProps) {
  const [minAnimDone, setMinAnimDone] = useState(false);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setMinAnimDone(true), 1400);
    return () => window.clearTimeout(timer);
  }, []);

  const readyToDismiss = minAnimDone && isOnline;

  useEffect(() => {
    if (isOnline) return;
    const id = window.setInterval(onRetryConnection, 2500);
    return () => window.clearInterval(id);
  }, [isOnline, onRetryConnection]);

  useEffect(() => {
    if (!readyToDismiss) return;
    setExiting(true);
    const doneTimer = window.setTimeout(onDone, 320);
    return () => window.clearTimeout(doneTimer);
  }, [readyToDismiss, onDone]);

  return (
    <div
      className={`fixed inset-0 flex flex-col items-center justify-center px-6 ${
        exiting ? 'kk-loader-exit' : ''
      }`}
      style={{ zIndex: 9999, backgroundColor: 'var(--kk-canvas)' }}
      aria-label="Loading Kollur Kart"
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
            Kollur Kart
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-col items-center gap-3 text-center min-h-[72px]">
        {!isOnline ? (
          <div
            className="max-w-xs px-5 py-4 rounded-3xl flex flex-col items-center gap-2.5 kk-card-morph-in"
            style={{
              backgroundColor: 'var(--kk-surface)',
              border: '1px solid var(--kk-border-strong)',
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            <img
              src={noInternetArt}
              alt="Sleepy kitten next to a disconnected plug"
              className="h-24 w-auto object-contain kk-sticker"
            />
            <div className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--kk-status-amber)' }}>
              <WifiOff size={15} aria-hidden="true" />
              <span>No internet connection</span>
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
              Turn on Wi-Fi or mobile data to open Kollur Kart.
            </p>
            <button
              type="button"
              onClick={onRetryConnection}
              className="kk-morph-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>Retry Connection</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
            <RefreshCw size={13} className="animate-spin" aria-hidden="true" />
            <span>
              {isDataReady ? 'Opening Kollur Kart...' : 'Loading neighborhood stores...'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
