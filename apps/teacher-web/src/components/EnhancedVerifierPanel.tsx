'use client';

import { useMemo, useState } from 'react';
import {
  authFromSession,
  ApiClientError,
  commitConsumption,
  recordDriverVerification,
  reserveRelease,
  validateQrPresentation,
  type CommitConsumptionResponse,
  type QrValidateResponse,
  type ReserveReleaseResponse,
} from '@/lib/api';
import {
  buildEnhancedChips,
  canReserveAndCommit,
  canUseEnhancedVerifierControls,
  canWriteDriverVerification,
  formatEnhancedDenial,
} from '@/lib/enhanced-verification';
import { newIdempotencyKey } from '@/lib/idempotency';
import {
  RESERVE_REVISION_UNKNOWN_COPY,
  knownAuthorizationRevision,
  runDriverVerificationStep,
} from '@/lib/driverVerification';
import { GuardianArrivalPanel } from '@/components/GuardianArrivalPanel';
import type { ActorSession, ConnectionStatus, OperatingMode } from '@/lib/types';

/**
 * Enhanced pickup verifier panel (P2-006).
 * Validate ≠ consume. Reserve→commit is the consume path.
 * Physical handoff stays a separate confirm step.
 * Camera path is not available in headless/simulated — operator-assisted
 * opaque token entry calls the same validate endpoint.
 */
