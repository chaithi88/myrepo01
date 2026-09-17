'use client';

import type { OperatingMode } from '@/lib/types';

export function HandoffConfirmDialog({
  studentName,
  visitId,
  mode,
  busy,
  onConfirm,
  onCancel,
}: {
  studentName: string;
  visitId: string;
  mode: OperatingMode;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const modeLabel = mode === 'ENHANCED_SECURITY' ? 'Enhanced Security Mode' : 'Standard Mode';
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="handoff-confirm-title"
      >
        <h2 id="handoff-confirm-title">Confirm physical handoff</h2>
        <p>
          Student: <strong>{studentName}</strong> <span className="sim-label">Synthetic</span>
        </p>
        <p className="muted">Visit: {visitId}</p>
        <p>
          Mode: <strong>{modeLabel}</strong> (server-pinned — not changeable here)
        </p>
        <p className="muted">
          Ready ≠ collected. This confirms physical handoff under school procedure. Staging /
          ready remain separate from this commit.
        </p>
        {mode === 'ENHANCED_SECURITY' ? (
          <div className="banner normal">
            Enhanced Security Mode: confirm only after QR validate → reserve → commit-consumption
            when using a delegation grant. Physical handoff is separate from consume. QR validated ≠
            durable permission. Vehicle match ≠ driver identity. Simulated only.
          </div>
        ) : null}
        <div className="actions">
          <button type="button" className="btn primary" disabled={busy} onClick={onConfirm}>
            {busy ? 'Committing…' : 'Confirm handoff'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
