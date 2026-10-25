import { OAKRIDGE, STUDENT_LABELS } from '../api/oakridge.js';
import type { DismissalDto, VisitDto } from '../api/types.js';
import { dismissalOutcomeView } from '../lib/dismissalOutcome.js';
import { holdView } from '../lib/holdVisibility.js';

function toneClass(tone: ReturnType<typeof dismissalOutcomeView>['tone']): string {
  switch (tone) {
    case 'ok':
      return 'badge badge--ok';
    case 'done':
      return 'badge badge--outcome-done';
    case 'progress':
      return 'badge badge--outcome-progress';
    case 'held':
      return 'badge badge--bad';
    default:
      return 'badge badge--standard';
  }
}

export function VisitCard(props: {
  visit: VisitDto;
  enhanced: boolean;
  selected: boolean;
  onToggle: () => void;
  dismissals?: DismissalDto[];
}) {
  const v = props.visit;
  const family =
    v.familyId === OAKRIDGE.familyId || v.vehicleId === OAKRIDGE.vehicleId
      ? OAKRIDGE.familyLabel
      : v.familyId ?? 'Family (unknown)';
  const vehicle =
    v.vehicleId === OAKRIDGE.vehicleId
      ? `${OAKRIDGE.vehiclePlate} (vehicle recognized)`
      : v.vehicleId
        ? `Vehicle ${v.vehicleId.slice(0, 8)}…`
        : 'Vehicle unresolved';

  const related = (props.dismissals ?? []).filter((d) => d.visitId === v.visitId);
  const isEnhancedJordanVisit = v.visitId === OAKRIDGE.visitOakEnhanced;

  return (
    <article className="card" data-testid={`visit-${v.visitId}`}>
      <div className="card__title">
        <label>
          {v.state === 'queued' ? (
            <input type="checkbox" checked={props.selected} onChange={props.onToggle} />
          ) : null}{' '}
          {family}
        </label>
      </div>
      <div className="card__row">
        <span>{vehicle}</span>
        <span>Lane {v.laneId ?? '—'}</span>
        <span>State {v.state}</span>
        <span>v{v.version}</span>
      </div>
      <div className="card__row">
        Students:{' '}
        {v.studentIds.map((id) => STUDENT_LABELS[id] ?? id.slice(0, 8)).join(', ') || '—'}
      </div>
      <div className="hint">
        Association: vehicle recognition is <strong>not</strong> driver authorization.
      </div>
      {props.enhanced ? (
        <div className="card__row enhanced-meta" data-testid={`visit-enhanced-meta-${v.visitId}`}>
          <span className="hint">
            Driver verification: not on Live snapshot (server checks at authorize-release; seeded
            verification may exist for visit)
          </span>
          <span className="hint">
            {/* P2-096: party-neutral. A guardian or a delegate can be the recorded party; the
                snapshot carries no party, so the RCC names neither and assumes no delegation. */}
            {isEnhancedJordanVisit || related.length > 0
              ? 'Enhanced release: handoff needs a committed release for the recorded arriving party (guardian or delegate; not shown here). Student outcome below (commit ≠ handoff ≠ physical).'
              : 'Enhanced release: no linked dismissal on this visit yet'}
          </span>
        </div>
      ) : null}
      {related.length > 0 ? (
        <div className="student-outcomes" data-testid={`visit-outcomes-${v.visitId}`}>
          <h3 className="hint">Student outcomes (Parent-aligned)</h3>
          {related.map((d) => {
            const outcome = dismissalOutcomeView(d);
            return (
              <div
                key={d.dismissalId}
                className="card__row"
                data-testid={`outcome-${d.dismissalId}`}
                data-dismissal-state={d.state}
                data-broad-status={outcome.broad ?? ''}
              >
                <span>
                  {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)} · v{d.version}
                </span>
                <span className={toneClass(outcome.tone)} title={outcome.domainLabel}>
                  {outcome.state}
                </span>
                <span className="hint">{outcome.domainLabel}</span>
                <span className="badge badge--ok">{outcome.broadLabel}</span>
                {holdView(d) ? (
                  <span className="tag-held" data-testid={`hold-detail-${d.dismissalId}`}>
                    {holdView(d)!.text}
                  </span>
                ) : null}
                {d.state === 'release_authorized' && d.releaseCommitId ? (
                  <span className="hint" title={d.releaseCommitId}>
                    releaseCommitId set (handoff mint)
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : props.enhanced ? (
        <p className="hint">No dismissals linked to this visit in snapshot yet.</p>
      ) : null}
    </article>
  );
}
