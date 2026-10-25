/**
 * TASK-P2-078b — Confirm guardian present (Enhanced pickup checkpoint).
 * Loads guardians from listVisitStudentGuardians. No synthetic catalog.
 * Visibility/action for pickup_staff | enhanced_verifier only.
 */
'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  authFromSession,
  confirmGuardianArrival,
  listVisitStudentGuardians,
} from '@/lib/api';
import {
  GUARDIAN_ARRIVAL_CONFIRMED_COPY,
  GUARDIAN_LIST_UNAVAILABLE,
  arrivalClearsHolds,
  arrivalEnablesHandoff,
  arrivalGrantsNoAuthority,
  canConfirmGuardianArrival,
  formatGuardianArrivalError,
  guardianArrivalActionVisible,
  guardianArrivalConfirmed,
  guardianListLoadFromError,
  guardianMayConfirm,
  guardianSeeOfficeLabel,
  guardianShowsSeeOffice,
  type GuardianListLoadState,
} from '@/lib/guardianArrival';
import { newIdempotencyKey } from '@/lib/idempotency';
import { studentDisplay } from '@/lib/synthetic-roster';
import type {
  ActorSession,
  EligibleGuardian,
  OperatingMode,
  VisitStudentGuardiansResponse,
} from '@/lib/types';

