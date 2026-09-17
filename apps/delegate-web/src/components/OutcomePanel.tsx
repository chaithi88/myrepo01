'use client';

import type { GrantOutcome } from '../api/types';
import { outcomeCopy } from '../lib/outcomes';

export function OutcomePanel(props: {
  outcome: GrantOutcome;
  windowLabel?: string;
}) {
  const copy = outcomeCopy(props.outcome);
  return (
    <div
      className={`outcome outcome--${copy.tone}`}
      data-testid="outcome-panel"
      data-grant-outcome={props.outcome}
      role="status"
    >
      <h2>{copy.title}</h2>
      <p>{copy.body}</p>
      {props.outcome === 'wrong-window' && props.windowLabel ? (
        <p className="hint">Permitted window: {props.windowLabel}</p>
      ) : null}
    </div>
  );
}
