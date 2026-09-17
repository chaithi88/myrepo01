'use client';

import { useState } from 'react';

export function HoldReasonDialog({
  studentName,
  busy,
  onConfirm,
  onCancel,
}: {
  studentName: string;
  busy: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hold-reason-title"
      >
        <h2 id="hold-reason-title">Mark held</h2>
        <p>
          Student: <strong>{studentName}</strong> <span className="sim-label">Synthetic</span>
        </p>
        <p className="muted">
          Hold ≠ collected. Student stays on the classroom board under supervision until resolved.
          Success only after server confirms.
        </p>
        <label htmlFor="hold-reason">
          Reason <span className="muted">(optional but recommended)</span>
        </label>
        <textarea
          id="hold-reason"
          className="reason-input"
          rows={3}
          value={reason}
          disabled={busy}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Sibling delay / waiting on office (synthetic)"
        />
        <div className="actions">
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={() => onConfirm(trimmed || 'Teacher hold')}
          >
            {busy ? 'Holding…' : 'Confirm hold'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
