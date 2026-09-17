import type { SignalCommandDto } from '../api/types.js';

export function SignalPanel(props: {
  requested: string | null;
  observed: string | null;
  lastCommand: SignalCommandDto | null;
}) {
  const requested = props.requested ?? 'none';
  const observed = props.observed ?? 'none';
  const match =
    props.requested &&
    props.observed &&
    props.observed !== 'unknown (no edge ack)' &&
    props.requested.includes('exit_authorized') &&
    props.observed === 'exit_authorized';

  return (
    <div className="panel" data-testid="signal-panel">
      <h2>Exit signal (requested ≠ observed)</h2>
      <p className="hint">
        Exit calls cloud-api authorize-exit. UI never writes signal state. Observed feedback is
        edge-owned; local M1 shows proposed command only.
      </p>
      <div className="signal">
        <div className="signal__box signal__box--requested">
          <div>
            <strong>Requested</strong>
          </div>
          <div>{requested}</div>
        </div>
        <div
          className={`signal__box ${
            match ? 'signal__box--observed-match' : 'signal__box--observed-mismatch'
          }`}
        >
          <div>
            <strong>Observed</strong>
          </div>
          <div>{observed}</div>
        </div>
      </div>
      {props.lastCommand ? (
        <p className="hint">
          Last command {props.lastCommand.commandId.slice(0, 8)}… state=
          {props.lastCommand.state}
          {props.lastCommand.note ? ` — ${props.lastCommand.note}` : ''}
        </p>
      ) : null}
    </div>
  );
}
