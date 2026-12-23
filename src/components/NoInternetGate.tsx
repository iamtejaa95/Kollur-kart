import { RefreshCw, WifiOff } from 'lucide-react';
import noInternetArt from '../assets/images/sticker_no_internet.png?inline';

interface NoInternetGateProps {
  onRetry: () => void;
  checking?: boolean;
}

/**
 * Fullscreen blocking overlay shown whenever internet or server connectivity drops.
 * Ensures Kollur Kart is strictly online-only so residents never see stale prices or fake orders.
 */
export function NoInternetGate({ onRetry, checking = false }: NoInternetGateProps) {
  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-6 pt-safe pb-safe"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="kk-offline-title"
      aria-describedby="kk-offline-desc"
      style={{
        zIndex: 9999,
        backgroundColor: 'var(--kk-canvas)',
        backgroundImage: 'var(--kk-paper-grain)',
      }}
    >
      <div
        className="w-full max-w-sm rounded-3xl p-6 sm:p-7 text-center space-y-5 kk-card-morph-in"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border-strong)',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div className="flex justify-center pt-1">
          <div className="kk-sticker-plate">
            <img
              src={noInternetArt}
              alt="Sleepy kitten next to a disconnected plug"
              className="h-36 sm:h-40 w-auto object-contain kk-sticker"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--kk-status-amber-soft)',
              color: 'var(--kk-status-amber)',
            }}
          >
            <WifiOff size={13} aria-hidden="true" />
            <span>Offline Mode Disabled</span>
          </div>

          <h1
            id="kk-offline-title"
            className="text-xl font-bold tracking-tight"
            style={{ color: 'var(--kk-ink)' }}
          >
            No Internet Connection
          </h1>

          <p
            id="kk-offline-desc"
            className="text-xs sm:text-sm leading-relaxed"
            style={{ color: 'var(--kk-ink-muted)' }}
          >
            Kollur Kart needs live internet to sync shop stock, prices, and doorstep delivery updates. Turn on Wi-Fi or mobile data to continue.
          </p>
        </div>

        <button
          type="button"
          onClick={onRetry}
          disabled={checking}
          className="kk-morph-btn w-full py-3.5 px-5 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-65"
          style={{
            backgroundColor: 'var(--kk-primary)',
            color: 'var(--kk-primary-contrast)',
          }}
        >
          <RefreshCw size={16} className={checking ? 'animate-spin' : ''} aria-hidden="true" />
          <span>{checking ? 'Checking Connection...' : 'Retry Connection'}</span>
        </button>
      </div>
    </div>
  );
}
