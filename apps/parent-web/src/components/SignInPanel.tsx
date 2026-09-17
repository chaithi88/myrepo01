import { DEMO_ACTORS } from '../api/syntheticSeed.js';
import type { ApiMode } from '../api/client.js';

export function SignInPanel(props: {
  actorId: string;
  onActorId: (id: string) => void;
  apiMode: ApiMode;
  onApiMode: (m: ApiMode) => void;
  onSignIn: () => void;
  busy: boolean;
}) {
  return (
    <section className="panel sign-in" data-testid="sign-in-panel">
      <h1>ParentView · synthetic sign-in</h1>
      <p className="hint">
        Local demo only. Auth uses the same pattern as RCC:{' '}
        <code>Authorization: Bearer &lt;actorId&gt;</code> + <code>X-School-Id</code>. No real
        OIDC. No real SMS.
      </p>
      <label className="field">
        Demo guardian
        <select
          value={props.actorId}
          onChange={(e) => props.onActorId(e.target.value)}
          aria-label="Synthetic guardian"
          data-testid="actor-select"
        >
          {DEMO_ACTORS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label} — {a.description}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        API mode
        <select
          value={props.apiMode}
          onChange={(e) => props.onApiMode(e.target.value as ApiMode)}
          aria-label="API mode"
          data-testid="api-mode-select"
        >
          <option value="synthetic">SYNTHETIC mock (default)</option>
          <option value="cloud">cloud-api (provisional /v1/guardian/*)</option>
        </select>
      </label>
      {props.apiMode === 'cloud' ? (
        <p className="hint warn">
          Guardian routes may 404 until Backend TASK-P2-002. Prefer synthetic mock for this slice.
        </p>
      ) : (
        <p className="hint">
          Using labeled SYNTHETIC mock adapter — Harborview Elementary / Avery Quinn family.
        </p>
      )}
      <button
        type="button"
        className="chip chip--primary"
        onClick={props.onSignIn}
        disabled={props.busy}
        data-testid="sign-in-button"
      >
        {props.busy ? 'Signing in…' : 'Sign in (synthetic)'}
      </button>
    </section>
  );
}
