/**
 * TASK-P2-078 — Confirm guardian present (Enhanced pickup checkpoint).
 * Visibility/action for pickup_staff | enhanced_verifier only.
 * Does not imply pickup authority, handoff, or hold clear.
 */
'use client';

import { useMemo, useState } from 'react';
import {
  ApiClientError,
  authFromSession,
  confirmGuardianArrival,
} from '@/lib/api';
import {
  GUARDIAN_ARRIVAL_CONFIRMED_COPY,
  GUARDIAN_ARRIVAL_SEE_OFFICE,
  arrivalClearsHolds,
  arrivalEnablesHandoff,
  arrivalGrantsNoAuthority,
  canConfirmGuardianArrival,
  formatGuardianArrivalError,
  guardianArrivalActionVisible,
  guardianShowsSeeOffice,
  linkedActiveGuardiansForStudent,
  type LinkedGuardianOption,
} from '@/lib/guardianArrival';
import { newIdempotencyKey } from '@/lib/idempotency';
import { studentDisplay } from '@/lib/synthetic-roster';
import type { ActorSession, OperatingMode } from '@/lib/types';

export function GuardianArrivalPanel({
  actor,
  visitId,
  studentIds,
  mode,
  online,
}: {
  actor: ActorSession;
  visitId: string;
  /** Students on this visit (visit.studentIds). */
  studentIds: readonly string[];
  mode: OperatingMode | null | undefined;
  online: boolean;
}) {
  const canAct = canConfirmGuardianArrival(actor.roles);
  const visible = guardianArrivalActionVisible({ roles: actor.roles, mode });

  const [studentId, setStudentId] = useState<string>(studentIds[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);
  const [handoffEnabledByArrival, setHandoffEnabledByArrival] = useState(false);
  const [holdsClearedByArrival, setHoldsClearedByArrival] = useState(false);

  const guardians = useMemo(
    () => (studentId ? linkedActiveGuardiansForStudent(studentId) : []),
    [studentId],
  );

  if (!visible) return null;

  if (!canAct) {
    return (
      <div className="banner denied" data-testid="guardian-arrival-denied">
        Confirm guardian present requires pickup_staff or enhanced_verifier.
      </div>
    );
  }

  async function confirm(g: LinkedGuardianOption) {
    if (!online || busy || guardianShowsSeeOffice(g) || !studentId) return;
    setBusy(true);
    setError(null);
    try {
      const auth = authFromSession(actor);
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
      // Hard constraints: never treat arrival as handoff enable or hold clear.
      setHandoffEnabledByArrival(arrivalEnablesHandoff(res));
      setHoldsClearedByArrival(arrivalClearsHolds(res));
      setConfirmedFor(`${g.guardianUserId}:${studentId}`);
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

  return (
    <section
      className="panel"
      data-testid="guardian-arrival-panel"
      data-arrival-grants-authority="false"
      data-handoff-enabled-by-arrival={handoffEnabledByArrival ? 'true' : 'false'}
      data-holds-cleared-by-arrival={holdsClearedByArrival ? 'true' : 'false'}
      aria-label="Confirm guardian present"
    >
      <h3 style={{ marginTop: 0 }}>Confirm guardian present</h3>
      <p className="muted">
        Checkpoint confirmation only (Option A). Lists linked active guardians by name. Does{' '}
        <strong>not</strong> grant pickup authority, confirm handoff, clear holds, authorize exit,
        or mark collected. No QR bypass. Enhanced mode only.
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
              setConfirmedFor(null);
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

      <ul data-testid="guardian-arrival-list" className="actor-list">
        {guardians.length === 0 ? (
          <li className="muted" data-testid="guardian-arrival-empty">
            No linked active guardians for this student
          </li>
        ) : (
          guardians.map((g) => {
            const seeOffice = guardianShowsSeeOffice(g);
            const confirmed = confirmedFor === `${g.guardianUserId}:${studentId}`;
            return (
              <li
                key={g.guardianUserId}
                data-testid="guardian-arrival-option"
                data-guardian-id={g.guardianUserId}
                data-restricted={seeOffice ? 'true' : 'false'}
              >
                <div>
                  <strong data-testid="guardian-arrival-name">{g.displayName}</strong>{' '}
                  <span className="sim-label">Synthetic</span>
                </div>
                {seeOffice ? (
                  <div className="banner denied" data-testid="guardian-arrival-see-office">
                    {GUARDIAN_ARRIVAL_SEE_OFFICE}
                  </div>
                ) : confirmed ? (
                  <div className="banner normal" data-testid="guardian-arrival-confirmed" role="status">
                    {GUARDIAN_ARRIVAL_CONFIRMED_COPY}
                  </div>
                ) : (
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
                )}
              </li>
            );
          })
        )}
      </ul>

      {error ? (
        <div className="banner error" role="alert" data-testid="guardian-arrival-error">
          {error}
        </div>
      ) : null}
    </section>
  );
}
