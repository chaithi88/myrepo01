import { useState } from 'react';
import type { ExceptionCaseView } from '../lib/exceptions.js';
import {
  OWNER_GRANTS_NOTHING,
  OWNER_READ_ONLY,
  OWNER_REASONS,
  STAFF_READ_GAP,
  canAssignOwner,
  planOwnerAssign,
  type OwnerChoice,
} from '../lib/ownerAssign.js';

/**
 * P2-048c owner assign/reassign (POST /v1/exceptions/{id}/owner). Fixed reasons, owners only
 * from contracted reads (GET /v1/me), no free text, no custody narrative.
 */
export function OwnerAssignPanel(props: {
  item: ExceptionCaseView;
  roles: readonly string[];
  choices: readonly OwnerChoice[];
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
      <p className="hint" data-testid="owner-picker-gap" role="status">
        Other staff: blocked. {STAFF_READ_GAP}
      </p>
      <label>
        Reason{' '}
        <select data-testid="owner-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose…</option>
          {OWNER_REASONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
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
