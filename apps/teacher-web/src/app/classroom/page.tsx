'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AppHeader } from '@/components/AppHeader';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { ClassroomDispositionPanel } from '@/components/ClassroomDispositionPanel';
import { DismissalCard } from '@/components/DismissalCard';
import { HoldReasonDialog } from '@/components/HoldReasonDialog';
import { RetainDialog } from '@/components/RetainDialog';
import { useStaff } from '@/components/StaffProvider';
import {
  acknowledgeStaging,
  authFromSession,
  ApiClientError,
  holdDismissal,
  markReady,
  retainDismissal,
} from '@/lib/api';
import { FreshnessBanner, VersionConflictBanner } from '@/components/FreshnessBanner';
import { useLiveBoard } from '@/hooks/useLiveBoard';
import { isHeldDismissal, isRetainedDismissal } from '@/lib/eligibility';
import { canUseHoldRetainControls } from '@/lib/holdRetainRoles';
import { supervisionSummary } from '@/lib/holdDisplay';
import { decideWorkspaceRoute } from '@/lib/sessionRestore';
import {
  markPendingResolved,
  newIdempotencyKey,
  savePendingMutation,
} from '@/lib/idempotency';
import { assignmentsFromMembership } from '@/lib/classroom-assignments';
import {
  projectClassroomBoard,
  resolveClassroomScope,
} from '@/lib/classroomFilter';
import { studentDisplay } from '@/lib/synthetic-roster';
import { attemptDisposition } from '@/lib/dispositionAction';
import {
  recordedDisposition,
  recordedDispositionLabel,
  type DispositionKind,
  type DispositionReasonCode,
} from '@/lib/classroomDisposition';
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
    loading: sessionLoading,
  } = useStaff();
  const allowHoldRetain = canUseHoldRetainControls(actor?.roles ?? []);

  const online = connection === 'online';

  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [holdFor, setHoldFor] = useState<DismissalDto | null>(null);
  const [retainFor, setRetainFor] = useState<DismissalDto | null>(null);
  const [dispositionNotice, setDispositionNotice] = useState<
    { tone: 'ok' | 'error'; text: string } | null
  >(null);
  const actorId = actor?.actorId ?? null;
  const [pickedClassroomId, setPickedClassroomId] = useState<string | null>(null);
  const [pickActorId, setPickActorId] = useState(actorId);
  let picked = pickedClassroomId;
  if (pickActorId !== actorId) {
    picked = null;
    setPickActorId(actorId);
    setPickedClassroomId(null);
  }

  const assignmentsKnown = Array.isArray(actor?.classroomAssignments);
  const assignments = useMemo(
    () =>
      assignmentsFromMembership(
        assignmentsKnown ? { classroomAssignments: actor?.classroomAssignments } : null,
      ),
    [actor, assignmentsKnown],
  );
  const scope = assignmentsKnown
    ? resolveClassroomScope(assignments, picked)
    : ({ kind: 'none' } as const);
  const selectedClassroomId = scope.kind === 'scoped' ? scope.classroomId : null;

  const {
    dismissals,
    setDismissals,
    loading,
    boardError,
    setBoardError,
    dataStale,
    liveTransport,
    generatedAt,
    lastSyncedAt: boardSyncedAt,
    refresh,
    applyDismissal,
  } = useLiveBoard({
    actor,
    sessionId: activeSession?.sessionId,
    online,
    classroomId: selectedClassroomId,
    loadBoard: assignmentsKnown && scope.kind === 'scoped',
  });

  const inClassroom = useMemo(
    () =>
      assignmentsKnown
        ? projectClassroomBoard({
            dismissals,
            assignments,
            pickedClassroomId: picked,
          })
        : [],
    [dismissals, assignments, picked, assignmentsKnown],
  );

  useEffect(() => {
    const decision = decideWorkspaceRoute({
      loading: sessionLoading,
      hasActor: Boolean(actor),
      workspace,
      page: 'classroom',
    });
    if (decision.kind === 'wait') return;
    if (decision.kind === 'redirect') {
      router.replace(decision.to);
      return;
    }
    if (!workspaces.includes('classroom')) {
      setBoardError('This actor has no classroom_staff role.');
    }
  }, [actor, workspace, workspaces, router, setBoardError, sessionLoading]);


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
      const auth = authFromSession(actor);
      const updated =
        kind === 'ack'
          ? await acknowledgeStaging(auth, dismissal.dismissalId, dismissal.version, key)
          : await markReady(auth, dismissal.dismissalId, dismissal.version, key);
      markPendingResolved(key, 'resolved');
      applyDismissal(updated);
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
      setVersionConflict(true);
      setCardErrors((m) => ({
        ...m,
        [dismissalId]: `Stale version — refresh roster (${e.message})`,
      }));
    } else {
      const msg = e instanceof ApiClientError ? `${e.code}: ${e.message}` : 'Mutation failed';
      setCardErrors((m) => ({ ...m, [dismissalId]: msg }));
    }
  }

  /**
   * P2-131t — record absent / bus / walker. Success only from the server row; every error
   * shows the server outcome, clears pending, and refreshes (no optimistic success).
   */
  async function recordDisposition(
    dismissal: DismissalDto,
    kind: DispositionKind,
    reasonCode?: DispositionReasonCode,
  ): Promise<void> {
    if (!actor || !online) return;
    const key = newIdempotencyKey(`disposition-${kind}`);
    const name = studentDisplay(dismissal.studentId).displayName;
    setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: '' }));
    setDispositionNotice(null);
    savePendingMutation({
      requestId: key,
      route: kind === 'absent' ? 'mark-absent' : 'dismiss-other-method',
      dismissalId: dismissal.dismissalId,
      startedAt: new Date().toISOString(),
      status: 'pending',
    });
    let auth;
    try {
      auth = authFromSession(actor);
    } catch (e) {
      markPendingResolved(key, 'failed');
      setDispositionNotice({ tone: 'error', text: `${name}: Not recorded — ${(e as Error).message}` });
      return;
    }
    const result = await attemptDisposition({
      auth,
      dismissal,
      kind,
      idempotencyKey: key,
      reasonCode,
      setPending: (p) => setBusyId(p ? dismissal.dismissalId : null),
    });
    if (result.kind === 'recorded') {
      markPendingResolved(key, 'resolved');
      applyDismissal(result.outcome.row);
      setDispositionNotice({ tone: 'ok', text: `${name}: ${result.outcome.label}` });
      return;
    }
    markPendingResolved(key, result.kind === 'refused' ? 'failed' : 'resolved');
    if (result.kind === 'refused' && result.stale) setVersionConflict(true);
    setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: result.message }));
    setDispositionNotice({ tone: 'error', text: `${name}: ${result.message}` });
    await refresh();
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
      const auth = authFromSession(actor);
      const updated = await holdDismissal(
        auth,
        dismissal.dismissalId,
        { expectedVersion: dismissal.version, reason },
        key,
      );
      markPendingResolved(key, 'resolved');
      applyDismissal(updated);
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
      const auth = authFromSession(actor);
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
      applyDismissal(updated);
      setRetainFor(null);
    } catch (e) {
      markPendingResolved(key, 'failed');
      handleMutationError(e, dismissal.dismissalId, key);
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  if (sessionLoading) {
    return (
      <main className="app-shell">
        <div className="banner loading">Restoring session…</div>
        <div className="skeleton" />
      </main>
    );
  }

  if (!actor) return null;

  // P2-131t: classroom-recorded absent/bus/walker rows are listed in the disposition panel,
  // not on the staging board or as supervised leftovers (they are not retained).
  const board = inClassroom.filter(
    (d) =>
      !recordedDisposition(d) &&
      (['staging_requested', 'staging_acknowledged', 'ready_for_pickup', 'held'].includes(d.state) ||
        isRetainedDismissal(d)),
  );
  const remaining = inClassroom.filter(
    (d) => !['handed_over', 'cancelled'].includes(d.state),
  );
  const supervised = inClassroom.filter(
    (d) => !recordedDisposition(d) && (isHeldDismissal(d) || isRetainedDismissal(d)),
  );
  const assignedClassroomIds = assignments.map((a) => a.classroomId);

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
      <ConnectionBanner status={connection} lastSyncedAt={boardSyncedAt ?? lastSyncedAt} />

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
        <div
          className="classroom-filter"
          data-classroom-filter={selectedClassroomId ?? ''}
          data-classroom-scope={assignmentsKnown ? scope.kind : 'unloaded'}
          data-classroom-code={
            assignmentsKnown && (scope.kind === 'required' || scope.kind === 'denied')
              ? scope.code
              : ''
          }
        >
          {!assignmentsKnown ? (
            <span className="muted">Classroom assignments not loaded from GET /v1/me</span>
          ) : assignments.length === 0 ? (
            <span className="muted">No authorized classroom assignment</span>
          ) : assignments.length === 1 ? (
            <span>
              Classroom <strong>{assignments[0].classroomId}</strong>
              <span className="muted"> — only your assigned classroom</span>
            </span>
          ) : (
            <>
              <label htmlFor="classroom-filter">Classroom</label>{' '}
              <select
                id="classroom-filter"
                className="session-select"
                value={scope.kind === 'scoped' ? scope.classroomId : ''}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!next) {
                    setPickedClassroomId(null);
                    return;
                  }
                  setPickedClassroomId(next);
                }}
              >
                <option value="">Select classroom…</option>
                {assignments.map((a) => (
                  <option key={a.classroomId} value={a.classroomId}>
                    {a.classroomId}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      <FreshnessBanner
        dataStale={dataStale}
        liveTransport={liveTransport}
        generatedAt={generatedAt}
        lastSyncedAt={boardSyncedAt ?? lastSyncedAt}
        onRefresh={() => void refresh()}
      />
      <VersionConflictBanner visible={versionConflict} />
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
        Acknowledge ≠ ready ≠ held ≠ retained ≠ collected. Assignments come from GET /v1/me.
        The board uses dismissal.classroomId only (no local roster classroom). One assignment
        loads that room. Two or more stay empty until you choose — CLASSROOM_REQUIRED, not a
        mixed list. An unknown room is CLASSROOM_DENIED. Switching classrooms replaces the
        board. Held/retained students stay visible only in the selected classroom.
      </p>

      {!assignmentsKnown ? (
        <div className="banner denied">
          Classroom assignments were not loaded from GET /v1/me — students stay hidden. No
          local seed roster is used.
        </div>
      ) : scope.kind === 'required' ? (
        <div className="banner denied" role="alert">
          CLASSROOM_REQUIRED (400) — choose a classroom before the roster loads. Rooms are
          not combined.
        </div>
      ) : scope.kind === 'denied' ? (
        <div className="banner denied" role="alert">
          CLASSROOM_DENIED (403) — that classroom is not in your assignments. Students stay
          hidden.
        </div>
      ) : assignments.length === 0 ? (
        <div className="banner denied">
          No authorized classroom assignment for this actor — students are hidden. The session
          roster is not shown unfiltered.
        </div>
      ) : loading ? (
        <div className="card-grid" key={selectedClassroomId ?? 'none'}>
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : board.length === 0 ? (
        <div className="banner normal">No staging requests for this classroom</div>
      ) : (
        <div className="card-grid" key={selectedClassroomId ?? 'none'}>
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
              allowHoldRetain={allowHoldRetain}
              onAcknowledge={() => void runMutation(d, 'ack')}
              onReady={() => void runMutation(d, 'ready')}
              onHold={allowHoldRetain ? () => setHoldFor(d) : undefined}
              onRetain={allowHoldRetain ? () => setRetainFor(d) : undefined}
            />
            </div>
          ))}
        </div>
      )}

      {assignmentsKnown && scope.kind === 'scoped' && !loading ? (
        <ClassroomDispositionPanel
          rows={inClassroom}
          roles={actor.roles ?? []}
          assignedClassroomIds={assignedClassroomIds}
          online={online}
          busyId={busyId}
          errors={cardErrors}
          notice={dispositionNotice}
          onRecord={(d, kind, reasonCode) => void recordDisposition(d, kind, reasonCode)}
        />
      ) : null}

      <h3 style={{ marginTop: '2rem' }}>Supervised leftovers (held / retained — not collected)</h3>
      <p className="muted">{supervised.length} student(s) still under staff supervision</p>
      <ul>
        {supervised.map((d) => (
          <li key={d.dismissalId}>
            <span className={`chip ${isHeldDismissal(d) ? 'held' : 'retained'}`}>
              {studentDisplay(d.studentId).displayName}
            </span>{' '}
            · {d.state} · {supervisionSummary(d)}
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
            {recordedDisposition(d)
              ? ` (${recordedDispositionLabel(recordedDisposition(d)!)})`
              : isRetainedDismissal(d)
                ? ' (retained — not collected)'
                : ''}
            {isHeldDismissal(d) ? ' (held — not collected)' : ''}
          </li>
        ))}
      </ul>

      {allowHoldRetain && holdFor ? (
        <HoldReasonDialog
          studentName={studentDisplay(holdFor.studentId).displayName}
          busy={busyId === holdFor.dismissalId}
          onCancel={() => setHoldFor(null)}
          onConfirm={(reason) => void commitHold(holdFor, reason)}
        />
      ) : null}

      {allowHoldRetain && retainFor ? (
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
