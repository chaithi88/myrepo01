import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudApiClient, CloudApiError, defaultConfigFromEnv } from '../api/client.js';
import { OAKRIDGE } from '../api/oakridge.js';
import type { ActionPhase, MeResponse, SessionDto } from '../api/types.js';
import {
  applyResolveAttempt,
  applyRoleAssignmentAttempt,
  decideRoleAssignment,
  type AuditEntry,
} from '../lib/auditTrail.js';
import {
  EXCEPTION_OPERATOR_ROLE,
  SYNTHETIC_EXCEPTION_COVER_USER_ID,
  submitExceptionOperatorGrant,
} from '../lib/exceptionAssign.js';
import { explainTargetMissing, planMismatchedVisitResolve } from '../lib/c3Actions.js';
import { explainSessionError, SESSION_CLOSE_ROLE } from '../lib/sessionClose.js';
import { isAnswered409Refusal, isRefusalNotConflict } from '../lib/serverCodes.js';
import { remainingStudentsFromError, type RemainingStudents } from '../lib/remainingStudents.js';
import {
  explainOwnerError,
  nextOwnerAttempt,
  ownerAttemptRetryable,
  explainEligibleOwnersError,
  ownerChoicesFromEligible,
  shouldFetchEligibleOwners,
  type OwnerChoice,
  ownerSuccessText,
  planOwnerAssign,
  type OwnerAttempt,
} from '../lib/ownerAssign.js';
import {
  explainApprovalError,
  planResolutionProposal,
  planSecondaryApproval,
  secondaryApprovalApplies,
} from '../lib/secondaryApproval.js';
import type { SecondaryReviewDto } from '../api/types.js';
import type { SessionCloseRequest, SessionReopenRequest } from '../components/SessionClosePanel.js';
import type {
  BatchBeginClearingRequest,
  BatchCloseRequest,
  BatchDiscardRequest,
  ReconSnapshot,
  RecordDispositionRequest,
  RevertDispositionRequest,
  VisitCancelRequest,
  VisitExitRequest,
} from '../components/ReconciliationSection.js';
import { canRecordDispositionInRcc, canRevertDispositionInRcc } from '../lib/dispositions.js';
import { canCancelVisits, canDiscardBatches } from '../lib/visitCancel.js';
import { reconDetailsFromError, type ReconDetails } from '../lib/reconBlockers.js';
import { studentLabel } from '../components/RosterDispositions.js';
import {
  canClearBatches,
  canExitVisits,
  classifyReconError,
  explainReconError,
  nextReconAttempt,
  reconAttemptRetryable,
  type ReconAttempt,
  type ReconRoute,
} from '../lib/reconciliation.js';
import {
  apiExceptionToView,
  decideExceptionResolve,
  deriveExceptionsFromDismissals,
  maskExceptions,
  mergeExceptionSources,
  sortExceptions,
  type ExceptionCaseView,
  type SpecResolution,
} from '../lib/exceptions.js';
import { interpretScopedRead, NOT_FOUND_MESSAGE } from '../lib/exceptionBind.js';
import { schoolRoles } from '../lib/rccRoles.js';
import { resolveScreenState, type LiveScreenState } from '../lib/screenState.js';

export interface OpsAction {
  phase: ActionPhase;
  label: string;
  detail?: string;
}