export function EnhancedVerifierPanel({
  actor,
  sessionId,
  visitId,
  token,
  onTokenChange,
  demoToken = '',
  studentIds = [],
  mode,
  online,
  connection,
  onConsumptionCommitted,
  onRequestPhysicalHandoff,
  onGuardianArrivalRecorded,
  physicalCompleted,
}: {
  actor: ActorSession;
  sessionId: string;
  visitId: string;
  /**
   * P2-093c: operator-typed opaque token, owned by the page (lib/qrTokenField.ts) so a panel
   * remount on board load / re-snapshot never wipes or replaces it. Never seed-prefilled.
   */
  token: string;
  onTokenChange: (token: string) => void;
  /** Dev-only (NODE_ENV=development + NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1): explicit fill button. '' hides it. */
  demoToken?: string;
  /** Students on the Enhanced visit — for guardian-arrival list. */
  studentIds?: readonly string[];
  mode?: OperatingMode | null;
  online: boolean;
  connection: ConnectionStatus;
  onConsumptionCommitted?: (releaseCommitId: string, studentId: string) => void;
  onRequestPhysicalHandoff?: (studentId: string) => void;
  /** P2-093: forwarded to GuardianArrivalPanel. */
  onGuardianArrivalRecorded?: (studentId: string) => void;
  physicalCompleted?: boolean;
}) {
  const roles = actor.roles;
  const canControls = canUseEnhancedVerifierControls(roles);
  const canConsume = canReserveAndCommit(roles);
  const canVerifyDriver = canWriteDriverVerification(roles);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [validateResult, setValidateResult] = useState<QrValidateResponse | null>(null);
  const [reservation, setReservation] = useState<ReserveReleaseResponse | null>(null);
  const [commit, setCommit] = useState<CommitConsumptionResponse | null>(null);
  const [driverVerified, setDriverVerified] = useState(false);
  const [releasePending, setReleasePending] = useState(false);

  const auth = authFromSession(actor);

  const chips = useMemo(
    () =>
      buildEnhancedChips({
        qrValidated: Boolean(validateResult?.valid),
        driverVerified,
        releaseCommitPending: releasePending,
        releaseCommitDone: Boolean(commit?.releaseCommitId),
        physicalCompleted: Boolean(physicalCompleted),
        denied: Boolean(validateResult && !validateResult.valid),
      }),
    [validateResult, driverVerified, releasePending, commit, physicalCompleted],
  );

  async function runValidate() {
    if (!online || !canControls) return;
    setBusy('validate');
    setError(null);
    try {
      const res = await validateQrPresentation(
        auth,
        { opaqueToken: token.trim(), visitId },
        newIdempotencyKey('qr-validate'),
      );
      setValidateResult(res);
      if (!res.valid) {
        setError(formatEnhancedDenial(res.reasonCode ?? 'INVALID', res.message));
      }
    } catch (e) {
      setValidateResult(null);
      setError(
        e instanceof ApiClientError
          ? formatEnhancedDenial(e.code, e.message)
          : 'Validate failed',
      );
    } finally {
      setBusy(null);
    }
  }

  async function runRecordDriverVerification() {
    if (!online || !canVerifyDriver || !validateResult?.valid) return;
    // P2-127t: driverPersonId = the recorded delegate grant (validateResult.delegationId),
    // never a placeholder; missing id fails closed; 422/403 show an error and clear busy.
    await runDriverVerificationStep(
      validateResult,
      (body) => recordDriverVerification(auth, visitId, body, newIdempotencyKey('driver-ver')),
      { setBusy, setError, setDriverVerified },
    );
  }

  async function runReserve() {
    if (!online || !canConsume || !validateResult?.valid || !validateResult.delegationId) return;
    if (connection === 'offline') {
      setError(
        formatEnhancedDenial(
          'NETWORK_ERROR',
          'Cannot reserve while offline — mutations are not queued for background replay.',
        ),
      );
      return;
    }
    // P2-127t / P2-120f: never default the revision. Reserve requires it (ReserveReleaseRequest),
    // so an unknown revision fails closed instead of sending a guessed 1.
    const authorizationRevision = knownAuthorizationRevision(validateResult);
    if (authorizationRevision === undefined) {
      setError(RESERVE_REVISION_UNKNOWN_COPY);
      return;
    }
    setBusy('reserve');
    setError(null);
    setReleasePending(true);
    try {
      const res = await reserveRelease(
        auth,
        validateResult.delegationId,
        {
          studentId: validateResult.studentId!,
          sessionId,
          authorizationRevision,
          edgeEpoch: 1,
          visitId,
        },
        newIdempotencyKey('reserve-release'),
      );
      setReservation(res);
    } catch (e) {
      setReleasePending(false);
      setError(
        e instanceof ApiClientError
          ? formatEnhancedDenial(e.code, e.message)
          : 'Reserve failed',
      );
    } finally {
      setBusy(null);
    }
  }

  async function runCommit() {
    if (!online || !canConsume || !validateResult?.delegationId || !reservation) return;
    if (connection === 'offline') {
      setError(
        formatEnhancedDenial(
          'NETWORK_ERROR',
          'Cannot commit while offline — mutations are not queued for background replay.',
        ),
      );
      return;
    }
    setBusy('commit');
    setError(null);
    setReleasePending(true);
    try {
      const res = await commitConsumption(
        auth,
        validateResult.delegationId,
        { reservationId: reservation.reservationId },
        newIdempotencyKey('commit-consumption'),
      );
      setCommit(res);
      setReleasePending(false);
      onConsumptionCommitted?.(res.releaseCommitId, res.studentId);
      if (res.staffAlertRecommended) {
        setError(
          formatEnhancedDenial(
            'ALREADY_COMMITTED',
            'Server reports already committed — staff alert recommended.',
          ),
        );
      }
    } catch (e) {
      setReleasePending(false);
      setError(
        e instanceof ApiClientError
          ? formatEnhancedDenial(e.code, e.message)
          : 'Commit failed',
      );
    } finally {
      setBusy(null);
    }
  }

  if (!canControls) {
    return (
      <div className="banner denied">
        Enhanced verifier controls require pickup_staff or enhanced_verifier. This actor cannot
        open Scan / Validate tooling.
      </div>
    );
  }

  return (
    <section className="panel enhanced-verifier" aria-label="Enhanced verifier panel">
      <h2>Enhanced verifier</h2>
      <p className="muted">
        Session mode Enhanced (server-pinned). Validate QR ≠ consume. Reserve → commit-consumption
        is the consume path. Physical handoff remains a separate confirm. Vehicle match ≠ driver
        identity. No optimistic success — chips update only after server results. Simulated /
        synthetic only.
      </p>

      <div className="chip-row" role="list" aria-label="Enhanced verification chips">
        {chips.map((c) => (
          <span key={c.id} className={`chip enhanced-chip ${c.status}`} role="listitem">
            {c.label}
          </span>
        ))}
      </div>

      <div className="banner normal" style={{ marginTop: '0.75rem' }}>
        <strong>Camera path:</strong> not available in this headless/simulated environment.
        Operator-assisted opaque token entry below calls the <em>same</em>{' '}
        <code>POST /v1/qr-presentations/validate</code> endpoint (not a weaker bypass).
      </div>

      <div className="actions" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
        <label htmlFor="qr-token">
          Opaque QR token (operator-assisted)
          <input
            id="qr-token"
            className="reason-input"
            value={token}
            onChange={(e) => onTokenChange(e.target.value)}
            disabled={!!busy || !online}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {demoToken ? (
          <button
            type="button"
            className="btn"
            data-testid="fill-demo-token"
            disabled={!!busy || !online}
            onClick={() => onTokenChange(demoToken)}
          >
            Fill demo token (dev only)
          </button>
        ) : null}
        {visitId ? (
          <p className="muted">Visit: {visitId}</p>
        ) : (
          <p className="muted" data-testid="enhanced-no-visit">
            No Enhanced visit for your school on this board.
          </p>
        )}

        <div className="actions">
          <button
            type="button"
            className="btn primary"
            disabled={!!busy || !online || !token.trim() || !visitId}
            onClick={() => void runValidate()}
          >
            {busy === 'validate' ? 'Validating…' : 'Validate QR (does not consume)'}
          </button>
          {canVerifyDriver ? (
            <button
              type="button"
              className="btn"
              disabled={!!busy || !online || !validateResult?.valid || driverVerified}
              onClick={() => void runRecordDriverVerification()}
              title="Records school-approved driver evidence — not vehicle match"
            >
              {busy === 'driver'
                ? 'Recording…'
                : driverVerified
                  ? 'Driver verified'
                  : 'Record driver verification'}
            </button>
          ) : (
            <span className="muted">
              Driver verification write requires enhanced_verifier (pickup_staff can still
              validate / reserve / commit).
            </span>
          )}
          {canConsume ? (
            <>
              <button
                type="button"
                className="btn primary"
                disabled={
                  !!busy || !online || !validateResult?.valid || !!reservation || !!commit
                }
                onClick={() => void runReserve()}
              >
                {busy === 'reserve' ? 'Reserving…' : 'Reserve release'}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={!!busy || !online || !reservation || !!commit}
                onClick={() => void runCommit()}
              >
                {busy === 'commit' ? 'Committing…' : 'Commit consumption'}
              </button>
            </>
          ) : (
            <span className="muted">
              Reserve/commit require pickup_staff (enhanced_verifier may validate only).
            </span>
          )}
          <button
            type="button"
            className="btn"
            disabled={!commit?.releaseCommitId || !validateResult?.studentId}
            onClick={() =>
              validateResult?.studentId &&
              onRequestPhysicalHandoff?.(validateResult.studentId)
            }
            title="Physical handoff is separate from consume"
          >
            Continue to physical handoff confirm…
          </button>
        </div>
      </div>

      {validateResult ? (
        <div className="panel" style={{ marginTop: '0.75rem' }}>
          <h3>Grant / delegation context (from validate)</h3>
          <ul className="muted">
            <li>
              valid: {String(validateResult.valid)} (consumed: {String(validateResult.consumed)})
            </li>
            <li>delegationId: {validateResult.delegationId ?? '—'}</li>
            <li>studentId: {validateResult.studentId ?? '—'}</li>
            <li>state: {validateResult.state ?? '—'}</li>
            <li>authorizationRevision: {validateResult.authorizationRevision ?? '—'}</li>
            <li>reasonCode: {validateResult.reasonCode ?? '—'}</li>
          </ul>
          <p className="muted">
            QR validated ≠ durable permission — recheck at commit. A second validate must leave
            the grant active until reserve→commit.
          </p>
        </div>
      ) : null}

      {reservation ? (
        <p className="muted">
          Reservation {reservation.reservationId} expires {reservation.expiresAt}
          {reservation.replay ? ' (idempotent replay)' : ''}
        </p>
      ) : null}
      {commit ? (
        <p className="muted">
          Consumed releaseCommitId={commit.releaseCommitId} state={commit.delegationState}
          {commit.replay ? ' (idempotent replay)' : ''} — physical handoff still separate.
        </p>
      ) : null}

      {error ? <div className="banner error">{error}</div> : null}
      {!online ? (
        <div className="banner offline">
          Offline — Enhanced validate/reserve/commit will not auto-queue for background replay.
        </div>
      ) : null}

      {visitId ? (
      <GuardianArrivalPanel
        actor={actor}
        visitId={visitId}
        studentIds={studentIds.length ? studentIds : (validateResult?.studentId ? [validateResult.studentId] : [])}
        mode={mode ?? 'ENHANCED_SECURITY'}
        online={online}
        onArrivalRecorded={onGuardianArrivalRecorded}
      />
      ) : null}
    </section>
  );
}
