import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { useFirebase } from './FirebaseProvider';
import { playClickTick, playSuccessChime } from '../lib/audio';
import { formatINR } from '../lib/i18n';
import { useScrollLock } from '../lib/useScrollLock';
import {
  DRIVE_FOLDER_NAME,
  WorkspaceAuthError,
  buildWeeklySummaryReport,
  listDriveSummaryFiles,
  syncWeeklySummaryToWorkspace,
  type DriveSummaryFile,
  type SummaryPeriod,
} from '../lib/workspaceSummary';
import type { AppStatePayload } from '../types/schema';

interface WorkspaceWeeklySummaryCardProps {
  state: AppStatePayload;
}

interface PendingConfirmAction {
  mode: 'create' | 'update';
  targetId?: string;
  targetTitle: string;
}

export function WorkspaceWeeklySummaryCard({ state }: WorkspaceWeeklySummaryCardProps) {
  const {
    workspaceAccessToken,
    workspaceConnectedEmail,
    workspaceAuthLoading,
    connectWorkspaceGoogle,
    disconnectWorkspaceGoogle,
  } = useFirebase();

  const [period, setPeriod] = useState<SummaryPeriod>('week');
  const [recentFiles, setRecentFiles] = useState<DriveSummaryFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<{
    spreadsheetUrl: string;
    folderUrl: string;
    title: string;
    action: 'created' | 'updated';
    at: string;
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);
  useScrollLock(Boolean(confirmAction));

  const report = useMemo(() => buildWeeklySummaryReport(state, period), [state, period]);

  const matchingExistingFile = useMemo(() => {
    return recentFiles.find((f) => f.name === report.fileTitle) || null;
  }, [recentFiles, report.fileTitle]);

  const fetchRecentFiles = useCallback(
    async (token: string) => {
      setLoadingFiles(true);
      setErrorMsg(null);
      try {
        const files = await listDriveSummaryFiles(token);
        setRecentFiles(files);
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          disconnectWorkspaceGoogle();
          setRecentFiles([]);
          setErrorMsg('Google connection expired. Please sign in with Google again.');
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load Drive summaries.');
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    [disconnectWorkspaceGoogle]
  );

  useEffect(() => {
    if (workspaceAccessToken) {
      void fetchRecentFiles(workspaceAccessToken);
    } else {
      setRecentFiles([]);
    }
  }, [workspaceAccessToken, fetchRecentFiles]);

  const handleConnect = async () => {
    playClickTick();
    setErrorMsg(null);
    try {
      await connectWorkspaceGoogle();
      playSuccessChime();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    }
  };

  const handleConfirmSync = async () => {
    if (!workspaceAccessToken || !confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setSyncing(true);
    setErrorMsg(null);
    try {
      const result = await syncWeeklySummaryToWorkspace(
        workspaceAccessToken,
        report,
        action.mode === 'update' ? action.targetId : undefined
      );
      setLastSynced({
        spreadsheetUrl: result.spreadsheetUrl,
        folderUrl: result.folderUrl,
        title: report.fileTitle,
        action: result.action,
        at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      playSuccessChime();
      await fetchRecentFiles(workspaceAccessToken);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        disconnectWorkspaceGoogle();
        setRecentFiles([]);
        setErrorMsg('Google connection expired. Please reconnect with Google to sync.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Could not sync weekly summary.');
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section
      data-testid="workspace-weekly-summary-card"
      className="p-5 sm:p-6 rounded-2xl space-y-4"
      style={{
        backgroundColor: 'var(--kk-surface)',
        border: '1px solid var(--kk-border)',
        boxShadow: 'var(--kk-shadow-card-rest)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={18} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
            <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
              Weekly Summary · Google Sheets &amp; Drive
            </h2>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
            Export a formatted 6-tab spreadsheet (Overview, Shop Summary, Rider Cash Ledger, Top Products, Orders Log, Milk Plans) into your{' '}
            <strong>{DRIVE_FOLDER_NAME}</strong> Drive folder.
          </p>
        </div>

        {workspaceAccessToken && (
          <button
            type="button"
            onClick={() => {
              playClickTick();
              disconnectWorkspaceGoogle();
              setLastSynced(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--kk-surface-muted)',
              color: 'var(--kk-ink-muted)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <LogOut size={13} aria-hidden="true" />
            <span>Disconnect</span>
          </button>
        )}
      </div>

      {/* Live Preview Metrics (derived directly from real current app state) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'week' as const, label: 'Last 7 Days' },
              { id: 'all' as const, label: 'All Records' },
            ] as const
          ).map((opt) => {
            const active = period === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  playClickTick();
                  setPeriod(opt.id);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer kk-morph-chip"
                style={{
                  backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-canvas)',
                  color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                  border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
          {report.periodLabel}
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          { label: 'Orders', value: String(report.metrics.totalOrders) },
          { label: 'Delivered', value: String(report.metrics.deliveredOrders) },
          { label: 'Gross Revenue', value: formatINR(report.metrics.grossRevenueInr) },
          { label: 'Cash Pending', value: formatINR(report.metrics.cashPendingInr) },
        ].map((stat) => (
          <div
            key={stat.label}
            className="px-3 py-2.5 rounded-xl"
            style={{
              backgroundColor: 'var(--kk-canvas)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <p className="text-[10px] font-medium" style={{ color: 'var(--kk-ink-subtle)' }}>
              {stat.label}
            </p>
            <p className="text-sm font-bold tabular-nums mt-0.5" style={{ color: 'var(--kk-ink)' }}>
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-xl text-xs font-medium"
          style={{
            backgroundColor: 'var(--kk-status-red-soft)',
            color: 'var(--kk-status-red)',
            border: '1px solid rgba(168, 50, 45, 0.22)',
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Signed-out state: Official Sign in with Google connect card */}
      {!workspaceAccessToken ? (
        <div
          className="p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          style={{
            backgroundColor: 'var(--kk-canvas)',
            border: '1px solid var(--kk-border)',
          }}
        >
          <div className="space-y-1">
            <p className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
              Connect Google Sheets &amp; Google Drive
            </p>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
              Sign in with Google to save weekly spreadsheets to your Drive folder. Access is kept strictly in memory for this session and you confirm every write before it runs.
            </p>
          </div>

          <button
            type="button"
            disabled={workspaceAuthLoading}
            onClick={() => void handleConnect()}
            className="gsi-material-button shrink-0"
          >
            <div className="gsi-material-button-state" />
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: 'block' }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents">
                {workspaceAuthLoading ? 'Connecting…' : 'Sign in with Google'}
              </span>
              <span style={{ display: 'none' }}>Sign in with Google</span>
            </div>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--kk-status-green)' }}>
              <CheckCircle2 size={15} aria-hidden="true" />
              <span className="font-semibold">
                Connected{workspaceConnectedEmail ? ` as ${workspaceConnectedEmail}` : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingFiles}
                onClick={() => {
                  playClickTick();
                  void fetchRecentFiles(workspaceAccessToken);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--kk-canvas)',
                  color: 'var(--kk-ink)',
                  border: '1px solid var(--kk-border)',
                }}
              >
                <RefreshCw size={13} className={loadingFiles ? 'animate-spin' : ''} aria-hidden="true" />
                <span>Refresh Drive</span>
              </button>

              <button
                type="button"
                disabled={syncing}
                onClick={() => {
                  playClickTick();
                  setConfirmAction(
                    matchingExistingFile
                      ? {
                          mode: 'update',
                          targetId: matchingExistingFile.id,
                          targetTitle: matchingExistingFile.name,
                        }
                      : {
                          mode: 'create',
                          targetTitle: report.fileTitle,
                        }
                  );
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60 kk-morph-btn"
                style={{
                  backgroundColor: 'var(--kk-primary)',
                  color: 'var(--kk-primary-contrast)',
                }}
              >
                <FileSpreadsheet size={14} aria-hidden="true" />
                <span>
                  {syncing
                    ? 'Syncing…'
                    : matchingExistingFile
                      ? 'Update This Week’s Sheet'
                      : 'Save Weekly Summary to Sheets'}
                </span>
              </button>
            </div>
          </div>

          {lastSynced && (
            <div
              className="p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--kk-status-green-soft)',
                border: '1px solid rgba(47, 106, 69, 0.2)',
              }}
            >
              <div className="min-w-0">
                <p className="text-xs font-bold truncate" style={{ color: 'var(--kk-status-green)' }}>
                  {lastSynced.action === 'updated' ? 'Updated' : 'Created'}: {lastSynced.title}
                </p>
                <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                  Synced at {lastSynced.at}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={lastSynced.spreadsheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--kk-primary)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  <span>Open Sheet</span>
                  <ExternalLink size={11} aria-hidden="true" />
                </a>
                <a
                  href={lastSynced.folderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    color: 'var(--kk-ink)',
                    border: '1px solid var(--kk-border)',
                  }}
                >
                  <FolderOpen size={11} aria-hidden="true" />
                  <span>Folder</span>
                </a>
              </div>
            </div>
          )}

          {/* Real Google Drive summary spreadsheets list */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
              Recent Saved Summaries in Drive
            </h3>

            {loadingFiles ? (
              <div className="space-y-2" aria-label="Loading Drive summaries">
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className="h-12 rounded-xl kk-shimmer"
                    style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                  />
                ))}
              </div>
            ) : recentFiles.length === 0 ? (
              <p
                className="text-xs py-3 px-3.5 rounded-xl"
                style={{
                  backgroundColor: 'var(--kk-canvas)',
                  color: 'var(--kk-ink-muted)',
                  border: '1px dashed var(--kk-border-strong)',
                }}
              >
                No Kollur Kart weekly summary spreadsheets found in your Drive yet. Click Save Weekly Summary to Sheets to create your first one.
              </p>
            ) : (
              <div className="space-y-2">
                {recentFiles.map((file) => (
                  <div
                    key={file.id}
                    className="px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                        {file.name}
                      </p>
                      {file.modifiedTime && (
                        <p className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                          Updated {new Date(file.modifiedTime).toLocaleString()}
                        </p>
                      )}
                    </div>
                    {file.webViewLink && (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0"
                        style={{
                          backgroundColor: 'var(--kk-primary-soft)',
                          color: 'var(--kk-primary)',
                        }}
                      >
                        <span>Open</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog before creating/updating Sheets & Drive */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Google Sheets and Drive write"
        >
          <div
            className="absolute inset-0 backdrop-blur-xs"
            style={{ backgroundColor: 'var(--kk-backdrop)' }}
            onClick={() => setConfirmAction(null)}
          />
          <div
            className="relative z-10 w-full max-w-md p-5 rounded-3xl space-y-4 kk-card-morph-in"
            style={{
              backgroundColor: 'var(--kk-surface)',
              border: '1px solid var(--kk-border-strong)',
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                {confirmAction.mode === 'update'
                  ? 'Update existing Google Sheet?'
                  : 'Create new weekly Google Sheet?'}
              </h3>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
                {confirmAction.mode === 'update' ? (
                  <>
                    This will clear and rewrite the 6 summary tabs inside{' '}
                    <strong>{confirmAction.targetTitle}</strong> in your Google Drive folder{' '}
                    <strong>{DRIVE_FOLDER_NAME}</strong>.
                  </>
                ) : (
                  <>
                    This will create <strong>{confirmAction.targetTitle}</strong> with 6 tabs (Weekly Overview, Shop Summary, Rider Ledger, Top Products, Orders Log, Milk Plans) inside your{' '}
                    <strong>{DRIVE_FOLDER_NAME}</strong> Drive folder.
                  </>
                )}
              </p>
            </div>

            <div
              className="p-3 rounded-xl text-[11px] space-y-1 tabular-nums"
              style={{
                backgroundColor: 'var(--kk-canvas)',
                border: '1px solid var(--kk-border)',
                color: 'var(--kk-ink-muted)',
              }}
            >
              <div>Period: {report.periodLabel}</div>
              <div>
                Snapshot: {report.metrics.totalOrders} orders · {state.shops.length} shops ·{' '}
                {state.riders.length} riders
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--kk-surface-muted)',
                  color: 'var(--kk-ink)',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSync()}
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer kk-morph-btn"
                style={{
                  backgroundColor: 'var(--kk-primary)',
                  color: 'var(--kk-primary-contrast)',
                }}
              >
                {confirmAction.mode === 'update' ? 'Confirm & Update' : 'Confirm & Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