export function useOpsWorkspace() {
  const client = useMemo(() => new CloudApiClient(defaultConfigFromEnv()), []);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [healthOk, setHealthOk] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [session, setSession] = useState<SessionDto | null>(null);
  const [cases, setCases] = useState<ExceptionCaseView[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [serverAuditNote, setServerAuditNote] = useState<string | null>(null);
  const [exceptionApi, setExceptionApi] = useState<'unknown' | 'ok' | 'not_found'>('unknown');
  const [notFoundNote, setNotFoundNote] = useState<string | null>(null);
  const [auditApi, setAuditApi] = useState<'unknown' | 'ok' | 'not_found' | 'denied'>('unknown');
  const [action, setAction] = useState<OpsAction>({ phase: 'idle', label: '' });
  const [reviews, setReviews] = useState<
    Record<string, { review: SecondaryReviewDto | null; error: string | null }>
  >({});
  const [sessionResult, setSessionResult] = useState<string | null>(null);
  const [sessionRemaining, setSessionRemaining] = useState<RemainingStudents | null>(null);
  // P2-131r: snapshot rows for the reconciliation section of SessionClosePanel.
  const [reconSnapshot, setReconSnapshot] = useState<ReconSnapshot | null>(null);
  const [reconResult, setReconResult] = useState<string | null>(null);
  const reconAttempt = useRef<ReconAttempt | null>(null);
  // P2-131a3: structured RECONCILIATION_INCOMPLETE details from the last refused session/batch close or discard.
  const [reconDetails, setReconDetails] = useState<ReconDetails | null>(null);
  const [ownerResults, setOwnerResults] = useState<Record<string, string>>({});
  const ownerAttemptRef = useRef<OwnerAttempt | null>(null);
  /** exceptionId → server eligible-owners list (null = not loaded) or a plain-words read error. */
  const [eligibleOwners, setEligibleOwners] = useState<
    Record<string, { choices: OwnerChoice[] | null; error: string | null }>
  >({});

  const roles = useMemo(
    () => schoolRoles(me, client.schoolId),
    [me, client],
  );

  const screenState: LiveScreenState = resolveScreenState({
    loading,
    offline,
    denied,
    error: Boolean(error),
    stale: false,
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    setOffline(false);
    setConflict(null);
    try {
      const health = await client.health();
      setHealthOk(Boolean(health.ok));
      const who = await client.me();
      setMe(who);
      const roleList = schoolRoles(who, client.schoolId);
      const listed = await client.listSessions();
      const picked =
        listed.sessions.find((s) => s.sessionId === OAKRIDGE.sessionOakEnhanced) ??
        listed.sessions.find((s) => s.status === 'active') ??
        listed.sessions[0] ??
        null;
      setSession(picked);
      if (!picked) setReconSnapshot(null);
      let derived: ExceptionCaseView[] = [];
      if (picked) {
        const snap = await client.getSessionSnapshot(picked.sessionId);
        derived = deriveExceptionsFromDismissals(snap?.dismissals ?? [], {
          sessionId: picked.sessionId,
        });
        setReconSnapshot(
          snap ? { visits: snap.visits ?? [], batches: snap.batches ?? [], dismissals: snap.dismissals ?? [] } : null,
        );
      }
      let apiCases: ExceptionCaseView[] | null = null;
      if (picked) {
        try {
          const listedCases = await client.listExceptions(picked.sessionId);
          apiCases = listedCases.exceptions
            .map((row) => apiExceptionToView(row))
            .filter((row): row is ExceptionCaseView => row !== null);
          setExceptionApi('ok');
          setNotFoundNote(null);
        } catch (err) {
          if (err instanceof CloudApiError && err.status === 404) {
            const read = interpretScopedRead(404, null);
            setExceptionApi('not_found');
            setNotFoundNote(read.kind === 'not_found' ? read.message : NOT_FOUND_MESSAGE);
            apiCases = null;
          } else if (err instanceof CloudApiError && err.isDenied) {
            setExceptionApi('unknown');
            setNotFoundNote(null);
            setDenied(true);
            setError(`${err.code}: ${err.message}`);
          } else {
            throw err;
          }
        }
        try {
          const events = await client.listAuditEvents(picked.sessionId);
          const mapped: AuditEntry[] = events.auditEvents.map((row) => ({
            auditId: row.auditId,
            actorId: row.actorId,
            occurredAt: row.occurredAt,
            action: row.action,
            entityType: row.entityType,
            entityId: row.entityId,
            reason: row.reason ?? null,
            outcome: row.outcome === 'success' ? 'success' : 'denied',
            beforeState: row.beforeState ?? null,
            afterState: row.afterState ?? null,
            source: 'server' as const,
          }));
          setAudit(mapped);
          setAuditApi('ok');
          setServerAuditNote(null);
        } catch (err) {
          if (err instanceof CloudApiError && err.status === 404) {
            const read = interpretScopedRead(404, null);
            setAuditApi('not_found');
            setServerAuditNote(
              read.kind === 'not_found'
                ? `${read.message} GET /v1/audit-events did not return an empty export.`
                : NOT_FOUND_MESSAGE,
            );
          } else if (err instanceof CloudApiError && err.isDenied) {
            setAuditApi('denied');
            setServerAuditNote(`${err.code}: audit read denied. This is not an empty export.`);
          } else {
            throw err;
          }
        }
      } else {
        setExceptionApi('unknown');
        setNotFoundNote(null);
        setAuditApi('unknown');
        setServerAuditNote('No session to scope an audit read.');
      }
      setCases(sortExceptions(maskExceptions(mergeExceptionSources(derived, apiCases), roleList)));
      // P2-042d: approval state from GET /v1/exceptions/{id}/secondary-review, so validity survives reload.
      const nextReviews: Record<string, { review: SecondaryReviewDto | null; error: string | null }> = {};
      for (const item of apiCases ?? []) {
        if (!secondaryApprovalApplies(item.type)) continue;
        try {
          nextReviews[item.exceptionId] = { review: await client.getSecondaryReview(item.exceptionId), error: null };
        } catch (err) {
          nextReviews[item.exceptionId] = {
            review: null,
            error:
              err instanceof CloudApiError
                ? explainApprovalError(err.code, err.message)
                : 'Secondary review read failed.',
          };
        }
      }
      setReviews(nextReviews);
    } catch (err) {
      if (err instanceof CloudApiError && (err.code === 'OFFLINE' || err.status === 0)) {
        setOffline(true);
        setHealthOk(false);
        setError(err.message);
      } else if (err instanceof CloudApiError && err.isDenied) {
        setDenied(true);
        setError(`${err.code}: ${err.message}`);
      } else if (err instanceof CloudApiError && err.isConflict) {
        setConflict(err.message);
        setError(`Conflict ${err.code}: refresh and do not retry the same mutation automatically.`);
      } else {
        setError(err instanceof Error ? err.message : 'Unknown error');
      }
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const resolveCase = useCallback(
    async (item: ExceptionCaseView, resolution: SpecResolution | '', reason: string) => {
      const plan = decideExceptionResolve({
        roles,
        item,
        resolution,
        reason,
        stale: false,
        offline,
      });
      const localAuditId = `local-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      if (!plan.send) {
        const folded = applyResolveAttempt(
          { cases, audit },
          { actorId: me?.actorId ?? client.actorId, now, localAuditId, plan },
        );
        setCases(folded.state.cases);
        setAudit(folded.state.audit);
        setAction({ phase: 'failed', label: 'resolve', detail: folded.message });
        return;
      }
      setAction({ phase: 'pending', label: 'resolve', detail: 'Resolution commit pending' });
      try {
        const body = await client.resolveException(item.exceptionId, plan.body);
        const folded = applyResolveAttempt(
          { cases, audit },
          {
            actorId: me?.actorId ?? client.actorId,
            now,
            localAuditId,
            plan,
            server: { status: 200, body },
          },
        );
        setCases(maskExceptions(folded.state.cases, roles));
        setAudit(folded.state.audit);
        setAction({
          phase: folded.resolved ? 'committed' : 'failed',
          label: 'resolve',
          detail: folded.message,
        });
      } catch (err) {
        const status = err instanceof CloudApiError ? err.status : 0;
        if (err instanceof CloudApiError && err.isConflict) {
          setConflict(err.message);
        }
        const folded = applyResolveAttempt(
          { cases, audit },
          {
            actorId: me?.actorId ?? client.actorId,
            now,
            localAuditId,
            plan,
            server: { status: status || 500, body: null },
          },
        );
        setCases(folded.state.cases);
        setAudit(folded.state.audit);
        const retryable = err instanceof CloudApiError ? err.retryable : false;
        setAction({
          phase: 'failed',
          label: 'resolve',
          detail: `${folded.message}${retryable ? ' Retryable.' : ' Non-retryable.'}`,
        });
      }
    },
    [audit, cases, client, me, offline, roles],
  );

  const disassociateFalseObservation = useCallback(
    async (item: ExceptionCaseView) => {
      const already = Boolean(item.visitDisassociation);
      if (item.type !== 'mismatched_tag_plate' || !item.visitId || !item.sessionId || already) {
        const plan = planMismatchedVisitResolve({
          roles,
          type: item.type,
          visitId: item.visitId,
          sessionId: item.sessionId,
          visitVersion: null,
          evidenceRefs: [],
          alreadyDisassociated: already,
        });
        setAction({
          phase: 'failed',
          label: 'visit resolve',
          detail: plan.send ? explainTargetMissing() : plan.message,
        });
        return;
      }
      setAction({ phase: 'pending', label: 'visit resolve', detail: 'Loading the server visit version.' });
      try {
        const listed = await client.listVisits(item.sessionId);
        const visit = listed.visits.find((row) => row.visitId === item.visitId);
        const plan = planMismatchedVisitResolve({
          roles,
          type: item.type,
          visitId: item.visitId,
          visitVersion: visit?.version ?? null,
          evidenceRefs: [],
          alreadyDisassociated: Boolean(visit?.disassociated),
        });
        if (!plan.send) {
          setAction({ phase: 'failed', label: 'visit resolve', detail: plan.message });
          return;
        }
        const updated = await client.resolveVisitUnknown(plan.visitId, plan.body.expectedVersion);
        setAction({
          phase: 'committed',
          label: 'visit resolve',
          detail: updated.disassociated
            ? `Visit observation disassociated (visit ${updated.visitId}, now ${updated.state}). The exception is not resolved; it stays open. This does not clear a hold or mark a student collected.`
            : `Visit ${updated.visitId} is ${updated.state}, but the response did not report a disassociation. The exception is not resolved.`,
        });
        void refresh();
      } catch (err) {
        if (err instanceof CloudApiError && err.code === 'WORKFLOW_TARGET_MISSING') {
          setAction({ phase: 'failed', label: 'visit resolve', detail: explainTargetMissing(err.message) });
          return;
        }
        if (err instanceof CloudApiError && err.isConflict && !isRefusalNotConflict(err.status, err.code)) setConflict(err.message);
        const detail =
          err instanceof CloudApiError
            ? `${err.code}: ${err.message}. The exception is not resolved.`
            : err instanceof Error
              ? err.message
              : 'Visit resolve failed';
        setAction({ phase: 'failed', label: 'visit resolve', detail });
      }
    },
    [client, refresh, roles],
  );

  const closeSession = useCallback(
    async (request: SessionCloseRequest) => {
      if (!roles.includes(SESSION_CLOSE_ROLE)) {
        setSessionResult(explainSessionError('ROLE_DENIED', 'No request was sent.'));
        return;
      }
      if (!session || session.sessionId !== request.sessionId || session.version !== request.body.expectedVersion) {
        setSessionResult(explainSessionError('VERSION_REQUIRED', 'Use the loaded server version. No request was sent.'));
        return;
      }
      setAction({ phase: 'pending', label: 'session close', detail: 'Close pending' });
      setSessionRemaining(null);
      try {
        const res = await client.closeSession(request.sessionId, request.body);
        setSessionResult(
          `Session closed at server version ${res.session.version}. Closure report ${res.closureReport.closureReportId}. ${res.closureReport.acknowledgements.length} unresolved case(s) acknowledged and still open. No hold was cleared and no student was marked collected.`,
        );
        setAction({ phase: 'committed', label: 'session close', detail: 'Closed' });
        void refresh();
      } catch (err) {
        const code = err instanceof CloudApiError ? err.code : 'UNKNOWN';
        const message = err instanceof Error ? err.message : undefined;
        if (err instanceof CloudApiError && err.isConflict && !isRefusalNotConflict(err.status, err.code)) setConflict(err.message);
        // PRD-009.2: name who remains from the structured details only (never the message).
        setSessionRemaining(err instanceof CloudApiError ? remainingStudentsFromError(err.code, err.details) : null);
        // P2-131a3: RECONCILIATION_INCOMPLETE may carry structured remaining visits / batches.
        setReconDetails(err instanceof CloudApiError ? reconDetailsFromError(err.code, err.details) : null);
        setSessionResult(explainSessionError(code, message));
        setAction({ phase: 'failed', label: 'session close', detail: code });
        // After an answered 409 refusal, re-read server state (read only; close is never resent).
        if (isAnswered409Refusal(err)) await refresh();
      }
    },
    [client, refresh, roles, session],
  );

  const reopenSession = useCallback(
    async (request: SessionReopenRequest) => {
      if (!roles.includes(SESSION_CLOSE_ROLE)) {
        setSessionResult(explainSessionError('ROLE_DENIED', 'No request was sent.'));
        return;
      }
      if (!request.body.reason.trim()) {
        setSessionResult(explainSessionError('REASON_REQUIRED', 'No request was sent.'));
        return;
      }
      if (!session || session.sessionId !== request.sessionId || session.version !== request.body.expectedVersion) {
        setSessionResult(explainSessionError('VERSION_REQUIRED', 'Use the loaded server version. No request was sent.'));
        return;
      }
      setAction({ phase: 'pending', label: 'session reopen', detail: 'Reopen pending' });
      try {
        const res = await client.reopenSession(request.sessionId, request.body);
        setSessionResult(
          `Session ${res.session.status} at server version ${res.session.version}. Closure report ${res.closureReportId} unchanged. Commands not replayed, authorizations not restored, handoff status unchanged.`,
        );
        setAction({ phase: 'committed', label: 'session reopen', detail: 'Reopened' });
        void refresh();
      } catch (err) {
        const code = err instanceof CloudApiError ? err.code : 'UNKNOWN';
        const message = err instanceof Error ? err.message : undefined;
        if (err instanceof CloudApiError && err.isConflict && !isRefusalNotConflict(err.status, err.code)) setConflict(err.message);
        setSessionResult(explainSessionError(code, message));
        setAction({ phase: 'failed', label: 'session reopen', detail: code });
      }
    },
    [client, refresh, roles, session],
  );

  /**
   * P2-131r: visit exit and batch begin-clearing / close (P2-131a), rcc_operator only. One
   * Idempotency-Key per attempt, reused only when retrying the same target + body after no answer.
   * STALE_VERSION / VERSION_CONFLICT are conflicts (reload, never auto-retry); every other contract
   * 409 is a refusal shown as "CODE: plain words (server detail)".
   */
  const runRecon = useCallback(
    async (
      label: string,
      route: ReconRoute,
      targetId: string,
      body: unknown,
      send: (key: string) => Promise<{ state: string; version: number }>,
      describe: (res: { state: string; version: number }) => string,
    ) => {
      const gate: Partial<Record<ReconRoute, [boolean, string]>> = {
        'visit-exit': [canExitVisits(roles), 'rcc_operator'],
        'batch-begin-clearing': [canClearBatches(roles), 'rcc_operator'],
        'batch-close': [canClearBatches(roles), 'rcc_operator'],
        'visit-cancel': [canCancelVisits(roles), 'rcc_operator'],
        'batch-discard': [canDiscardBatches(roles), 'rcc_operator'],
        'mark-absent': [canRecordDispositionInRcc(roles), 'school_admin'],
        'dismiss-other-method': [canRecordDispositionInRcc(roles), 'school_admin'],
        'dismissal-revert': [canRevertDispositionInRcc(roles), 'school_admin'],
      };
      const [allowed, who] = gate[route] ?? [false, 'not available'];
      if (!allowed) {
        setReconResult(`ROLE_DENIED: ${label} is ${who} only here. No request was sent.`);
        return;
      }
      if (offline) {
        setReconResult(`OFFLINE: ${label} is not queued while offline. No request was sent.`);
        return;
      }
      const attempt = nextReconAttempt(reconAttempt.current, route, targetId, body);
      reconAttempt.current = attempt;
      setAction({ phase: 'pending', label, detail: `${label} pending` });
      try {
        const res = await send(attempt.key);
        reconAttempt.current = { ...attempt, open: false };
        setReconDetails(null);
        setReconResult(describe(res));
        setAction({ phase: 'committed', label, detail: `${res.state} v${res.version}` });
        void refresh();
      } catch (err) {
        reconAttempt.current = { ...attempt, open: reconAttemptRetryable(err) };
        const kind = classifyReconError(err);
        const text = explainReconError(err, route, studentLabel);
        if (err instanceof CloudApiError && err.code === 'RECONCILIATION_INCOMPLETE') {
          setReconDetails(reconDetailsFromError(err.code, err.details));
        }
        if (kind === 'conflict') setConflict(text);
        if (kind === 'offline') setOffline(true);
        setReconResult(text);
        setAction({
          phase: 'failed',
          label,
          detail: err instanceof CloudApiError ? err.code : 'NETWORK',
        });
        // After an answered 409 refusal, re-read server state (read only; the mutation is never resent).
        // refresh() clears the banner `error`, not reconResult, so the refusal stays visible.
        if (isAnswered409Refusal(err)) await refresh();
      }
    },
    [offline, refresh, roles],
  );

  const exitVisit = useCallback(
    (request: VisitExitRequest) =>
      runRecon(
        'visit exit',
        'visit-exit',
        request.visitId,
        request.body,
        (key) => client.exitVisit(request.visitId, request.body, key),
        (res) =>
          `Visit ${request.visitId.slice(0, 8)} is ${res.state} at server version ${res.version}. No student changed, nobody was marked collected, and no signal was sent.`,
      ),
    [client, runRecon],
  );

  const beginBatchClearing = useCallback(
    (request: BatchBeginClearingRequest) =>
      runRecon(
        'batch begin clearing',
        'batch-begin-clearing',
        request.batchId,
        request.body,
        (key) => client.beginBatchClearing(request.batchId, request.body, key),
        (res) =>
          `Batch ${request.batchId.slice(0, 8)} is ${res.state} at server version ${res.version}. No visit or student changed; no signal was sent.`,
      ),
    [client, runRecon],
  );

  const closeBatch = useCallback(
    (request: BatchCloseRequest) =>
      runRecon(
        'batch close',
        'batch-close',
        request.batchId,
        request.body,
        (key) => client.closeBatch(request.batchId, request.body, key),
        (res) =>
          `Batch ${request.batchId.slice(0, 8)} is ${res.state} at server version ${res.version}. No visit was exited by this, no student changed, no signal was sent. The session is still open until a school admin closes it.`,
      ),
    [client, runRecon],
  );

  const recordDisposition = useCallback(
    (request: RecordDispositionRequest) =>
      runRecon(
        request.route === 'mark-absent' ? 'record absent' : `record ${request.body.method}`,
        request.route,
        request.dismissalId,
        request.body,
        (key) =>
          request.route === 'mark-absent'
            ? client.markDismissalAbsent(request.dismissalId, request.body, key)
            : client.dismissOtherMethod(request.dismissalId, request.body, key),
        (res) =>
          `Student row ${request.dismissalId.slice(0, 8)} is ${res.state} at server version ${res.version} (reason ${request.body.reasonCode}). This is a disposition: it is not a vehicle pickup release, it does not clear holds or give anyone pickup authority, and no signal was sent.`,
      ),
    [client, runRecon],
  );

  const revertDisposition = useCallback(
    (request: RevertDispositionRequest) =>
      runRecon(
        'revert disposition',
        'dismissal-revert',
        request.dismissalId,
        request.body,
        (key) => client.revertDismissal(request.dismissalId, request.body, key),
        (res) =>
          `Student row ${request.dismissalId.slice(0, 8)} is ${res.state} at server version ${res.version} (reason ${request.body.reasonCode}), unbound from any visit. History is kept. The revert does not clear holds or give anyone pickup authority, and no signal was sent.`,
      ),
    [client, runRecon],
  );

  const cancelVisit = useCallback(
    (request: VisitCancelRequest) =>
      runRecon(
        'visit cancel',
        'visit-cancel',
        request.visitId,
        request.body,
        (key) => client.cancelVisit(request.visitId, request.body, key),
        (res) =>
          `Visit ${request.visitId.slice(0, 8)} is ${res.state} at server version ${res.version} (reason ${request.body.reasonCode}). ${
            request.body.reasonCode === 'false_detection'
              ? 'Its students were unbound and stay on the expected list.'
              : 'Student dispositions were not changed.'
          } Nothing was marked collected, no hold was cleared, and no signal was sent.`,
      ),
    [client, runRecon],
  );

  const discardBatch = useCallback(
    (request: BatchDiscardRequest) =>
      runRecon(
        'batch discard',
        'batch-discard',
        request.batchId,
        request.body,
        (key) => client.discardBatch(request.batchId, request.body, key),
        (res) =>
          `Batch ${request.batchId.slice(0, 8)} is ${res.state} at server version ${res.version} (discarded; no physical exit claimed). No student changed and no signal was sent.`,
      ),
    [client, runRecon],
  );

  const proposeResolution = useCallback(
    async (item: ExceptionCaseView, proposedResolution: string) => {
      const review = reviews[item.exceptionId]?.review ?? null;
      const plan = planResolutionProposal({
        roles,
        type: item.type,
        exceptionId: item.exceptionId,
        status: item.status,
        serverVersion: review?.caseVersion ?? (item.source === 'exception_api' ? item.version : null),
        proposedResolution,
        offline,
      });
      if (!plan.send) {
        setAction({ phase: 'failed', label: 'resolution proposal', detail: plan.message });
        return;
      }
      setAction({ phase: 'pending', label: 'resolution proposal', detail: 'Proposal pending' });
      try {
        const res = await client.proposeResolution(item.exceptionId, plan.body);
        setAction({
          phase: 'committed',
          label: 'resolution proposal',
          detail: `Proposal stored at server revision ${res.proposal.revision}. ${res.proposal.supersedesProposalId ? 'The previous proposal was superseded and its approvals no longer count. ' : ''}It does not authorize a resolution.`,
        });
        void refresh();
      } catch (err) {
        const code = err instanceof CloudApiError ? err.code : 'UNKNOWN';
        const message = err instanceof Error ? err.message : undefined;
        if (err instanceof CloudApiError && err.isConflict && !isRefusalNotConflict(err.status, err.code)) setConflict(err.message);
        setAction({ phase: 'failed', label: 'resolution proposal', detail: explainApprovalError(code, message) });
      }
    },
    [client, offline, refresh, reviews, roles],
  );

  const approveSecondary = useCallback(
    async (item: ExceptionCaseView) => {
      const plan = planSecondaryApproval({
        roles,
        actorId: me?.actorId ?? client.actorId,
        type: item.type,
        exceptionId: item.exceptionId,
        status: item.status,
        ownerUserId: item.ownerUserId ?? null,
        review: reviews[item.exceptionId]?.review ?? null,
        offline,
      });
      if (!plan.send) {
        setAction({ phase: 'failed', label: 'secondary approval', detail: plan.message });
        return;
      }
      setAction({ phase: 'pending', label: 'secondary approval', detail: 'Approval pending' });
      try {
        const res = await client.approveSecondary(item.exceptionId, plan.body);
        setAction({
          phase: 'committed',
          label: 'secondary approval',
          detail: `Secondary approval recorded by ${res.approval.reviewerRole} for proposal revision ${res.approval.proposalRevision}. It does not authorize resolution and the case stays ${item.status}.`,
        });
        void refresh();
      } catch (err) {
        const code = err instanceof CloudApiError ? err.code : 'UNKNOWN';
        const message = err instanceof Error ? err.message : undefined;
        if (err instanceof CloudApiError && err.isConflict && !isRefusalNotConflict(err.status, err.code)) setConflict(err.message);
        setAction({ phase: 'failed', label: 'secondary approval', detail: explainApprovalError(code, message) });
        void refresh();
      }
    },
    [client, me, offline, refresh, reviews, roles],
  );

  const assignRole = useCallback(
    async (role: string, reason: string) => {
      const now = new Date().toISOString();
      const localAuditId = `local-${crypto.randomUUID()}`;
      const actorId = me?.actorId ?? client.actorId;
      const recordBlocked = (message: string) => {
        const result = applyRoleAssignmentAttempt({
          actorId,
          entityId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
          now,
          localAuditId,
          plan: {
            send: false,
            code: 'ROLE_DENIED',
            message,
            path: '/v1/memberships',
          },
          currentRoles: roles,
        });
        setAudit((prev) => [...prev, result.audit]);
        setAction({ phase: 'failed', label: 'assign role', detail: result.message });
      };
      if (role !== EXCEPTION_OPERATOR_ROLE) {
        recordBlocked('This screen only assigns exception_operator. No request sent.');
        return;
      }
      setAction({ phase: 'pending', label: 'assign role' });
      try {
        const outcome = await submitExceptionOperatorGrant({
          signerRoles: roles,
          schoolId: client.schoolId,
          reason,
          readTargetMe: () => client.forActor(SYNTHETIC_EXCEPTION_COVER_USER_ID).me(),
          postGrant: (body) => {
            if (body.userId !== SYNTHETIC_EXCEPTION_COVER_USER_ID) {
              throw new Error('Refusing membership grant for an unexpected user');
            }
            return client.assignMembershipRole(body);
          },
        });
        if (!outcome.sent) {
          recordBlocked(outcome.plan.message);
          return;
        }
        const result = applyRoleAssignmentAttempt({
          actorId,
          entityId: outcome.plan.body.userId,
          now,
          localAuditId,
          plan: decideRoleAssignment(roles),
          currentRoles: roles,
          server: { status: 200, body: outcome.response },
        });
        setAudit((prev) => [...prev, result.audit]);
        setAction({
          phase: result.committed ? 'committed' : 'failed',
          label: 'assign role',
          detail: result.message,
        });
        if (result.committed) void refresh();
      } catch (err) {
        const status = err instanceof CloudApiError ? err.status : 0;
        if (err instanceof CloudApiError && err.isConflict) {
          setConflict(err.message);
        }
        const result = applyRoleAssignmentAttempt({
          actorId,
          entityId: SYNTHETIC_EXCEPTION_COVER_USER_ID,
          now,
          localAuditId,
          plan: decideRoleAssignment(roles),
          currentRoles: roles,
          server: { status: status || 500, body: null },
        });
        setAudit((prev) => [...prev, result.audit]);
        setAction({ phase: 'failed', label: 'assign role', detail: result.message });
      }
    },
    [client, me, refresh, roles],
  );

  /**
   * GET /v1/exceptions/{id}/eligible-owners, only for school_admin / exception_operator on a
   * server case. rcc_operator and others never call it. The list is kept exactly as returned.
   * A 404 is a missing / other-school case, never an empty list.
   */
  const loadEligibleOwners = useCallback(
    async (item: ExceptionCaseView) => {
      if (!shouldFetchEligibleOwners(roles, item)) return;
      setEligibleOwners((prev) => ({ ...prev, [item.exceptionId]: { choices: null, error: null } }));
      try {
        const res = await client.listEligibleOwners(item.exceptionId);
        setEligibleOwners((prev) => ({
          ...prev,
          [item.exceptionId]: { choices: ownerChoicesFromEligible(res.eligibleOwners), error: null },
        }));
      } catch (err) {
        const text =
          err instanceof CloudApiError
            ? explainEligibleOwnersError(err.status, err.code, err.message)
            : err instanceof Error
              ? err.message
              : 'The eligible-owner list could not be read.';
        setEligibleOwners((prev) => ({ ...prev, [item.exceptionId]: { choices: null, error: text } }));
      }
    },
    [client, roles],
  );

  /**
   * POST /v1/exceptions/{id}/owner. Idempotency-Key per submit attempt; a retry of the same
   * attempt (same case + body, after a transport failure or 5xx) reuses the key so the server
   * replays its stored 200 rather than writing twice.
   */
  const assignOwner = useCallback(
    async (item: ExceptionCaseView, ownerUserId: string, reason: string) => {
      const choices = eligibleOwners[item.exceptionId]?.choices ?? null;
      const plan = planOwnerAssign({ roles, item, ownerUserId, reason, choices, offline });
      const note = (text: string) => setOwnerResults((prev) => ({ ...prev, [item.exceptionId]: text }));
      if (!plan.send) {
        note(plan.message);
        setAction({ phase: 'failed', label: 'owner assign', detail: plan.message });
        return;
      }
      const attempt = nextOwnerAttempt(ownerAttemptRef.current, item.exceptionId, plan.body);
      ownerAttemptRef.current = attempt;
      setAction({ phase: 'pending', label: 'owner assign', detail: 'Owner assignment pending' });
      try {
        const res = await client.assignExceptionOwner(item.exceptionId, plan.body, attempt.key);
        ownerAttemptRef.current = { ...attempt, open: false };
        const text = ownerSuccessText({
          previousOwnerUserId: res.assignment.previousOwnerUserId,
          newOwnerUserId: res.assignment.newOwnerUserId,
          ownerName: res.exception.ownerName ?? null,
          version: res.exception.version,
        });
        note(text);
        if (res.audit?.auditId) {
          const row: AuditEntry = {
            auditId: res.audit.auditId,
            actorId: res.audit.actorId,
            occurredAt: res.audit.occurredAt,
            action: res.audit.action,
            entityType: res.audit.entityType,
            entityId: res.audit.entityId,
            reason: res.audit.reason ?? null,
            outcome: res.audit.outcome === 'success' ? 'success' : 'denied',
            beforeState: res.audit.beforeState ?? null,
            afterState: res.audit.afterState ?? null,
            source: 'server',
          };
          setAudit((prev) => (prev.some((r) => r.auditId === row.auditId) ? prev : [...prev, row]));
        }
        setAction({ phase: 'committed', label: 'owner assign', detail: text });
        await refresh();
        // Eligibility can change between reads (P2-048e); re-read after a successful assign.
        await loadEligibleOwners(item);
      } catch (err) {
        const e = err instanceof CloudApiError ? err : null;
        if (!ownerAttemptRetryable(e)) ownerAttemptRef.current = { ...attempt, open: false };
        const text = e
          ? `${explainOwnerError(e.code, e.message)}${ownerAttemptRetryable(e) ? ' Retrying this same assignment reuses the same Idempotency-Key.' : ''}`
          : err instanceof Error
            ? err.message
            : 'Owner assignment failed.';
        if (e && e.isConflict && !isRefusalNotConflict(e.status, e.code)) setConflict(e.message);
        note(text);
        setAction({ phase: 'failed', label: 'owner assign', detail: text });
        // Re-read the list after STALE_VERSION or OWNER_NOT_ELIGIBLE: the case or eligibility changed.
        if (e && (e.code === 'STALE_VERSION' || e.code === 'OWNER_NOT_ELIGIBLE')) {
          await loadEligibleOwners(item);
        }
      }
    },
    [client, eligibleOwners, loadEligibleOwners, offline, refresh, roles],
  );

  return {
    schoolName: OAKRIDGE.schoolName,
    schoolId: client.schoolId,
    me,
    roles,
    session,
    healthOk,
    offline,
    cases,
    audit,
    exceptionApi,
    notFoundNote,
    auditApi,
    serverAuditNote,
    screenState,
    error,
    conflict,
    action,
    loading,
    refresh,
    resolveCase,
    disassociateFalseObservation,
    assignRole,
    reviews,
    proposeResolution,
    approveSecondary,
    sessionResult,
    sessionRemaining,
    reconSnapshot,
    reconResult,
    exitVisit,
    beginBatchClearing,
    closeBatch,
    recordDisposition,
    revertDisposition,
    cancelVisit,
    discardBatch,
    reconDetails,
    closeSession,
    reopenSession,
    eligibleOwners,
    loadEligibleOwners,
    ownerResults,
    assignOwner,
  };
}
