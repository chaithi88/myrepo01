import { OAKRIDGE, STUDENT_LABELS } from '../api/oakridge.js';
import type { VisitDto } from '../api/types.js';

export function VisitCard(props: {
  visit: VisitDto;
  enhanced: boolean;
  selected: boolean;
  onToggle: () => void;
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
        <div className="card__row">
          <span>Driver verification: not recorded on card (see Exceptions)</span>
          <span>Delegation: n/a (RG-011 deferred)</span>
        </div>
      ) : null}
    </article>
  );
}
