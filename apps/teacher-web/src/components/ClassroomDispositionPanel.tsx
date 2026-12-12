'use client';

/**
 * TASK-P2-131t — classroom disposition actions (absent / bus / walker).
 * Offers actions only for rows `dispositionEligibility` allows (classroom_staff, assigned
 * classroom, `expected` / `staging_requested`, not held / retained / final). Shows only the
 * server outcome: success is the row the server returned; errors come from the server code.
 * No undo / correction control (Q2 OPEN — fail-closed default).
 */
import { useState } from 'react';
import {
  actionButtonLabel,
  DISPOSITION_EFFECT_NOTE,
  DISPOSITION_REASON_CODES,
  DISPOSITION_REASON_LABELS,
  dispositionEligibility,
  isDispositionReasonCode,
  recordedDisposition,
  recordedDispositionLabel,
  type DispositionKind,
  type DispositionReasonCode,
} from '@/lib/classroomDisposition';
import { studentDisplay } from '@/lib/synthetic-roster';
import type { DismissalDto } from '@/lib/types';

export function ClassroomDispositionPanel({
  rows,
  roles,
  assignedClassroomIds,
  online,
  busyId,
  errors,
  onRecord,
  notice = null,
  initialConfirm = null,
}: {
  /** Rows already projected to the selected assigned classroom (projectClassroomBoard). */
  rows: readonly DismissalDto[];
  roles: readonly string[];
  assignedClassroomIds: readonly string[];
  online: boolean;
  busyId: string | null;
  errors: Record<string, string>;
  onRecord: (d: DismissalDto, kind: DispositionKind, reasonCode?: DispositionReasonCode) => void;
  /** Last server outcome (success label from the response row, or the refusal copy). */
  notice?: { tone: 'ok' | 'error'; text: string } | null;
  /** Test hook: render with a confirmation already open. */
  initialConfirm?: { dismissalId: string; kind: DispositionKind } | null;
}) {
  const [confirm, setConfirm] = useState<{ dismissalId: string; kind: DispositionKind } | null>(
    initialConfirm,
  );
  const [reason, setReason] = useState<string>('');
  const ctx = { roles, assignedClassroomIds };
  const actionable = rows
    .map((d) => ({ d, elig: dispositionEligibility(d, ctx) }))
    .filter((x) => x.elig.ok);
  const recorded = rows
    .map((d) => ({ d, kind: recordedDisposition(d) }))
    .filter((x): x is { d: DismissalDto; kind: DispositionKind } => x.kind !== null);

  if (!roles.includes('classroom_staff')) return null;

  return (
    <section className="panel" data-testid="disposition-panel">
      <h3>Record absent / bus / walker</h3>
      <p className="muted" data-testid="disposition-note">
        {DISPOSITION_EFFECT_NOTE} Bus and walker must match today&apos;s pickup plan; the server
        checks it.
      </p>
      {notice ? (
        <div
          className={`banner ${notice.tone === 'ok' ? 'normal' : 'error'}`}
          role={notice.tone === 'ok' ? 'status' : 'alert'}
          data-testid="disposition-notice"
        >
          {notice.text}
        </div>
      ) : null}
      {actionable.length === 0 ? (
        <p className="muted" data-testid="disposition-none">
          No students in this classroom can take a disposition right now.
        </p>
      ) : (
        <ul className="disposition-list">
          {actionable.map(({ d, elig }) => {
            const busy = busyId === d.dismissalId;
            const open = confirm?.dismissalId === d.dismissalId ? confirm : null;
            const name = studentDisplay(d.studentId).displayName;
            return (
              <li key={d.dismissalId} data-testid={`disposition-row-${d.dismissalId}`}>
                <strong>{name}</strong> <span className="sim-label">Synthetic</span>{' '}
                <span className="chip pending">{d.state}</span>
                {busy ? (
                  <span className="chip" data-testid="disposition-pending">
                    Sending…
                  </span>
                ) : null}
                <div className="actions">
                  {open ? (
                    <>
                      <span data-testid="disposition-confirm">
                        {actionButtonLabel(open.kind)} for {name}? It can&apos;t be corrected here.
                      </span>{' '}
                      <label htmlFor={`disposition-reason-${d.dismissalId}`} className="muted">
                        Reason (optional)
                      </label>{' '}
                      <select
                        id={`disposition-reason-${d.dismissalId}`}
                        className="session-select"
                        data-testid="disposition-reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      >
                        <option value="">No reason code</option>
                        {DISPOSITION_REASON_CODES.map((c) => (
                          <option key={c} value={c}>
                            {DISPOSITION_REASON_LABELS[c]}
                          </option>
                        ))}
                      </select>{' '}
                      <button
                        type="button"
                        className="btn primary"
                        disabled={!online || busy}
                        data-testid="disposition-confirm-button"
                        onClick={() => {
                          setConfirm(null);
                          const chosen = reason;
                          setReason('');
                          onRecord(d, open.kind, isDispositionReasonCode(chosen) ? chosen : undefined);
                        }}
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() => {
                          setConfirm(null);
                          setReason('');
                        }}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    (elig.ok ? elig.methods : []).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        className="btn"
                        disabled={!online || busy}
                        data-testid={`disposition-${kind}`}
                        title={!online ? 'Offline — mutations blocked' : undefined}
                        onClick={() => setConfirm({ dismissalId: d.dismissalId, kind })}
                      >
                        {actionButtonLabel(kind)}
                      </button>
                    ))
                  )}
                </div>
                {errors[d.dismissalId] ? (
                  <div className="banner error" role="alert" data-testid="disposition-error">
                    {errors[d.dismissalId]}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <h4>Recorded dispositions</h4>
      <ul data-testid="disposition-recorded">
        {recorded.map(({ d, kind }) => (
          <li key={d.dismissalId}>
            {studentDisplay(d.studentId).displayName} · {recordedDispositionLabel(kind)}
            {errors[d.dismissalId] ? (
              <div className="banner error" role="alert">
                {errors[d.dismissalId]}
              </div>
            ) : null}
          </li>
        ))}
        {recorded.length === 0 ? <li className="muted">None</li> : null}
      </ul>
    </section>
  );
}
