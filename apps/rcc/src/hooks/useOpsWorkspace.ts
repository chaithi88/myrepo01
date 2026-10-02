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
  apiExceptionToView,
  decideExceptionResolve,
  deriveExceptionsFromDismissals,
  maskExceptions,
  mergeExceptionSources,
  sortExceptions,
  type ExceptionCaseView,
  type SpecResolution,
} from '../lib/exceptions.js';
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
  const [exceptionApi, setExceptionApi] = useState<'unknown' | 'ok' | 'missing'>('unknown');
  const [auditApi, setAuditApi] = useState<'unknown' | 'ok' | 'missing'>('unknown');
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
        } catch (err) {
          if (err instanceof CloudApiError && err.status === 404) {
            setExceptionApi('missing');
            apiCases = null;
          } else if (err instanceof CloudApiError && err.isDenied) {
            setExceptionApi('missing');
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
            source: 'server',
          }));
          setAudit(mapped);
          setAuditApi('ok');
          setServerAuditNote(null);
        } catch (err) {
          if (err instanceof CloudApiError && (err.status === 404 || err.isDenied)) {
            setAuditApi('missing');
            setServerAuditNote(
              err.status === 404
                ? 'GET /v1/audit-events is not on cloud-api. The strip below is only this client’s observed attempts, not an export.'
                : `${err.code}: audit read denied`,
            );
          } else {
            throw err;
          }
        }
      } else {
        setExceptionApi('missing');
        setAuditApi('missing');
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

  const assignRole = useCallback(
    async (role: string, reason: string) => {
      const plan = decideRoleAssignment(roles);
      const now = new Date().toISOString();
      const localAuditId = `local-${crypto.randomUUID()}`;
      if (!plan.send) {
        const result = applyRoleAssignmentAttempt({
          actorId: me?.actorId ?? client.actorId,
          now,
          localAuditId,
          plan,
          currentRoles: roles,
        });
        setAudit((prev) => [...prev, result.audit]);
        setAction({ phase: 'failed', label: 'assign role', detail: result.message });
        return;
      }
      if (!reason.trim()) {
        setAction({ phase: 'failed', label: 'assign role', detail: 'Reason is required. No request sent.' });
        return;
      }
      setAction({ phase: 'pending', label: 'assign role' });
      try {
        const body = await client.assignMembershipRole({
          userId: me?.actorId ?? client.actorId,
          schoolId: client.schoolId,
          role,
          reason: reason.trim(),
        });
        const result = applyRoleAssignmentAttempt({
          actorId: me?.actorId ?? client.actorId,
          now,
          localAuditId,
          plan,
          currentRoles: roles,
          server: { status: 200, body },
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
        const result = applyRoleAssignmentAttempt({
          actorId: me?.actorId ?? client.actorId,
          now,
          localAuditId,
          plan,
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
    auditApi,
    serverAuditNote,
    screenState,
    error,
    conflict,
    action,
    loading,
    refresh,
    resolveCase,
    assignRole,
  };
}
