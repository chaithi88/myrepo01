'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { ModeBadge } from '@/components/ModeBadge';
import { useStaff } from '@/components/StaffProvider';
import { SYNTHETIC_ACTORS, rolesToWorkspaces } from '@/lib/actors';
import { assignmentsFromMembership } from '@/lib/classroom-assignments';
import { ApiClientError, getMe } from '@/lib/api';
import { mintDemoToken } from '@/lib/mintDemoToken';

export default function SignInPage() {
  const router = useRouter();
  const {
    actor,
    setActor,
    sessions,
    activeSession,
    setActiveSessionId,
    connection,
    lastSyncedAt,
    refreshSessions,
    signOut,
    error,
    loading,
  } = useStaff();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  async function selectActor(opt: (typeof SYNTHETIC_ACTORS)[number]) {
    setBusyId(opt.id);
    setLocalError(null);
    try {
      // LOCAL DEMO: mint signed synthetic JWT (never raw app_user.id as Bearer).
      const accessToken = await mintDemoToken(opt.id);
      const me = await getMe({ actorId: opt.id, schoolId: opt.schoolId, accessToken });
      const membership = me.memberships[0];
      if (!membership) throw new Error('No membership returned');
      const session: Parameters<typeof setActor>[0] = {
        actorId: me.actorId,
        schoolId: membership.schoolId,
        displayName: me.displayName,
        roles: membership.roles,
        schoolLabel: opt.schoolLabel,
        accessToken,
        classroomAssignments: assignmentsFromMembership(membership).map((a) => ({
          classroomId: a.classroomId,
        })),
      };
      setActor(session);
      await refreshSessions();
      const ws = rolesToWorkspaces(membership.roles);
      if (ws.includes('classroom') && !ws.includes('pickup')) router.push('/classroom');
      else if (ws.includes('pickup') && !ws.includes('classroom')) router.push('/pickup');
    } catch (e) {
      if (e instanceof ApiClientError) {
        setLocalError(`${e.code}: ${e.message}`);
      } else {
        setLocalError(e instanceof Error ? e.message : 'Sign-in failed');
      }
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <main className="app-shell">
        <div className="banner loading">Loading…</div>
        <div className="skeleton" />
      </main>
    );
  }

  return (
    <main className="app-shell">
      <h1>TeacherView sign-in</h1>
      <p className="muted">
        Synthetic actor select — mints a signed synthetic HS256 JWT (LOCAL DEMO; matches
        cloud-api AUTH_MODE=signed-synthetic) + X-School-Id. Never sends raw app_user id as
        Bearer. School mode is server-pinned on the dismissal session; staff cannot toggle it
        here.
      </p>
      <ConnectionBanner status={connection} lastSyncedAt={lastSyncedAt} />
      {(localError || error) && (
        <div className="banner error" role="alert">
          {localError ?? error}
        </div>
      )}

      {!actor ? (
        <section className="panel">
          <h2>
            Choose synthetic actor <span className="sim-label">Synthetic</span>
          </h2>
          <div className="actor-list">
            {SYNTHETIC_ACTORS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="actor-option"
                disabled={busyId !== null || connection === 'offline'}
                onClick={() => void selectActor(opt)}
              >
                <div>
                  <strong>{opt.label}</strong>
                </div>
                <div className="muted">{opt.schoolLabel}</div>
                <div className="muted">{opt.note}</div>
                <div className="muted">id: {opt.id}</div>
                {busyId === opt.id ? <div className="chip pending">Signing in…</div> : null}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="panel">
          <h2>Signed in as {actor.displayName}</h2>
          <p className="muted">
            {actor.schoolLabel} · roles: {actor.roles.join(', ')}
          </p>
          <ModeBadge mode={activeSession?.mode} />
          <div style={{ marginTop: '1rem' }}>
            <label htmlFor="session-pick">
              Active dismissal session{' '}
              <span className="muted">(created by RCC / API seed)</span>
            </label>
            <div className="actions">
              <select
                id="session-pick"
                className="session-select"
                value={activeSession?.sessionId ?? ''}
                onChange={(e) => setActiveSessionId(e.target.value || null)}
              >
                <option value="">Select session…</option>
                {sessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {s.schoolDate} · {s.mode} · {s.status} · {s.sessionId.slice(0, 8)}…
                  </option>
                ))}
              </select>
              <button type="button" className="btn" onClick={() => void refreshSessions()}>
                Refresh
              </button>
            </div>
          </div>
          {sessions.length === 0 ? (
            <div className="banner stale">
              No sessions for this school. Run{' '}
              <code>npm run seed:demo -w @rideguard/teacher-web</code> with cloud-api up, or create
              a session via RCC/API.
            </div>
          ) : null}
          <div className="actions" style={{ marginTop: '1rem' }}>
            {rolesToWorkspaces(actor.roles).includes('classroom') ? (
              <button type="button" className="btn primary" onClick={() => router.push('/classroom')}>
                Open classroom workspace
              </button>
            ) : null}
            {rolesToWorkspaces(actor.roles).includes('pickup') ? (
              <button type="button" className="btn primary" onClick={() => router.push('/pickup')}>
                Open pickup workspace
              </button>
            ) : null}
            <button type="button" className="btn" onClick={signOut}>
              Sign out
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
