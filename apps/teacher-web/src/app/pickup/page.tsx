'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppHeader } from '@/components/AppHeader';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { DismissalCard } from '@/components/DismissalCard';
import { HandoffConfirmDialog } from '@/components/HandoffConfirmDialog';
import { EnhancedReadyCardDialog } from '@/components/EnhancedReadyCardDialog';
import { RetainDialog } from '@/components/RetainDialog';
import { EnhancedVerifierPanel } from '@/components/EnhancedVerifierPanel';
import { GuardianPickupPanel } from '@/components/GuardianPickupPanel';
import { useStaff } from '@/components/StaffProvider';
import {
  authFromSession,
  ApiClientError,
  authorizeHandoff,
  confirmPhysicalHandoff,
  retainDismissal,
} from '@/lib/api';
import { FreshnessBanner, VersionConflictBanner } from '@/components/FreshnessBanner';
import { useLiveBoard } from '@/hooks/useLiveBoard';
import { isHeldDismissal, isRetainedDismissal } from '@/lib/eligibility';
import { canUseHoldRetainControls } from '@/lib/holdRetainRoles';
import { applyActionDismissal, supervisionSummary } from '@/lib/holdDisplay';
import {
  canViewPickupHoldStatus,
  handoffBlockedByActiveHold,
  heldDismissalsForPickup,
} from '@/lib/pickupHoldVisibility';
import { decideWorkspaceRoute } from '@/lib/sessionRestore';
import {
  enhancedDemoDefaultsForSchool,
  pickEnhancedVisitId,
  studentIdsForVisit,
  visitsForSchool,
} from '@/lib/pickupSchoolScope';
import { demoHelpersEnabled, devDemoQrToken } from '@/lib/demoHelpers';
import {
  EMPTY_QR_TOKEN_FIELD,
  reconcileQrTokenField,
  typeQrToken,
  type QrTokenFieldState,
} from '@/lib/qrTokenField';
import { PickupHoldStatusList } from '@/components/PickupHoldStatusList';
import {
  markPendingResolved,
  newIdempotencyKey,
  savePendingMutation,
} from '@/lib/idempotency';
import { studentDisplay } from '@/lib/synthetic-roster';
import {
  enhancedReadyCardButtons,
  readyCardFlow,
  runEnhancedAuthorize,
  runEnhancedPhysical,
  runStandardReadyCardHandoff,
  isTerminalVisitRefusal,
  TERMINAL_VISIT_REFUSAL_MESSAGE,
  type HandoffDeps,
} from '@/lib/readyCardHandoff';
import {
  broadStatusLabel,
  domainOutcomeLabel,
  formatSharedDemoOutcome,
  mapDismissalToBroad,
} from '@/lib/dismissalOutcome';
import type { DismissalDto, OperatingMode, VisitDto } from '@/lib/types';

