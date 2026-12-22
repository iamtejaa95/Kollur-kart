import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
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
    const timer = window.setTimeout(() => setMinAnimDone(true), 2000);
    return () => window.clearTimeout(timer);
  }, []);

  const readyToDismiss = minAnimDone && isDataReady && isOnline;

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
      className={`fixed inset-0 z-[90] flex flex-col items-center justify-center px-6 ${
        exiting ? 'kk-loader-exit' : ''
      }`}
      style={{ backgroundColor: 'var(--kk-canvas)' }}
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
            className="max-w-xs px-4 py-3 rounded-2xl flex flex-col items-center gap-2.5"
            style={{
              backgroundColor: 'var(--kk-surface)',
              border: '1px solid var(--kk-border)',
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            <div className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--kk-status-amber)' }}>
              <WifiOff size={15} aria-hidden="true" />
              <span>Waiting for internet connection...</span>
            </div>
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
