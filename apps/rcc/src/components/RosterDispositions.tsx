import type { DismissalDto } from '../api/types.js';
import { STUDENT_LABELS } from '../api/oakridge.js';
import { DISPOSITION_NOT_RELEASE_NOTE, dispositionKind, dispositionLabel } from '../lib/dispositions.js';
import { remainingStateWords } from '../lib/remainingStudents.js';
import { holdView } from '../lib/holdVisibility.js';
import { isAvailableForCarPickup } from '../lib/releaseAccounting.js';

/** Plain words for one roster row, for Live and the reconciliation list. */
export function rosterRowWords(d: DismissalDto): string {
  const disp = dispositionLabel(d);
  if (disp) return disp;
  if (d.state === 'handed_over') return 'Handed over (vehicle pickup release)';
  if (d.state === 'held') return holdView(d)?.text ?? 'Held (not collected; not released)';
  return `${remainingStateWords(d.state)} (needs a final disposition before close)`;
}

export function studentLabel(studentId: string): string {
  return STUDENT_LABELS[studentId] ?? studentId.slice(0, 8);
}

/**
 * P2-131r: read-only roster rows, including students with no car visit (rows provisioned at session
 * start, ADR-014 R2) and absent / bus / walker dispositions. No recording control (Q1 OPEN).
 * Dispositions are shown as dispositions, never as releases, and never offer car pickup.
 */
export function RosterDispositions(props: {
  dismissals: readonly DismissalDto[];
  /** Only rows that match. Default: rows with no car visit plus every absent / bus / walker row. */
  filter?: (d: DismissalDto) => boolean;
  testId?: string;
  title?: string;
}) {
  const filter =
    props.filter ?? ((d: DismissalDto) => d.visitId == null || d.state === 'absent' || d.state === 'dismissed_other_method');
  const rows = props.dismissals.filter(filter);
  const testId = props.testId ?? 'roster-dispositions';
  return (
    <section data-testid={testId} aria-label={props.title ?? 'Students without a car visit and dispositions'}>
      <h3 className="hint">{props.title ?? 'Students without a car visit, and dispositions'}</h3>
      <p className="hint" data-testid={`${testId}-note`}>
        {DISPOSITION_NOT_RELEASE_NOTE}
      </p>
      {rows.length === 0 ? (
        <p className="hint" data-testid={`${testId}-empty`}>
          None in the loaded snapshot.
        </p>
      ) : (
        <ul>
          {rows.map((d) => {
            const kind = dispositionKind(d);
            return (
              <li
                key={d.dismissalId}
                data-testid={`roster-row-${d.dismissalId}`}
                data-dismissal-state={d.state}
                data-disposition={kind ?? ''}
                data-car-pickup={isAvailableForCarPickup(d.state) ? 'available' : 'unavailable'}
                data-counts-as-release={d.state === 'handed_over' ? 'yes' : 'no'}
              >
                {studentLabel(d.studentId)} · v{d.version}: {rosterRowWords(d)}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
