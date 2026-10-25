/**
 * TASK-P2-093 — Enhanced guardian pickup (no delegation), pickup_staff only.
 * Arrival (GuardianArrivalPanel) → reserve → commit → authorize release → physical handoff.
 * Every step is its own explicit button; nothing auto-chains. Only partyType is shown.
 * Holds and a stale/disconnected board block every step. Retain is untouched.
 */
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiClientError,
  authFromSession,
  authorizeHandoff,
  commitReservation,
  confirmPhysicalHandoff,
  listVisitStudentGuardians,
  reserveVisitRelease,
} from '@/lib/api';
import {
  EMPTY_GUARDIAN_PICKUP,
  GUARDIAN_PICKUP_RECOVERED_NOTICE,
  GUARDIAN_PICKUP_REPLAY_NOTE,
  applyCommitResult,
  applyReserveResult,
  formatGuardianPickupRefusal,
  guardianPickupBlock,
  guardianPanelView,
  guardianPickupVisible,
  partyDisplayFields,
  type GuardianPickupProgress,
  type GuardianPickupStepId,
} from '@/lib/guardianPickup';
import { newIdempotencyKey } from '@/lib/idempotency';
import { studentDisplay } from '@/lib/synthetic-roster';
import type { ActorSession, DismissalDto, OperatingMode } from '@/lib/types';

/** Same edge epoch the existing Enhanced (delegation) reserve sends; SessionDto exposes none. */
const GUARDIAN_PICKUP_EDGE_EPOCH = 1;

const STEP_LABEL: Record<GuardianPickupStepId, string> = {
  arrival: '1. Guardian arrival (confirm above)',
  reserve: '2. Reserve release',
  commit: '3. Commit consumption',
  authorize: '4. Authorize release',
  physical: '5. Confirm physical handoff',
};