export default function PickupPage() {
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
  const canViewHolds = canViewPickupHoldStatus(actor?.roles ?? []);

  const online = connection === 'online';

  const {
    dismissals,
    visits,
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
    includeVisits: true,
    online,
  });

  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [confirmFor, setConfirmFor] = useState<DismissalDto | null>(null);
  const [retainFor, setRetainFor] = useState<DismissalDto | null>(null);
  const actorSchoolId = actor?.schoolId ?? null;
  // P2-093c: Oak/Jordan shared-outcome banner only with the explicit dev flag.
  const demo = demoHelpersEnabled() ? enhancedDemoDefaultsForSchool(actorSchoolId) : null;
  const [enhancedVisitId, setEnhancedVisitId] = useState<string>('');
  /** P2-093c: operator QR token lives here so a verifier-panel remount cannot wipe/replace it. */
  const [qrField, setQrField] = useState<QrTokenFieldState>(EMPTY_QR_TOKEN_FIELD);
  useEffect(() => {
    setQrField((s) => reconcileQrTokenField(s, { schoolId: actorSchoolId, visitId: enhancedVisitId }));
  }, [actorSchoolId, enhancedVisitId]);
  /** P2-093: bumped when guardian arrival is recorded so the guardian pickup panel re-reads partyRecorded. */
  const [guardianArrivalNonce, setGuardianArrivalNonce] = useState(0);
  const [enhancedPhysicalDone, setEnhancedPhysicalDone] = useState(false);
  const [enhancedConsumedStudentId, setEnhancedConsumedStudentId] = useState<string | null>(null);
  const [enhancedReleaseCommitId, setEnhancedReleaseCommitId] = useState<string | null>(null);
  /** P2-093b Enhanced two-step ready-card: per-step notice/error + retry key on unknown outcome. */
  const [enhancedNotice, setEnhancedNotice] = useState<string | null>(null);
  const [enhancedError, setEnhancedError] = useState<string | null>(null);
  const enhancedRetryKey = useRef<Record<string, string>>({});

  useEffect(() => {
    const decision = decideWorkspaceRoute({
      loading: sessionLoading,
      hasActor: Boolean(actor),
      workspace,
      page: 'pickup',
    });
    if (decision.kind === 'wait') return;
    if (decision.kind === 'redirect') {
      router.replace(decision.to);
      return;
    }
    if (!workspaces.includes('pickup')) {
      setBoardError('This actor has no pickup_staff role.');
    }
  }, [actor, workspace, workspaces, router, setBoardError, sessionLoading]);

  useEffect(() => {
    // P2-085t: in-school visits only; '' (empty state) when none. No Oak fallback.
    setEnhancedVisitId(pickEnhancedVisitId(visits, actorSchoolId));
  }, [visits, actorSchoolId]);


  /** P2-093b: real API wiring for the ready-card handoff helpers. */
  function handoffDeps(): HandoffDeps {
    const auth = authFromSession(actor!);
    return {
      authorize: (id, body, key) => authorizeHandoff(auth, id, body, key),
      confirmPhysical: (id, body, key) => confirmPhysicalHandoff(auth, id, body, key),
      newKey: newIdempotencyKey,
      savePending: savePendingMutation,
      markResolved: markPendingResolved,
      isNetworkError: (e) => e instanceof ApiClientError && e.status === 0,
    };
  }

  /** STANDARD mode ready-card: unchanged single confirm (authorize then physical). */
  async function commitHandoff(dismissal: DismissalDto): Promise<void> {
    if (!actor || !online || !dismissal.visitId) return;
    if (handoffBlockedByActiveHold(dismissal)) {
      setCardErrors((m) => ({
        ...m,
        [dismissal.dismissalId]: 'Held — authorize release blocked (server)',
      }));
      return;
    }
    const visitId = dismissal.visitId;
    setBusyId(dismissal.dismissalId);
    setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: '' }));

    try {
      const current = await runStandardReadyCardHandoff(handoffDeps(), dismissal, visitId);

      setDismissals((list) =>
        list.map((d) => (d.dismissalId === current.dismissalId ? current : d)),
      );
      setConfirmFor(null);
      if (mode === 'ENHANCED_SECURITY') setEnhancedPhysicalDone(true);
    } catch (e) {
      const msg =
        e instanceof ApiClientError
          ? isTerminalVisitRefusal(e)
            ? TERMINAL_VISIT_REFUSAL_MESSAGE
            : `${e.code}: ${e.message}`
          : e instanceof Error
            ? e.message
            : 'Handoff failed';
      setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: msg }));
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  /**
   * ENHANCED mode ready-card (P2-093b): two separate user actions. Each runs exactly one
   * server call; the physical step reads the live server row (release_authorized), never a
   * locally remembered authorize.
   */
  async function runEnhancedStep(step: 'authorize' | 'physical', dismissalId: string): Promise<void> {
    if (!actor || busyId) return;
    const live = dismissals.find((d) => d.dismissalId === dismissalId) ?? null;
    if (!live) return;
    const gate = enhancedReadyCardButtons({ dismissal: live, online, dataStale, busy: false });
    if (step === 'authorize' ? !gate.authorizeEnabled : !gate.physicalEnabled) return;
    setBusyId(dismissalId);
    setEnhancedNotice(null);
    setEnhancedError(null);
    try {
      const reuse = enhancedRetryKey.current[`${step}:${dismissalId}`] ?? null;
      const out =
        step === 'authorize'
          ? await runEnhancedAuthorize(handoffDeps(), live, reuse)
          : await runEnhancedPhysical(handoffDeps(), live, reuse);
      if (out.ok) {
        delete enhancedRetryKey.current[`${step}:${dismissalId}`];
        setDismissals((list) => applyActionDismissal(list, out.dismissal));
        setEnhancedNotice(out.message);
        if (step === 'physical') setEnhancedPhysicalDone(true);
      } else {
        if (out.key) enhancedRetryKey.current[`${step}:${dismissalId}`] = out.key;
        else delete enhancedRetryKey.current[`${step}:${dismissalId}`];
        setEnhancedError(out.message);
        await refresh();
      }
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
      setDismissals((list) => applyActionDismissal(list, updated));
      setRetainFor(null);
    } catch (e) {
      markPendingResolved(key, 'failed');
      const msg =
        e instanceof ApiClientError
          ? e.isConflict
            ? `Stale version — refresh (${e.message})`
            : `${e.code}: ${e.message}`
          : 'Retain failed';
      setCardErrors((m) => ({ ...m, [dismissal.dismissalId]: msg }));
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

  const readyList = dismissals.filter((d) =>
    ['ready_for_pickup', 'release_authorized'].includes(d.state) &&
    !isHeldDismissal(d),
  );
  const retainedList = dismissals.filter(isRetainedDismissal);
  const heldList = heldDismissalsForPickup(dismissals);
  const completed = dismissals.filter((d) => d.state === 'handed_over');

  return (
    <main className="app-shell">
      <AppHeader
        actor={actor}
        mode={mode}
        workspace="pickup"
        workspaces={workspaces}
        onWorkspaceChange={(w) => {
          setWorkspace(w);
          router.push(w === 'classroom' ? '/classroom' : '/pickup');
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
      <FreshnessBanner
        dataStale={dataStale}
        liveTransport={liveTransport}
        generatedAt={generatedAt}
        lastSyncedAt={boardSyncedAt}
        onRefresh={() => void refresh()}
      />
      <VersionConflictBanner visible={versionConflict} />

      <div className="panel">
        <label htmlFor="sess-p">Session</label>{' '}
        <select
          id="sess-p"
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
          Refresh
        </button>
      </div>

            {mode === 'ENHANCED_SECURITY' && actor ? (
        <EnhancedVerifierPanel
          actor={actor}
          sessionId={activeSession?.sessionId ?? ''}
          visitId={enhancedVisitId}
          key={`${actorSchoolId ?? 'none'}:${enhancedVisitId}`}
          token={qrField.token}
          onTokenChange={(t) => setQrField((s) => typeQrToken(s, t))}
          demoToken={devDemoQrToken(actorSchoolId)}
          studentIds={studentIdsForVisit(visits, enhancedVisitId, actorSchoolId)}
          mode={mode}
          online={online}
          connection={connection}
          physicalCompleted={enhancedPhysicalDone}
          onConsumptionCommitted={(releaseCommitId, studentId) => {
            setEnhancedReleaseCommitId(releaseCommitId);
            setEnhancedConsumedStudentId(studentId);
            // Consume ≠ authorize-release ≠ confirm-physical.
          }}
          onRequestPhysicalHandoff={(studentId) => {
            const match =
              dismissals.find(
                (d) =>
                  d.studentId === studentId &&
                  ['ready_for_pickup', 'release_authorized'].includes(d.state),
              ) ?? null;
            if (match) {
              setConfirmFor(match);
            } else {
              setBoardError(
                `No ready dismissal for student ${studentId.slice(0, 8)}… after consume — stage/ready the student on this Enhanced session, then confirm physical handoff (consume and physical stay separate).`,
              );
            }
          }}
          onGuardianArrivalRecorded={() => setGuardianArrivalNonce((n) => n + 1)}
        />
      ) : null}

      {mode === 'ENHANCED_SECURITY' && actor && enhancedVisitId ? (
        <GuardianPickupPanel
          key={`guardian:${actorSchoolId ?? 'none'}:${enhancedVisitId}`}
          actor={actor}
          sessionId={activeSession?.sessionId ?? ''}
          visitId={enhancedVisitId}
          studentIds={studentIdsForVisit(visits, enhancedVisitId, actorSchoolId)}
          mode={mode}
          online={online}
          dataStale={dataStale}
          dismissals={dismissals}
          arrivalNonce={guardianArrivalNonce}
          onDismissalUpdated={(updated) =>
            setDismissals((list) => applyActionDismissal(list, updated))
          }
        />
      ) : null}

      {boardError ? <div className="banner error">{boardError}</div> : null}
      {!online ? (
        <div className="banner offline">
          Offline — handoff / release mutations will not auto-queue.
        </div>
      ) : null}

      <h2>Pickup staff — ready students</h2>
      <p className="muted">
        Physical handoff confirmation with short confirm step. No bulk mark-collected. No bay UI.
        Retain keeps leftovers supervised — never collected. Active visits: {visitsForSchool(visits, actorSchoolId).length}
      </p>

      {loading ? (
        <div className="card-grid">
          <div className="skeleton" />
        </div>
      ) : readyList.length === 0 ? (
        <div className="banner normal">No students ready for handoff</div>
      ) : (
        <div className="card-grid">
          {readyList.map((d) => (
            <DismissalCard
              key={d.dismissalId}
              dismissal={d}
              workspace="pickup"
              online={online}
              busy={busyId === d.dismissalId}
              error={cardErrors[d.dismissalId]}
              allowHoldRetain={allowHoldRetain}
              onHandoff={() => setConfirmFor(d)}
              onRetain={allowHoldRetain ? () => setRetainFor(d) : undefined}
            />
          ))}
        </div>
      )}

      {canViewHolds ? (
        <div style={{ marginTop: '2rem' }}>
          <PickupHoldStatusList held={heldList} dataStale={dataStale} online={online} />
        </div>
      ) : null}

      <h3 style={{ marginTop: '2rem' }}>Retained / supervised (not collected)</h3>
      <ul>
        {retainedList.map((d) => (
          <li key={d.dismissalId}>
            <span className="chip retained">{studentDisplay(d.studentId).displayName}</span> ·{' '}
            {d.state} · {supervisionSummary(d)}
          </li>
        ))}
        {retainedList.length === 0 ? <li className="muted">None</li> : null}
      </ul>

      
      {mode === 'ENHANCED_SECURITY' ? (() => {
        if (!demo) return null; // P2-085t Oak-only; P2-093c dev flag only (demoHelpersEnabled).
        const jordanDismissal =
          dismissals.find((d) => d.studentId === demo.studentId) ??
          dismissals.find((d) => d.dismissalId === demo.dismissalId) ??
          null;
        const outcomeState =
          jordanDismissal?.state ??
          (enhancedPhysicalDone ? 'handed_over' : enhancedReleaseCommitId ? 'ready_for_pickup' : null);
        if (!enhancedConsumedStudentId && !enhancedPhysicalDone && !jordanDismissal) return null;
        const domain = domainOutcomeLabel(outcomeState);
        const broad = broadStatusLabel(mapDismissalToBroad(outcomeState));
        const summary = formatSharedDemoOutcome({
          state: outcomeState,
          consumeCommitId: enhancedReleaseCommitId,
          dismissalReleaseCommitId: jordanDismissal?.releaseCommitId ?? null,
        });
        const done = outcomeState === 'handed_over' || enhancedPhysicalDone;
        return (
          <div
            className={`banner ${done ? 'normal' : 'loading'}`}
            role="status"
            data-shared-outcome="jordan-enhanced"
            data-domain-state={outcomeState ?? ''}
            data-broad={mapDismissalToBroad(outcomeState) ?? ''}
          >
            <strong>Shared Enhanced outcome — Jordan (same session as Parent / RCC)</strong>
            <ul className="muted">
              <li>
                sessionId: {activeSession?.sessionId ?? demo.sessionId}
              </li>
              <li>
                studentId: {enhancedConsumedStudentId ?? demo.studentId}
                {' '}
                ({studentDisplay(enhancedConsumedStudentId ?? demo.studentId).displayName})
              </li>
              <li>
                consume (validate→reserve→commit):{' '}
                {enhancedReleaseCommitId
                  ? `committed (${enhancedReleaseCommitId.slice(0, 8)}…) — consume ≠ physical`
                  : 'pending'}
              </li>
              <li>
                domain state: {outcomeState ?? '—'} · {domain}
              </li>
              <li>
                Parent/RCC broad label: {broad}
                {outcomeState === 'release_authorized'
                  ? ' (Authorized release — physical not yet confirmed)'
                  : outcomeState === 'handed_over'
                    ? ' (Physical handoff confirmed)'
                    : ''}
              </li>
              <li className="muted">{summary}</li>
            </ul>
            {done ? (
              <div>
                Match point for Parent/RCC: Jordan · <code>handed_over</code> · Physical handoff
                confirmed · broad <strong>Completed</strong>. Consume releaseCommitId stays distinct
                from dismissal releaseCommitId.
              </div>
            ) : outcomeState === 'release_authorized' ? (
              <div>
                Match point for Parent/RCC: Jordan · <code>release_authorized</code> · Authorized
                release · broad <strong>Pickup in progress</strong> — confirm physical next.
              </div>
            ) : (
              <div className="muted">
                After consume, confirm physical on the ready dismissal to reach{' '}
                <code>handed_over</code> (Physical handoff confirmed).
              </div>
            )}
          </div>
        );
      })() : null}

      <h3 style={{ marginTop: '2rem' }}>Physical handoff completed</h3>
      <ul>
        {completed.map((d) => (
          <li key={d.dismissalId}>
            <span className="chip physical">{studentDisplay(d.studentId).displayName}</span> ·
            handed_over
          </li>
        ))}
        {completed.length === 0 ? <li className="muted">None yet</li> : null}
      </ul>

      {confirmFor && mode && readyCardFlow(mode as OperatingMode) === 'enhanced-two-step' ? (
        <EnhancedReadyCardDialog
          studentName={studentDisplay(confirmFor.studentId).displayName}
          dismissal={dismissals.find((d) => d.dismissalId === confirmFor.dismissalId) ?? null}
          online={online}
          dataStale={dataStale}
          busy={busyId === confirmFor.dismissalId}
          notice={enhancedNotice}
          error={enhancedError}
          onAuthorize={() => void runEnhancedStep('authorize', confirmFor.dismissalId)}
          onConfirmPhysical={() => void runEnhancedStep('physical', confirmFor.dismissalId)}
          onClose={() => {
            setConfirmFor(null);
            setEnhancedNotice(null);
            setEnhancedError(null);
          }}
        />
      ) : null}

      {confirmFor && mode && readyCardFlow(mode as OperatingMode) === 'standard-single-confirm' ? (
        <HandoffConfirmDialog
          studentName={studentDisplay(confirmFor.studentId).displayName}
          visitId={confirmFor.visitId ?? '—'}
          mode={mode as OperatingMode}
          busy={busyId === confirmFor.dismissalId}
          onCancel={() => setConfirmFor(null)}
          onConfirm={() => void commitHandoff(confirmFor)}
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
