import { DEMO_ACTORS } from '../api/demoActors';
import type { ApiMode } from '../api/client';

function actorKey(actorId: string, schoolId: string): string {
  return `${actorId}|${schoolId}`;
}

export function SignInPanel(props: {
  actorId: string;
  schoolId: string;
  onActorSchool: (actorId: string, schoolId: string) => void;
  apiMode: ApiMode;
  onApiMode: (m: ApiMode) => void;
  onSignIn: () => void;
  busy: boolean;
  resolvedMode?: 'cloud' | 'synthetic';
  autoFellBack?: boolean;
}) {
  const selected = actorKey(props.actorId, props.schoolId);
  return (
    <section className="panel sign-in" data-testid="sign-in-panel">
      <h1>ParentView · local demo sign-in</h1>
      <p className="hint">
        Local demo only (SEC-003/016 / P2-019). Bearer = <strong>signed synthetic HS256 JWT</strong>{' '}
        (<code>sub</code>=app_user.id) + <code>X-School-Id</code>, minted via{' '}
        <code>@rideguard/api-client</code> (or CLI <code>npm run mint-token -w @rideguard/cloud-api</code>
        ). Session holds actor/school in <strong>sessionStorage</strong> labeled local-demo — not OIDC,
        not cached in a service worker. No real SMS. Do not use <code>AUTH_MODE=legacy-user-id</code>.
      </p>
      <label className="field">
        Demo guardian
        <select
          value={
            DEMO_ACTORS.some((a) => actorKey(a.id, a.schoolId) === selected)
              ? selected
              : actorKey(DEMO_ACTORS[0]!.id, DEMO_ACTORS[0]!.schoolId)
          }
          onChange={(e) => {
            const [id, school] = e.target.value.split('|');
            if (id && school) props.onActorSchool(id, school);
          }}
          aria-label="Synthetic guardian"
          data-testid="actor-select"
        >
          {DEMO_ACTORS.map((a) => (
            <option key={actorKey(a.id, a.schoolId)} value={actorKey(a.id, a.schoolId)}>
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
          <option value="auto">auto (prefer live cloud-api)</option>
          <option value="cloud">cloud-api only</option>
          <option value="synthetic">SYNTHETIC mock only (offline)</option>
        </select>
      </label>
      <p className="hint">
        Live routes: <code>GET /v1/parent/today</code>, <code>/v1/relationships</code>,{' '}
        <code>/v1/me</code>. Labeled mock is fallback only when cloud unreachable or mode=synthetic.
        {props.autoFellBack ? ' (auto fell back to SYNTHETIC mock — start cloud-api.)' : ''}
      </p>
      <button
        type="button"
        className="chip chip--primary"
        onClick={props.onSignIn}
        disabled={props.busy}
        data-testid="sign-in-button"
      >
        {props.busy ? 'Signing in…' : 'Sign in'}
      </button>
    </section>
  );
}