export function GuardianPickupPanel({
  actor,
  sessionId,
  visitId,
  studentIds,
  mode,
  online,
  dataStale,
  dismissals,
  arrivalNonce,
  onDismissalUpdated,
}: {
  actor: ActorSession;
  sessionId: string;
  visitId: string;
  studentIds: readonly string[];
  mode: OperatingMode | null | undefined;
  online: boolean;
  dataStale: boolean;
  dismissals: readonly DismissalDto[];
  /** Bumped by the page when GuardianArrivalPanel records an arrival → refetch partyRecorded. */
  arrivalNonce?: number;
  onDismissalUpdated?: (d: DismissalDto) => void;
}) {
  const visible = guardianPickupVisible({ roles: actor.roles, mode });
  const [studentId, setStudentId] = useState<string>(studentIds[0] ?? '');
  const [progress, setProgress] = useState<GuardianPickupProgress>(EMPTY_GUARDIAN_PICKUP);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Per-step Idempotency-Key: reused on unknown outcome (network/5xx), cleared on answer. */
  const keys = useRef<Partial<Record<GuardianPickupStepId, string>>>({});

  useEffect(() => {
    if (!studentIds.includes(studentId)) setStudentId(studentIds[0] ?? '');
  }, [studentIds, studentId]);

  useEffect(() => {
    setProgress(EMPTY_GUARDIAN_PICKUP);
    setError(null);
    setNotice(null);
    keys.current = {};
  }, [visitId, studentId]);

  const loadParty = useCallback(async () => {
    if (!visible || !visitId || !studentId) return;
    try {
      const res = await listVisitStudentGuardians(authFromSession(actor), visitId, studentId);
      // Only partyRecorded is used — guardian names/ids are not kept here.
      setProgress((p) => ({ ...p, partyRecorded: res.partyRecorded ?? 'none' }));
    } catch {
      setProgress((p) => ({ ...p, partyRecorded: 'unknown' }));
    }
  }, [actor, visible, visitId, studentId]);

  useEffect(() => {
    void loadParty();
  }, [loadParty, arrivalNonce]);

  if (mode !== 'ENHANCED_SECURITY') return null;
  if (!visible) {
    return (
      <div className="banner denied" data-testid="guardian-pickup-denied">
        Guardian pickup (reserve / commit / handoff) requires pickup_staff.
      </div>
    );
  }

  const dismissal =
    dismissals.find((d) => d.studentId === studentId && d.visitId === visitId) ??
    dismissals.find((d) => d.studentId === studentId) ??
    null;
  const blocked = guardianPickupBlock({ roles: actor.roles, online, dataStale, dismissal });
  const nowMs = Date.now();

  async function run(step: GuardianPickupStepId, fn: (key: string) => Promise<void>) {
    if (busy) return;
    const key = (keys.current[step] ??= newIdempotencyKey(`guardian-${step}`));
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn(key);
      delete keys.current[step];
    } catch (e) {
      const status = e instanceof ApiClientError ? e.status : 0;
      const code = e instanceof ApiClientError ? e.code : 'NETWORK_ERROR';
      // A definite answer (4xx) ends this key; an unknown outcome keeps it for a safe retry.
      if (status >= 400 && status < 500) delete keys.current[step];
      setError(formatGuardianPickupRefusal(status, code));
    } finally {
      setBusy(false);
    }
  }

  const auth = authFromSession(actor);

  const onReserve = () =>
    run('reserve', async (key) => {
      const res = await reserveVisitRelease(
        auth,
        visitId,
        studentId,
        { sessionId, edgeEpoch: GUARDIAN_PICKUP_EDGE_EPOCH },
        key,
      );
      const { progress: next, replay } = applyReserveResult(progress, res);
      setProgress(next);
      setNotice(
        `Reserved — not yet consumed. Commit is a separate step.${replay ? ` ${GUARDIAN_PICKUP_REPLAY_NOTE}` : ''}`,
      );
    });

  const onCommit = () =>
    run('commit', async (key) => {
      if (!progress.reservation) return;
      const res = await commitReservation(auth, progress.reservation.reservationId, key);
      const { progress: next, replay } = applyCommitResult(progress, res);
      setProgress(next);
      setNotice(
        `Committed — release is not authorized yet. Authorize is a separate step.${replay ? ` ${GUARDIAN_PICKUP_REPLAY_NOTE}` : ''}`,
      );
    });

  const onAuthorize = () =>
    run('authorize', async (key) => {
      if (!dismissal) return;
      const res = await authorizeHandoff(
        auth,
        dismissal.dismissalId,
        { expectedVersion: dismissal.version, visitId },
        key,
      );
      onDismissalUpdated?.(res);
      if (progress.commit && res.releaseCommitId !== progress.commit.releaseCommitId) {
        setError('Release was authorized against a different commit — do not hand over; see office.');
        return;
      }
      setNotice('Release authorized — the student is NOT handed over until physical handoff is confirmed.');
    });

  const onPhysical = () =>
    run('physical', async (key) => {
      if (!dismissal?.releaseCommitId) return;
      const res = await confirmPhysicalHandoff(
        auth,
        dismissal.dismissalId,
        { expectedVersion: dismissal.version, releaseCommitId: dismissal.releaseCommitId },
        key,
      );
      onDismissalUpdated?.(res);
      setNotice('Physical handoff confirmed.');
    });

  const handlers: Partial<Record<GuardianPickupStepId, () => Promise<void>>> = {
    reserve: onReserve,
    commit: onCommit,
    authorize: onAuthorize,
    physical: onPhysical,
  };
  const party = progress.commit ?? progress.reservation;
  /**
   * P2-093e: display model. Delegate party (server partyRecorded / partyType) → neutral note, no
   * checkmarks. N2 recovery (physical from server state after reload) only on the guardian path.
   */
  const view = guardianPanelView(progress, { blocked, dismissal, busy, nowMs, visitId });

  const recovered = view.kind === 'steps' && view.recovered;

  return (
    <section
      className="panel"
      data-testid="guardian-pickup-panel"
      data-auto-chain="false"
      data-party={view.kind === 'delegate' ? 'delegate' : undefined}
    >
      <h2>Guardian pickup (no delegation)</h2>
      <p className="muted">
        Arrival, reserve, commit, authorize and physical handoff are separate steps. Each needs its
        own click.
      </p>
      {studentIds.length > 1 ? (
        <label>
          Student
          <select
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            data-testid="guardian-pickup-student"
          >
            {studentIds.map((s) => (
              <option key={s} value={s}>
                {studentDisplay(s).displayName}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {!studentId ? (
        <p className="muted" data-testid="guardian-pickup-empty">
          No students on this visit.
        </p>
      ) : null}
      {blocked ? (
        <div className="banner denied" role="status" data-testid="guardian-pickup-blocked">
          {blocked}
        </div>
      ) : null}
      {party ? (
        <p data-testid="guardian-pickup-party">
          {Object.entries(partyDisplayFields(party)).map(([k, v]) => (
            <span key={k}>
              {k}: <strong>{v}</strong>
            </span>
          ))}
        </p>
      ) : null}
      {view.kind === 'delegate' ? (
        // P2-093e: delegate (QR) handoff on this visit + student — neutral note, no steps, no
        // checkmarks, no step buttons. Student picker, Recheck and banners are unchanged.
        <p className="muted" role="status" data-testid="guardian-pickup-delegate-note">
          {view.note}{' '}
          <button type="button" className="btn" disabled={busy} onClick={() => void loadParty()}>
            Recheck
          </button>
        </p>
      ) : (
        <ol className="actor-list" data-testid="guardian-pickup-steps">
          {view.steps.map(({ step, done, enabled }) => {
            return (
              <li key={step} data-step={step} data-done={done ? 'true' : 'false'}>
                {step === 'arrival' ? (
                  <span data-testid="guardian-pickup-step-arrival">
                    {STEP_LABEL.arrival} —{' '}
                    {progress.partyRecorded === 'guardian'
                      ? 'guardian recorded'
                      : progress.partyRecorded === 'unknown'
                        ? 'status unknown'
                        : 'not recorded'}{' '}
                    <button type="button" className="btn" disabled={busy} onClick={() => void loadParty()}>
                      Recheck
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn primary"
                    data-testid={`guardian-pickup-step-${step}`}
                    disabled={!enabled}
                    onClick={() => void handlers[step]?.()}
                  >
                    {STEP_LABEL[step]}
                    {done ? ' ✓' : ''}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {recovered && !notice ? (
        <div className="banner info" role="status" data-testid="guardian-pickup-recovered">
          {GUARDIAN_PICKUP_RECOVERED_NOTICE}
        </div>
      ) : null}
      {notice ? (
        <div className="banner info" role="status" data-testid="guardian-pickup-notice">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="banner error" role="alert" data-testid="guardian-pickup-error">
          {error}
        </div>
      ) : null}
    </section>
  );
}
