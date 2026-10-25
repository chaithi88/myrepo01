import type { SchoolDateResult } from '../lib/schoolDate.js';

/** P2-096: explicit "school timezone unknown" state beside Open / start session. */
export function SchoolDateNotice(props: { result: SchoolDateResult }) {
  if (props.result.ok) {
    return (
      <span className="hint" data-testid="school-date">
        School date {props.result.schoolDate} ({props.result.timeZone})
      </span>
    );
  }
  return (
    <span className="prereq" role="status" data-testid="school-timezone-unavailable">
      {props.result.code}: {props.result.message}
    </span>
  );
}
