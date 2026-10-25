import type { GuardianMe, OperatingMode, TodaySnapshot } from '../api/types';
import { formatSchoolDay, isValidTimeZone, TIME_ZONE_UNAVAILABLE } from '../lib/dateDisplay';

function modeLabel(mode: OperatingMode): string {
  return mode === 'ENHANCED_SECURITY' ? 'Enhanced Security Mode' : 'Standard Mode';
}

export function ParentHeader(props: {
  me: GuardianMe | null;
  snapshot: TodaySnapshot | null;
  schoolId: string;
  onSchoolChange?: (schoolId: string) => void;
  apiMode: 'synthetic' | 'cloud';
}) {
  const mode = props.snapshot?.operatingMode ?? props.me?.schools[0]?.operatingMode ?? 'STANDARD';
  const schoolName =
    props.snapshot?.schoolName ??
    props.me?.schools.find((s) => s.schoolId === props.schoolId)?.schoolName ??
    '—';
  const snapTz = props.snapshot?.timezone;
  const meTz = props.me?.schools[0]?.timezone;
  const dateLine = props.snapshot
    ? `${formatSchoolDay(props.snapshot.schoolDate)} · ${
        snapTz && isValidTimeZone(snapTz) ? snapTz : TIME_ZONE_UNAVAILABLE
      }`
    : props.me?.schools[0]
      ? meTz && isValidTimeZone(meTz)
        ? `School timezone: ${meTz}`
        : TIME_ZONE_UNAVAILABLE
      : '—';

  return (
    <header className="parent-header" data-testid="parent-header">
      <a className="parent-header__brand" href="/" aria-label="RideGuard Kit home">
        <img
          className="parent-header__logo"
          src="/rideguard-kit-logo.png"
          alt="RideGuard Kit"
          width={160}
          height={40}
        />
      </a>
      <div className="parent-header__meta">
        <strong className="parent-header__school">{schoolName}</strong>
        <span data-testid="today-date-tz">Today · {dateLine}</span>
        <span
          className={`badge ${mode === 'ENHANCED_SECURITY' ? 'badge--enhanced' : 'badge--standard'}`}
          title="School/session policy context only — not a parent toggle"
        >
          {modeLabel(mode)}
        </span>
        <span className="hint">
          Guardian: {props.me?.displayName ?? '…'}
        </span>
        <span className={`badge ${props.apiMode === 'synthetic' ? 'badge--synth' : 'badge--ok'}`}>
          {props.apiMode === 'synthetic' ? 'SYNTHETIC mock' : 'cloud-api'}
        </span>
      </div>
      {props.me && props.me.schools.length > 1 && props.onSchoolChange ? (
        <label className="hint parent-header__school-switch">
          School:{' '}
          <select
            value={props.schoolId}
            onChange={(e) => props.onSchoolChange?.(e.target.value)}
            aria-label="School switcher"
          >
            {props.me.schools.map((s) => (
              <option key={s.schoolId} value={s.schoolId}>
                {s.schoolName}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </header>
  );
}
