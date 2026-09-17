import type { MeResponse, OperatingMode, SessionDto } from '../api/types.js';

export function LiveHeader(props: {
  schoolName: string;
  session: SessionDto | null;
  me: MeResponse | null;
  healthOk: boolean;
  offline: boolean;
  modeChoice: OperatingMode;
  onModeChoice: (m: OperatingMode) => void;
}) {
  const mode = props.session?.mode ?? props.modeChoice;
  const modeLabel = mode === 'ENHANCED_SECURITY' ? 'Enhanced Security Mode' : 'Standard Mode';
  const modeClass = mode === 'ENHANCED_SECURITY' ? 'badge--enhanced' : 'badge--standard';
  const connOk = props.healthOk && !props.offline;
  const sessionActive = props.session?.status === 'active';

  return (
    <header className="live-header" data-testid="live-header">
      <a className="live-header__brand" href="/" aria-label="RideGuard Kit home">
        <img
          className="live-header__logo"
          src="/rideguard-kit-logo.png"
          alt="RideGuard Kit"
          width={160}
          height={40}
        />
      </a>
      <div className="live-header__meta">
        <strong className="live-header__school">{props.schoolName}</strong>
        <span>
          Session {props.session?.schoolDate ?? '—'} · {props.session?.status ?? 'none'}
          {props.session ? ` · v${props.session.version}` : ''}
        </span>
        <span className={`badge ${modeClass}`} title="Pinned operating mode (not a role)">
          {modeLabel}
        </span>
        {sessionActive ? (
          <span className="badge badge--active" title="Session ACTIVE">
            ACTIVE
          </span>
        ) : null}
        <span className={`badge ${connOk ? 'badge--ok' : 'badge--bad'}`}>
          {connOk ? 'Cloud healthy' : 'Cloud unavailable'}
        </span>
        <span className="hint live-header__operator">
          Operator: {props.me?.displayName ?? '…'}
        </span>
      </div>
      {!props.session || props.session.status === 'draft' ? (
        <label className="hint live-header__mode">
          Mode for new session:{' '}
          <select
            value={props.modeChoice}
            onChange={(e) => props.onModeChoice(e.target.value as OperatingMode)}
            aria-label="Operating mode for new session"
          >
            <option value="STANDARD">Standard Mode</option>
            <option value="ENHANCED_SECURITY">Enhanced Security Mode</option>
          </select>
        </label>
      ) : null}
    </header>
  );
}
