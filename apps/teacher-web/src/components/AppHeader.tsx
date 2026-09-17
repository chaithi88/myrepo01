'use client';

import Link from 'next/link';
import { ModeBadge } from './ModeBadge';
import type { ActorSession, OperatingMode, WorkspaceRole } from '@/lib/types';

export function AppHeader({
  actor,
  mode,
  workspace,
  workspaces,
  onWorkspaceChange,
  onSignOut,
  sessionLabel,
}: {
  actor: ActorSession;
  mode?: OperatingMode | null;
  workspace: WorkspaceRole;
  workspaces: WorkspaceRole[];
  onWorkspaceChange?: (w: WorkspaceRole) => void;
  onSignOut: () => void;
  sessionLabel?: string;
}) {
  return (
    <header className="header-bar">
      <div className="header-brand">
        <img
          className="header-logo"
          src="/rideguard-kit-logo.png"
          alt="RideGuard Kit"
          width={160}
          height={40}
        />
        <div>
          <div style={{ fontWeight: 700 }}>TeacherView</div>
          <div className="muted">
            <span className="sim-label">Synthetic</span> {actor.displayName} · {actor.schoolLabel}
          </div>
          {sessionLabel ? <div className="muted">{sessionLabel}</div> : null}
        </div>
      </div>
      <div className="header-meta">
        <ModeBadge mode={mode} />
        <span className="chip">
          Workspace: {workspace === 'classroom' ? 'Classroom teacher' : 'Pickup staff'}
        </span>
        {workspaces.length > 1 && onWorkspaceChange ? (
          <select
            className="session-select"
            aria-label="Switch role workspace (not school mode)"
            value={workspace}
            onChange={(e) => onWorkspaceChange(e.target.value as WorkspaceRole)}
          >
            {workspaces.includes('classroom') ? (
              <option value="classroom">Classroom teacher</option>
            ) : null}
            {workspaces.includes('pickup') ? (
              <option value="pickup">Pickup staff</option>
            ) : null}
          </select>
        ) : null}
        <Link className="btn" href="/">
          Home
        </Link>
        <button type="button" className="btn" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </header>
  );
}
