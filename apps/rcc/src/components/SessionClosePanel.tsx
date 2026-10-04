import { ACKNOWLEDGEMENT_COPY, decideSessionClosure } from '../lib/c3Actions.js';

export function SessionClosePanel(props: { roles: readonly string[] }) {
  const close = decideSessionClosure({ roles: props.roles, action: 'close' });
  const reopen = decideSessionClosure({ roles: props.roles, action: 'reopen' });
  return (
    <section data-testid="session-close-panel" aria-label="Session close and reopen">
      <h3>Session close and reopen</h3>
      <p data-testid="session-ack">{ACKNOWLEDGEMENT_COPY}</p>
      <p data-testid="session-close-block">{close.message}</p>
      <button type="button" data-testid="close-session" disabled>
        Close session
      </button>
      <p data-testid="session-reopen-block">{reopen.message}</p>
      <button type="button" data-testid="reopen-session" disabled>
        Reopen session
      </button>
    </section>
  );
}
