import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { planMismatchedVisitResolve } from '../lib/c3Actions.js';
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
      let derived: ExceptionCaseView[] = [];
      if (picked) {
        const snap = await client.getSessionSnapshot(picked.sessionId);
        derived = deriveExceptionsFromDismissals(snap?.dismissals ?? [], {
          sessionId: picked.sessionId,
        });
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
      if (item.type !== 'mismatched_tag_plate' || !item.visitId) {
        const plan = planMismatchedVisitResolve({
          roles,
          type: item.type,
          visitId: item.visitId,
          visitVersion: null,
          evidenceRefs: [],
        });
        setAction({
          phase: 'failed',
          label: 'visit resolve',
          detail: plan.send ? 'Visit target missing.' : plan.message,
        });
        return;
      }
      setAction({ phase: 'pending', label: 'visit resolve', detail: 'Loading the visit version.' });
      try {
        const listed = await client.listVisits(item.sessionId);
        const visit = listed.visits.find((row) => row.visitId === item.visitId);
        const plan = planMismatchedVisitResolve({
          roles,
          type: item.type,
          visitId: item.visitId,
          visitVersion: visit?.version ?? null,
          evidenceRefs: [],
        });
        if (!plan.send) {
          setAction({ phase: 'failed', label: 'visit resolve', detail: plan.message });
          return;
        }
        const updated = await client.resolveVisitUnknown(plan.visitId, plan.body.expectedVersion);
        setAction({
          phase: 'committed',
          label: 'visit resolve',
          detail: `Visit ${updated.visitId} is ${updated.state}. The exception case is not marked resolved. This does not clear a hold or mark a student collected.`,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Visit resolve failed';
        setAction({ phase: 'failed', label: 'visit resolve', detail: message });
      }
    },
    [client, roles],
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
  };
}
