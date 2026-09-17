'use client';

import { HOLD_API_AVAILABLE } from '@/lib/api';
import { studentDisplay } from '@/lib/synthetic-roster';
import type { DismissalDto } from '@/lib/types';

export function DismissalCard({
  dismissal,
  workspace,
  online,
  busy,
  error,
  onAcknowledge,
  onReady,
  onHandoff,
}: {
  dismissal: DismissalDto;
  workspace: 'classroom' | 'pickup';
  online: boolean;
  busy: boolean;
  error?: string | null;
  onAcknowledge?: () => void;
  onReady?: () => void;
  onHandoff?: () => void;
}) {
  const stu = studentDisplay(dismissal.studentId);
  const staging =
    dismissal.state === 'staging_requested' ||
    dismissal.state === 'staging_acknowledged' ||
    dismissal.state === 'ready_for_pickup';
  const canAck = workspace === 'classroom' && dismissal.state === 'staging_requested';
  const canReady = workspace === 'classroom' && dismissal.state === 'staging_acknowledged';
  const canHandoff =
    workspace === 'pickup' &&
    (dismissal.state === 'ready_for_pickup' || dismissal.state === 'release_authorized');

  return (
    <article className={`student-card ${staging ? 'highlight' : ''}`}>
      <div>
        <strong>{stu.displayName}</strong>{' '}
        <span className="sim-label">Synthetic</span>
      </div>
      <div className="muted">
        {stu.classroomId} · grade {stu.grade} · pickup vehicle/visit linked when staged
      </div>
      <div>
        <span className={`chip ${dismissal.state === 'handed_over' ? 'physical' : 'pending'}`}>
          {dismissal.state}
        </span>{' '}
        <span className="chip">v{dismissal.version}</span>
      </div>
      {dismissal.visitId ? <div className="muted">Visit {dismissal.visitId.slice(0, 8)}…</div> : null}
      {error ? <div className="banner error">{error}</div> : null}

      <div className="actions">
        {workspace === 'classroom' ? (
          <>
            <button
              type="button"
              className="btn primary"
              disabled={!canAck || !online || busy}
              onClick={onAcknowledge}
              title={!online ? 'Offline — mutations blocked' : undefined}
            >
              Acknowledge staging
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!canReady || !online || busy}
              onClick={onReady}
            >
              Mark ready
            </button>
            <button
              type="button"
              className="btn"
              disabled
              title={
                HOLD_API_AVAILABLE
                  ? undefined
                  : 'OPEN gap: cloud-api has no POST …/hold (domain supports hold)'
              }
            >
              Mark held (unavailable)
            </button>
          </>
        ) : null}
        {workspace === 'pickup' ? (
          <button
            type="button"
            className="btn primary"
            disabled={!canHandoff || !online || busy || !dismissal.visitId}
            onClick={onHandoff}
          >
            {dismissal.state === 'release_authorized'
              ? 'Confirm physical handoff'
              : 'Authorize + confirm handoff'}
          </button>
        ) : null}
      </div>
      {!HOLD_API_AVAILABLE && workspace === 'classroom' ? (
        <p className="muted">
          Held-with-reason disabled: no hold mutation route on cloud-api yet (document OPEN gap).
        </p>
      ) : null}
    </article>
  );
}