export function GuardianArrivalPanel({
  actor,
  visitId,
  studentIds,
  mode,
  online,
  onArrivalRecorded,
}: {
  actor: ActorSession;
  visitId: string;
  /** Students on this visit (visit.studentIds). */
  studentIds: readonly string[];
  mode: OperatingMode | null | undefined;
  online: boolean;
  /** P2-093: notify the page so the guardian pickup panel re-reads partyRecorded. No chaining. */
  onArrivalRecorded?: (studentId: string) => void;
}) {
  const canAct = canConfirmGuardianArrival(actor.roles);
  const visible = guardianArrivalActionVisible({ roles: actor.roles, mode });

  const [studentId, setStudentId] = useState<string>(studentIds[0] ?? '');
  const [listState, setListState] = useState<GuardianListLoadState>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locallyConfirmedId, setLocallyConfirmedId] = useState<string | null>(null);
  const [handoffEnabledByArrival, setHandoffEnabledByArrival] = useState(false);
  const [holdsClearedByArrival, setHoldsClearedByArrival] = useState(false);

  const loadGuardians = useCallback(
    async (opts?: { signal?: AbortSignal }) => {
      if (!studentId || !visitId) {
        setListState({ kind: 'idle' });
        return;
      }
      setListState({ kind: 'loading' });
      try {
        const auth = authFromSession(actor);
        const data = await listVisitStudentGuardians(auth, visitId, studentId, opts?.signal);
        if (opts?.signal?.aborted) return;
        setListState({ kind: 'ready', data });
      } catch (e) {
        if (opts?.signal?.aborted) return;
        if (e instanceof ApiClientError) {
          setListState(
            guardianListLoadFromError({
              status: e.status,
              code: e.code,
              message: e.message,
            }),
          );
        } else {
          setListState({ kind: 'unavailable', reason: GUARDIAN_LIST_UNAVAILABLE });
        }
      }
    },
    [actor, visitId, studentId],
  );

  useEffect(() => {
    if (!visible || !canAct || !online) return;
    const ac = new AbortController();
    void loadGuardians({ signal: ac.signal });
    return () => ac.abort();
  }, [visible, canAct, online, loadGuardians]);

  // Keep studentId in sync when visit students change.
  useEffect(() => {
    if (studentIds.length === 0) {
      setStudentId('');
      return;
    }
    if (!studentIds.includes(studentId)) {
      setStudentId(studentIds[0]);
      setLocallyConfirmedId(null);
    }
  }, [studentIds, studentId]);

  if (!visible) return null;

  if (!canAct) {
    return (
      <div className="banner denied" data-testid="guardian-arrival-denied">
        Confirm guardian present requires pickup_staff or enhanced_verifier.
      </div>
    );
  }

  async function confirm(g: EligibleGuardian) {
    if (!online || busy || !guardianMayConfirm(g) || !studentId) return;
    setBusy(true);
    setError(null);
    try {
      const auth = authFromSession(actor);
      // P2-093: Idempotency-Key on every mutation (arrival included).
      const res = await confirmGuardianArrival(
        auth,
        visitId,
        { studentId, guardianUserId: g.guardianUserId },
        newIdempotencyKey('guardian-arrival'),
      );
      if (!arrivalGrantsNoAuthority(res)) {
        setError('Server response claimed authority — treating as invalid (arrival grants none).');
        return;
      }
      setHandoffEnabledByArrival(arrivalEnablesHandoff(res));
      setHoldsClearedByArrival(arrivalClearsHolds(res));
      setLocallyConfirmedId(g.guardianUserId);
      // Refresh list so partyRecorded / arrivalConfirmed come from the server.
      await loadGuardians();
      onArrivalRecorded?.(studentId);
    } catch (e) {
      if (e instanceof ApiClientError) {
        setError(formatGuardianArrivalError(e.code, e.message));
      } else {
        setError('Guardian arrival failed');
      }
    } finally {
      setBusy(false);
    }
  }

  const ready: VisitStudentGuardiansResponse | null =
    listState.kind === 'ready' ? listState.data : null;

  return (
    <section
      className="panel"
      data-testid="guardian-arrival-panel"
      data-arrival-grants-authority="false"
      data-handoff-enabled-by-arrival={handoffEnabledByArrival ? 'true' : 'false'}
      data-holds-cleared-by-arrival={holdsClearedByArrival ? 'true' : 'false'}
      data-party-recorded={ready?.partyRecorded ?? ''}
      aria-label="Confirm guardian present"
    >
      <h3 style={{ marginTop: 0 }}>Confirm guardian present</h3>
      <p className="muted">
        Checkpoint confirmation only (Option A). Guardians load from{' '}
        <code>GET /v1/visits/…/guardians</code> (names only). Confirm only when{' '}
        <code>confirmable</code>. Does <strong>not</strong> grant pickup authority, confirm handoff,
        clear holds, authorize exit, or mark collected. Enhanced mode only.
      </p>

      {studentIds.length > 1 ? (
        <label htmlFor="arrival-student">
          Student on visit{' '}
          <select
            id="arrival-student"
            className="session-select"
            value={studentId}
            onChange={(e) => {
              setStudentId(e.target.value);
              setLocallyConfirmedId(null);
              setError(null);
            }}
          >
            {studentIds.map((id) => (
              <option key={id} value={id}>
                {studentDisplay(id).displayName}
              </option>
            ))}
          </select>
        </label>
      ) : studentId ? (
        <p className="muted">
          Student: <strong>{studentDisplay(studentId).displayName}</strong>
        </p>
      ) : (
        <p className="muted">No students on this visit</p>
      )}

      {ready ? (
        <p className="muted" data-testid="guardian-arrival-party-recorded">
          Party recorded: <code>{ready.partyRecorded}</code>
        </p>
      ) : null}

      {listState.kind === 'loading' || listState.kind === 'idle' ? (
        <div className="banner loading" data-testid="guardian-arrival-loading">
          Loading guardians…
        </div>
      ) : null}

      {listState.kind === 'unavailable' ? (
        <div className="banner error" role="status" data-testid="guardian-arrival-unavailable">
          {listState.reason}
        </div>
      ) : null}

      {ready ? (
        <ul data-testid="guardian-arrival-list" className="actor-list">
          {ready.guardians.length === 0 ? (
            <li className="muted" data-testid="guardian-arrival-empty">
              No linked active guardians for this student
            </li>
          ) : (
            ready.guardians.map((g) => {
              const seeOffice = guardianShowsSeeOffice(g);
              const confirmed = guardianArrivalConfirmed(g, locallyConfirmedId);
              const mayConfirm = guardianMayConfirm(g);
              return (
                <li
                  key={g.guardianUserId}
                  data-testid="guardian-arrival-option"
                  data-guardian-id={g.guardianUserId}
                  data-restricted={g.restricted ? 'true' : 'false'}
                  data-confirmable={g.confirmable ? 'true' : 'false'}
                  data-arrival-confirmed={g.arrivalConfirmed ? 'true' : 'false'}
                >
                  <div>
                    <strong data-testid="guardian-arrival-name">{g.displayName}</strong>
                  </div>
                  {seeOffice ? (
                    <div className="banner denied" data-testid="guardian-arrival-see-office">
                      {guardianSeeOfficeLabel(g)}
                    </div>
                  ) : confirmed ? (
                    <div
                      className="banner normal"
                      data-testid="guardian-arrival-confirmed"
                      role="status"
                    >
                      {GUARDIAN_ARRIVAL_CONFIRMED_COPY}
                    </div>
                  ) : mayConfirm ? (
                    <button
                      type="button"
                      className="btn primary"
                      data-testid="guardian-arrival-confirm"
                      disabled={!online || busy}
                      onClick={() => void confirm(g)}
                      title="POST /v1/visits/{visitId}/guardian-arrival — grants no authority"
                    >
                      {busy ? 'Confirming…' : 'Confirm guardian present'}
                    </button>
                  ) : (
                    <p className="muted" data-testid="guardian-arrival-not-confirmable">
                      Not confirmable
                      {ready.partyRecorded === 'delegate'
                        ? ' — a different party is already recorded on this visit'
                        : ready.partyRecorded === 'guardian'
                          ? ' — another guardian already confirmed'
                          : ''}
                    </p>
                  )}
                </li>
              );
            })
          )}
        </ul>
      ) : null}

      {error ? (
        <div className="banner error" role="alert" data-testid="guardian-arrival-error">
          {error}
        </div>
      ) : null}
    </section>
  );
}
