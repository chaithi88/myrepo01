import type { AuditEntry } from '../lib/auditTrail.js';

/** Server and client-observed audit rows. Success is a server outcome, not a local guess. */
export function AuditStrip(props: { rows: readonly AuditEntry[] }) {
  if (props.rows.length === 0) {
    return (
      <p className="hint" data-testid="audit-empty">
        No audit rows yet. An empty strip is not a successful export.
      </p>
    );
  }
  return (
    <table className="audit-table" data-testid="audit-table">
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>What</th>
          <th>Outcome</th>
          <th>Before → after</th>
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row) => (
          <tr key={row.auditId} data-testid="audit-row" data-action={row.action} data-outcome={row.outcome}>
            <td>{row.occurredAt}</td>
            <td>{row.actorId}</td>
            <td>
              {row.action}
              {row.reason ? ` — ${row.reason}` : ''}
            </td>
            <td>
              {row.outcome} · {row.source}
            </td>
            <td>
              {row.beforeState ?? '—'} → {row.afterState ?? '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
