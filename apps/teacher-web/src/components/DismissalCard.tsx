'use client';

import { dismissalCanHold, dismissalCanRetain, isHeldDismissal, isRetainedDismissal } from '@/lib/eligibility';
import { supervisionView } from '@/lib/holdDisplay';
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
  onHold,
  onRetain,
  onHandoff,
}: {
  dismissal: DismissalDto;
  workspace: 'classroom' | 'pickup';
  online: boolean;
  busy: boolean;
  error?: string | null;
  onAcknowledge?: () => void;
  onReady?: () => void;
  onHold?: () => void;
  onRetain?: () => void;
  onHandoff?: () => void;
}) {
  const stu = studentDisplay(dismissal.studentId);
  const held = isHeldDismissal(dismissal);
  const retained = isRetainedDismissal(dismissal);
  const supervision = supervisionView(dismissal);
  const staging =
    dismissal.state === 'staging_requested' ||
    dismissal.state === 'staging_acknowledged' ||
    dismissal.state === 'ready_for_pickup' ||
    held ||
    retained;
  const canAck = workspace === 'classroom' && dismissal.state === 'staging_requested';
  const canReady = workspace === 'classroom' && dismissal.state === 'staging_acknowledged';
  const holdElig = dismissalCanHold(dismissal);
  const retainElig = dismissalCanRetain(dismissal);
  const canHold = workspace === 'classroom' && holdElig.ok;
  const canRetain =
    (workspace === 'classroom' || workspace === 'pickup') && retainElig.ok;
  const canHandoff =
    workspace === 'pickup' &&
    (dismissal.state === 'ready_for_pickup' || dismissal.state === 'release_authorized');

  const cardClass = [
    'student-card',
    staging ? 'highlight' : '',
    held ? 'held' : '',
    retained ? 'retained' : '',
  ]
    .filter(Boolean)
    .join(' ');

  let stateChipClass = 'pending';
  if (dismissal.state === 'handed_over') stateChipClass = 'physical';
  else if (held) stateChipClass = 'held';
  else if (retained) stateChipClass = 'retained';

  return (
    <article className={cardClass}>
      <div>
        <strong>{stu.displayName}</strong>{' '}
        <span className="sim-label">Synthetic</span>
      </div>
      <div className="muted">
        {dismissal.classroomId?.trim() || 'classroom not on dismissal'} · grade {stu.grade} · pickup vehicle/visit linked when staged
      </div>
      <div>
        <span className={`chip ${stateChipClass}`}>{dismissal.state}</span>{' '}
        <span className="chip">v{dismissal.version}</span>
        {supervision.kind === 'held' ? <span className="chip held">{supervision.label}</span> : null}
        {supervision.kind === 'retained' ? (
          <span className="chip retained">{supervision.label}</span>
        ) : null}
      </div>
      {dismissal.visitId ? <div className="muted">Visit {dismissal.visitId.slice(0, 8)}…</div> : null}
      {supervision.kind === 'retained' ? (
        <div
          className={supervision.safeDisposition.kind === 'known' ? 'muted' : 'muted detail-unavailable'}
          data-testid="safe-disposition"
        >
          {supervision.safeDisposition.kind === 'known'
            ? `Safe disposition: ${supervision.safeDisposition.text}`
            : supervision.safeDisposition.text}
        </div>
      ) : null}
      {supervision.kind !== 'none' ? (
        <div
          className={supervision.reason.kind === 'known' ? 'muted' : 'muted detail-unavailable'}
          data-testid="hold-reason"
        >
          {supervision.reason.kind === 'known' ? `Reason: ${supervision.reason.text}` : supervision.reason.text}
        </div>
      ) : dismissal.reason ? (
        <div className="muted">Reason: {dismissal.reason}</div>
      ) : null}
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
              className="btn danger"
              disabled={!canHold || !online || busy}
              onClick={onHold}
              title={
                !holdElig.ok
                  ? holdElig.reason
                  : !online
                    ? 'Offline — mutations blocked'
                    : 'POST /v1/dismissals/:id/hold'
              }
            >
              Mark held
            </button>
            <button
              type="button"
              className="btn"
              disabled={!canRetain || !online || busy}
              onClick={onRetain}
              title={
                !retainElig.ok
                  ? retainElig.reason
                  : 'POST /v1/dismissals/:id/retain — supervised leftover, not collected'
              }
            >
              Retain (not collected)
            </button>
          </>
        ) : null}
        {workspace === 'pickup' ? (
          <>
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
            <button
              type="button"
              className="btn"
              disabled={!canRetain || !online || busy}
              onClick={onRetain}
              title={
                !retainElig.ok
                  ? retainElig.reason
                  : 'Retain supervised leftover — never marks collected'
              }
            >
              Retain (not collected)
            </button>
          </>
        ) : null}
      </div>
    </article>
  );
}
