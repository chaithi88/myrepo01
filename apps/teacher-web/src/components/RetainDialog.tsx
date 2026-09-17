'use client';

import { useState } from 'react';

const DISPOSITIONS = [
  { value: 'office_supervised', label: 'Office supervised (not collected)' },
  { value: 'classroom_supervised', label: 'Classroom supervised (not collected)' },
  { value: 'aftercare_supervised', label: 'Aftercare supervised (not collected)' },
] as const;

export function RetainDialog({
  studentName,
  defaultStaffId,
  defaultStaffLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  studentName: string;
  defaultStaffId: string;
  defaultStaffLabel: string;
  busy: boolean;
  onConfirm: (payload: {
    reason: string;
    responsibleStaffId: string;
    safeDisposition: string;
  }) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [safeDisposition, setSafeDisposition] = useState<string>(DISPOSITIONS[0].value);
  const [responsibleStaffId, setResponsibleStaffId] = useState(defaultStaffId);
  const trimmed = reason.trim();
  const canSubmit = trimmed.length > 0 && responsibleStaffId.trim().length > 0;

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="retain-title"
      >
        <h2 id="retain-title">Retain (supervised leftover)</h2>
        <p>
          Student: <strong>{studentName}</strong> <span className="sim-label">Synthetic</span>
        </p>
        <div className="banner normal">
          Retain ≠ collected / handed over. Student remains visible and supervised. Server maps to{' '}
          <code>dismissed_other_method</code> with disposition <code>retained</code>.
        </div>
        <label htmlFor="retain-reason">Reason (required)</label>
        <textarea
          id="retain-reason"
          className="reason-input"
          rows={3}
          value={reason}
          disabled={busy}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Parent delayed — keep supervised in classroom (synthetic)"
        />
        <label htmlFor="retain-disposition">Safe disposition</label>
        <select
          id="retain-disposition"
          className="session-select"
          value={safeDisposition}
          disabled={busy}
          onChange={(e) => setSafeDisposition(e.target.value)}
        >
          {DISPOSITIONS.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
        <label htmlFor="retain-staff">Responsible staff</label>
        <input
          id="retain-staff"
          className="reason-input"
          value={responsibleStaffId}
          disabled={busy}
          onChange={(e) => setResponsibleStaffId(e.target.value)}
          aria-describedby="retain-staff-hint"
        />
        <p id="retain-staff-hint" className="muted">
          Defaults to signed-in actor: {defaultStaffLabel}
        </p>
        <div className="actions">
          <button
            type="button"
            className="btn primary"
            disabled={busy || !canSubmit}
            onClick={() =>
              onConfirm({
                reason: trimmed,
                responsibleStaffId: responsibleStaffId.trim(),
                safeDisposition,
              })
            }
          >
            {busy ? 'Retaining…' : 'Confirm retain (not collected)'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
