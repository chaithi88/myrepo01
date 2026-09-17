'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { DismissalCard } from '@/components/DismissalCard';
import { HoldReasonDialog } from '@/components/HoldReasonDialog';
import { RetainDialog } from '@/components/RetainDialog';
import { useStaff } from '@/components/StaffProvider';
import {
  ApiClientError,
  acknowledgeStaging,
  holdDismissal,
  listDismissals,
  markReady,
  retainDismissal,
} from '@/lib/api';
import { isHeldDismissal, isRetainedDismissal } from '@/lib/eligibility';
import {
  markPendingResolved,
  newIdempotencyKey,
  savePendingMutation,
} from '@/lib/idempotency';
import { studentDisplay } from '@/lib/synthetic-roster';
import {
  authzConsequenceLabel,
  type AuthzConsequence,
} from '@/lib/enhanced-verification';
import type { DismissalDto } from '@/lib/types';

function classroomAuthzConsequence(
  state: string,
  mode: string | null | undefined,
): AuthzConsequence | null {
  if (mode !== 'ENHANCED_SECURITY') return null;
  if (state === 'handed_over' || state === 'release_authorized') return 'verified';
  if (state === 'held' || state === 'dismissed_other_method') return 'blocked';
  return 'pending';
}

export default function ClassroomPage() {
  const router = useRouter();
  const {
    actor,
    workspace,
    workspaces,
    setWorkspace,
    activeSession,
    mode,
    connection,
    lastSyncedAt,
    signOut,
    setActiveSessionId,
    sessions,
  } = useStaff();

  const [dismissals, setDismissals] = useState<DismissalDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [holdFor, setHoldFor] = useState<DismissalDto | null>(null);
  const [retainFor, setRetainFor] = useState<DismissalDto | null>(null);

  const online = connection === 'online';

  const refresh = useCallback(async () => {
    if (!actor || !activeSession) {
      setDismissals([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setBoardError(null);
    try {
      const res = await listDismissals(
        { actorId: actor.actorId, schoolId: actor.schoolId },
        activeSession.sessionId,
      );
      setDismissals(res.dismissals);
      setStale(false);
    } catch (e) {
      const msg = e instanceof ApiClientError ? `${e.code}: ${e.message}` : 'Failed to load board';
      setBoardError(msg);
      if (e instanceof ApiClientError && e.status === 403) {
        setBoardError(`Denied — ${msg}`);
      }
    } finally {
      setLoading(false);
    }
  }, [actor, activeSession]);

  useEffect(() => {
    if (!actor) {
      router.replace('/');
      return;
    }
    if (workspace === 'pickup') {
      router.replace('/pickup');
      return;
    }
    if (!workspaces.includes('classroom')) {
      setBoardError('This actor has no classroom_staff role.');
    }
    void refresh();
    const t = setInterval(() => void refresh(), 10000);
    return () => clearInterval(t);
  }, [actor, workspace, workspaces, router, refresh]);

  function applyServerDismissal(updated: DismissalDto) {
    setDismissals((list) =>
      list.map((d) => (d.dismissalId === updated.dismissalId ? updated : d)),
    );
  }

  async function runMutation(
    dismissal: DismissalDto,
    kind: 'ack' | 'ready',
  ): Promise<void> {
    if (!actor || !online) return;
    const key = newIdempotencyKey(kind);
    setBusyId(dismissal.dismissalId);
    setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: '' }));
    savePendingMutation({
      requestId: key,
      route: kind,
      dismissalId: dismissal.dismissalId,
      startedAt: new Date().toISOString(),
      status: 'pending',
    });
    try {
      const auth = { actorId: actor.actorId, schoolId: actor.schoolId };
      const updated =
        kind === 'ack'
          ? await acknowledgeStaging(auth, dismissal.dismissalId, dismissal.version, key)
          : await markReady(auth, dismissal.dismissalId, dismissal.version, key);
      markPendingResolved(key, 'resolved');
      applyServerDismissal(updated);
    } catch (e) {
      markPendingResolved(key, 'failed');
      handleMutationError(e, dismissal.dismissalId, key);
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  function handleMutationError(e: unknown, dismissalId: string, key: string) {
    if (e instanceof ApiClientError && e.status === 0) {
      setCardErrors((m) => ({
        ...m,
        [dismissalId]: `Unknown outcome — recover with Idempotency-Key ${key}`,
      }));
    } else if (e instanceof ApiClientError && e.isConflict) {
      setStale(true);
      setCardErrors((m) => ({
        ...m,
        [dismissalId]: `Stale version — refresh roster (${e.message})`,
      }));
    } else {
      const msg = e instanceof ApiClientError ? `${e.code}: ${e.message}` : 'Mutation failed';
      setCardErrors((m) => ({ ...m, [dismissalId]: msg }));
    }
  }

  async function commitHold(dismissal: DismissalDto, reason: string): Promise<void> {
    if (!actor || !online) return;
    const key = newIdempotencyKey('hold');
    setBusyId(dismissal.dismissalId);
    setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: '' }));
    savePendingMutation({
      requestId: key,
      route: 'hold',
      dismissalId: dismissal.dismissalId,
      startedAt: new Date().toISOString(),
      status: 'pending',
    });
    try {
      const auth = { actorId: actor.actorId, schoolId: actor.schoolId };
      const updated = await holdDismissal(
        auth,
        dismissal.dismissalId,
        { expectedVersion: dismissal.version, reason },
        key,
      );
      markPendingResolved(key, 'resolved');
      applyServerDismissal(updated);
      setHoldFor(null);
    } catch (e) {
      markPendingResolved(key, 'failed');
      handleMutationError(e, dismissal.dismissalId, key);
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function commitRetain(
    dismissal: DismissalDto,
    payload: { reason: string; responsibleStaffId: string; safeDisposition: string },
  ): Promise<void> {
    if (!actor || !online) return;
    const key = newIdempotencyKey('retain');
    setBusyId(dismissal.dismissalId);
    setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: '' }));
    savePendingMutation({
      requestId: key,
      route: 'retain',
      dismissalId: dismissal.dismissalId,
      startedAt: new Date().toISOString(),
      status: 'pending',
    });
    try {
      const auth = { actorId: actor.actorId, schoolId: actor.schoolId };
      const updated = await retainDismissal(
        auth,
        dismissal.dismissalId,
        {
          expectedVersion: dismissal.version,
          reason: payload.reason,
          responsibleStaffId: payload.responsibleStaffId,
          safeDisposition: payload.safeDisposition,
        },
        key,
      );
      markPendingResolved(key, 'resolved');
      applyServerDismissal(updated);
      setRetainFor(null);
    } catch (e) {
      markPendingResolved(key, 'failed');
      handleMutationError(e, dismissal.dismissalId, key);
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  if (!actor) return null;

  const board = dismissals.filter(
    (d) =>
      ['staging_requested', 'staging_acknowledged', 'ready_for_pickup', 'held'].includes(d.state) ||
      isRetainedDismissal(d),
  );
  const remaining = dismissals.filter(
    (d) => !['handed_over', 'cancelled'].includes(d.state),
  );
  const supervised = dismissals.filter(
    (d) => isHeldDismissal(d) || isRetainedDismissal(d),
  );

  return (
    <main className="app-shell">
      <AppHeader
        actor={actor}
        mode={mode}
        workspace="classroom"
        workspaces={workspaces}
        onWorkspaceChange={(w) => {
          setWorkspace(w);
          router.push(w === 'pickup' ? '/pickup' : '/classroom');
        }}
        onSignOut={() => {
          signOut();
          router.push('/');
        }}
        sessionLabel={
          activeSession
            ? `Session ${activeSession.schoolDate} · ${activeSession.status}`
            : 'No session selected'
        }
      />
      <ConnectionBanner status={connection} lastSyncedAt={lastSyncedAt} />

      <div className="panel">
        <label htmlFor="sess">Session</label>{' '}
        <select
          id="sess"
          className="session-select"
          value={activeSession?.sessionId ?? ''}
          onChange={(e) => setActiveSessionId(e.target.value || null)}
        >
          <option value="">Select…</option>
          {sessions.map((s) => (
            <option key={s.sessionId} value={s.sessionId}>
              {s.schoolDate} · {s.mode} · {s.status}
            </option>
          ))}
        </select>{' '}
        <button type="button" className="btn" onClick={() => void refresh()}>
          Refresh roster
        </button>
      </div>

      {stale ? (
        <div className="banner stale">
          Stale board — a mutation hit VERSION_CONFLICT. Refresh before acting again.
        </div>
      ) : null}
      {boardError ? (
        <div className={`banner ${boardError.startsWith('Denied') ? 'denied' : 'error'}`}>
          {boardError}
        </div>
      ) : null}
      {!online ? (
        <div className="banner offline">
          Mutations disabled while offline (no release command queue).
        </div>
      ) : null}

      {mode === 'ENHANCED_SECURITY' ? (
        <div className="banner normal">
          Enhanced Security Mode — classroom shows authorization consequence chips only (no Scan /
          Verify). Pickup / enhanced_verifier own identity tooling.
        </div>
      ) : null}

      <h2>Classroom staging board</h2>
      <p className="muted">
        Acknowledge ≠ ready ≠ held ≠ retained ≠ collected. Showing dismissals for the selected
        session (synthetic roster names). Held/retained students stay visible and supervised.
      </p>

      {loading ? (
        <div className="card-grid">
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : board.length === 0 ? (
        <div className="banner normal">No staging requests right now</div>
      ) : (
        <div className="card-grid">
          {board.map((d) => (
            <div key={d.dismissalId}>
              {classroomAuthzConsequence(d.state, mode) ? (
                <span
                  className={`chip authz-consequence ${classroomAuthzConsequence(d.state, mode)}`}
                >
                  {authzConsequenceLabel(classroomAuthzConsequence(d.state, mode)!)}
                </span>
              ) : null}
              <DismissalCard
              dismissal={d}
              workspace="classroom"
              online={online}
              busy={busyId === d.dismissalId}
              error={cardErrors[d.dismissalId]}
              onAcknowledge={() => void runMutation(d, 'ack')}
              onReady={() => void runMutation(d, 'ready')}
              onHold={() => setHoldFor(d)}
              onRetain={() => setRetainFor(d)}
            />
            </div>
          ))}
        </div>
      )}

      <h3 style={{ marginTop: '2rem' }}>Supervised leftovers (held / retained — not collected)</h3>
      <p className="muted">{supervised.length} student(s) still under staff supervision</p>
      <ul>
        {supervised.map((d) => (
          <li key={d.dismissalId}>
            <span className={`chip ${isHeldDismissal(d) ? 'held' : 'retained'}`}>
              {studentDisplay(d.studentId).displayName}
            </span>{' '}
            · {d.state}
            {d.safeDisposition ? ` · ${d.safeDisposition}` : ''}
            {isRetainedDismissal(d) ? ' · not collected' : ' · held, not collected'}
          </li>
        ))}
        {supervised.length === 0 ? <li className="muted">None</li> : null}
      </ul>

      <h3 style={{ marginTop: '2rem' }}>Remaining (not handed over)</h3>
      <p className="muted">{remaining.length} student dismissal(s) still open</p>
      <ul>
        {remaining.map((d) => (
          <li key={d.dismissalId}>
            {d.studentId.slice(0, 8)}… · {d.state}
            {isRetainedDismissal(d) ? ' (retained — not collected)' : ''}
            {isHeldDismissal(d) ? ' (held — not collected)' : ''}
          </li>
        ))}
      </ul>

      {holdFor ? (
        <HoldReasonDialog
          studentName={studentDisplay(holdFor.studentId).displayName}
          busy={busyId === holdFor.dismissalId}
          onCancel={() => setHoldFor(null)}
          onConfirm={(reason) => void commitHold(holdFor, reason)}
        />
      ) : null}

      {retainFor ? (
        <RetainDialog
          studentName={studentDisplay(retainFor.studentId).displayName}
          defaultStaffId={actor.actorId}
          defaultStaffLabel={actor.displayName}
          busy={busyId === retainFor.dismissalId}
          onCancel={() => setRetainFor(null)}
          onConfirm={(payload) => void commitRetain(retainFor, payload)}
        />
      ) : null}
    </main>
  );
}
