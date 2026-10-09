import { useState } from 'react';
import type { ExceptionCaseView } from '../lib/exceptions.js';
import {
  OWNER_GRANTS_NOTHING,
  OWNER_READ_ONLY,
  OWNER_REASON_HELP,
  NO_ELIGIBLE_OWNERS,
  canAssignOwner,
  planOwnerAssign,
  type OwnerChoice,
} from '../lib/ownerAssign.js';

/**
 * P2-048c/h owner assign/reassign (POST /v1/exceptions/{id}/owner). Owner choices are exactly
 * the server's GET /v1/exceptions/{id}/eligible-owners list (displayName + roles, order as
 * returned). An empty list shows that nothing can be assigned; nobody is added client-side. Reason is the contract's required free-text string in a single-line input
 * (no length limit in the contract or server); not a narrative area, no custody details.
 */
export function OwnerAssignPanel(props: {
  item: ExceptionCaseView;
  roles: readonly string[];
  /** Server eligible-owners list; null while not loaded or after an error. */
  choices: readonly OwnerChoice[] | null;
  /** Plain-words 403/404/other error from the eligible-owners read. */
  eligibleError?: string | null;
  disabled: boolean;
  offline?: boolean;
  result?: string | null;
  onAssign: (ownerUserId: string, reason: string) => void;
}) {
  const [owner, setOwner] = useState('');
  const [reason, setReason] = useState('');
  const current = props.item.ownerName ?? props.item.ownerUserId ?? 'Unassigned';
  if (!canAssignOwner(props.roles)) {
    return (
      <section data-testid="owner-panel" aria-label="Exception owner">
        <p data-testid="owner-current">Owner: {current}</p>
        <p className="hint" data-testid="owner-read-only">
          {OWNER_READ_ONLY}
        </p>
      </section>
    );
  }
  const plan = planOwnerAssign({
    roles: props.roles,
    item: props.item,
    ownerUserId: owner,
    reason,
    choices: props.choices,
    offline: props.offline,
  });
  const canSend = plan.send && !props.disabled;
  return (
    <section data-testid="owner-panel" aria-label="Exception owner">
      <h3>Owner</h3>
      <p data-testid="owner-current">Owner: {current}</p>
      <p className="hint" data-testid="owner-grants-nothing">
        {OWNER_GRANTS_NOTHING}
      </p>
      {props.eligibleError ? (
        <p className="hint" data-testid="owner-eligible-error" role="status">
          {props.eligibleError}
        </p>
      ) : props.choices === null ? (
        <p className="hint" data-testid="owner-eligible-loading">
          Reading eligible owners from the server…
        </p>
      ) : props.choices.length === 0 ? (
        <p className="hint" data-testid="owner-eligible-empty" role="status">
          {NO_ELIGIBLE_OWNERS}
        </p>
      ) : (
        <>
          <ul data-testid="eligible-owners" aria-label="Eligible owners (from the server)">
            {props.choices.map((c) => (
              <li key={c.userId} data-testid="eligible-owner" data-user-id={c.userId}>
                <span data-testid="eligible-owner-name">{c.displayName ?? `(no display name) ${c.userId}`}</span>
                {' · '}
                <span data-testid="eligible-owner-roles">{c.roles.join(', ')}</span>
              </li>
            ))}
          </ul>
          <label>
            New owner{' '}
            <select data-testid="owner-choice" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Choose…</option>
              {props.choices.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        Reason{' '}
        <input
          type="text"
          data-testid="owner-reason"
          value={reason}
          aria-describedby="owner-reason-help"
          autoComplete="off"
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <p className="hint" id="owner-reason-help" data-testid="owner-reason-help">
        {OWNER_REASON_HELP}
      </p>
      {!plan.send ? (
        <p className="hint" data-testid="owner-block" role="status">
          {plan.code}: {plan.message.replace(new RegExp(`^${plan.code}: `), '')}
        </p>
      ) : null}
      <button
        type="button"
        data-testid="owner-assign"
        disabled={!canSend}
        onClick={() => {
          if (canSend) props.onAssign(owner, reason);
        }}
      >
        {props.item.ownerUserId ? 'Reassign owner' : 'Assign owner'}
      </button>
      {props.result ? (
        <p className="hint" data-testid="owner-result" role="status">
          {props.result}
        </p>
      ) : null}
    </section>
  );
}
