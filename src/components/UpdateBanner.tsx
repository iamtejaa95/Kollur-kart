import { Download, X } from 'lucide-react';
import { playClickTick } from '../lib/audio';
import { isAndroidWebViewRuntime } from '../lib/upi';

interface UpdateBannerProps {
  latestVersion: string;
  updateUrl: string;
  notes?: string;
  onDismiss: () => void;
}

/**
 * Dismissible in-app update banner shown automatically when a newer GitHub release version is detected.
 */
export function UpdateBanner({ latestVersion, updateUrl, notes, onDismiss }: UpdateBannerProps) {
  const handleDownloadClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    playClickTick();
    if (!updateUrl) return;
    if (isAndroidWebViewRuntime()) {
      e.preventDefault();
      window.location.href = updateUrl;
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[86px] md:bottom-6 inset-x-4 md:inset-x-auto md:start-6 z-40 max-w-md kk-card-morph-in"
    >
      <div
        className="p-3.5 rounded-2xl flex items-start gap-3"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1.5px solid var(--kk-primary)',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
          style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)' }}
        >
          <Download size={18} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
            New update available · v{latestVersion}
          </p>
          <p className="text-[11px] leading-snug" style={{ color: 'var(--kk-ink-muted)' }}>
            {notes?.trim() || 'Tap below to download the latest Kollur Kart APK.'}
          </p>
          {updateUrl && (
            <a
              href={updateUrl}
              target="_blank"
              rel="noopener noreferrer"
              download="kollur-kart.apk"
              onClick={handleDownloadClick}
              className="inline-flex items-center gap-1.5 mt-1 px-3 py-1.5 rounded-xl text-[11px] font-semibold kk-morph-btn"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              <Download size={12} aria-hidden="true" />
              <span>Download &amp; Install APK</span>
            </a>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            playClickTick();
            onDismiss();
          }}
          aria-label="Dismiss update notice"
          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
          style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink-muted)' }}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
