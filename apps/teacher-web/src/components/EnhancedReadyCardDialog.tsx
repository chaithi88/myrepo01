'use client';

/**
 * TASK-P2-093b: Enhanced ready-card as one guided screen with two separate user actions:
 * 1. Authorize release, then 2. Confirm physical handoff. Step 2 is enabled only once the
 * server dismissal is release_authorized with a releaseCommitId (server state, so it
 * survives a reload). Nothing auto-chains.
 */
import { enhancedReadyCardButtons } from '@/lib/readyCardHandoff';
import type { DismissalDto } from '@/lib/types';

export function EnhancedReadyCardDialog({
  studentName,
  dismissal,
  online,
  dataStale,
  busy,
  notice,
  error,
  onAuthorize,
  onConfirmPhysical,
  onClose,
}: {
  studentName: string;
  /** Live (server) dismissal row, re-read from the board on every render. */
  dismissal: DismissalDto | null;
  online: boolean;
  dataStale: boolean;
  busy: boolean;
  notice: string | null;
  error: string | null;
  onAuthorize: () => void;
  onConfirmPhysical: () => void;
  onClose: () => void;
}) {
  const b = enhancedReadyCardButtons({ dismissal, online, dataStale, busy });
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="enh-ready-title"
        data-testid="enhanced-ready-card"
        data-auto-chain="false"
        data-step={b.step}
      >
        <h2 id="enh-ready-title">Enhanced release: two separate steps</h2>
        <p>
          Student: <strong>{studentName}</strong> <span className="sim-label">Synthetic</span>
        </p>
        <p className="muted">Visit: {dismissal?.visitId ?? '—'} · server state: {dismissal?.state ?? '—'}</p>
        <p className="muted">
          Electronic authorization alone never means collected. Confirm physical handoff only when
          the student is actually handed over.
        </p>
        {b.blocked ? (
          <div className="banner denied" role="status" data-testid="enhanced-ready-blocked">
            {b.blocked}
          </div>
        ) : null}
        <ol className="actor-list">
          <li data-done={b.step === 'physical' || b.step === 'done' ? 'true' : 'false'}>
            <button
              type="button"
              className="btn primary"
              data-testid="enhanced-ready-authorize"
              disabled={!b.authorizeEnabled}
              onClick={onAuthorize}
            >
              1. Authorize release{b.step === 'physical' || b.step === 'done' ? ' ✓' : ''}
            </button>
          </li>
          <li data-done={b.step === 'done' ? 'true' : 'false'}>
            <button
              type="button"
              className="btn primary"
              data-testid="enhanced-ready-physical"
              disabled={!b.physicalEnabled}
              onClick={onConfirmPhysical}
            >
              2. Confirm physical handoff{b.step === 'done' ? ' ✓' : ''}
            </button>
          </li>
        </ol>
        {notice ? (
          <div className="banner info" role="status" data-testid="enhanced-ready-notice">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="banner error" role="alert" data-testid="enhanced-ready-error">
            {error}
          </div>
        ) : null}
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
