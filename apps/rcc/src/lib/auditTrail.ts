/**
 * Consequential-action audit for RCC Exceptions/Admin.
 * Success is recorded only from a server audit (who / when / what).
 * Local role denials and HTTP 403/404 never mark a case resolved.
 * HTTP 404 is not found (other school or unknown id), not a missing route.
 */

import type { ExceptionCaseView, ResolvePlan } from './exceptions.js';
import { NOT_FOUND_MESSAGE } from './exceptionBind.js';

export type AuditOutcome = 'success' | 'denied' | 'blocked' | 'not_found';

export interface AuditEntry {
  auditId: string;
  actorId: string;
  occurredAt: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  outcome: AuditOutcome;
  beforeState: string | null;
  afterState: string | null;
  source: 'server' | 'client_observed';
}

export interface ServerAudit {
  auditId?: string;
  actorId?: string;
  occurredAt?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  reason?: string | null;
  outcome?: string;
  beforeState?: string | null;
  afterState?: string | null;
}

export interface OpsAuditState {
  cases: ExceptionCaseView[];
  audit: AuditEntry[];
}

export interface ResolveServerResult {
  status: number;
  body?: {
    exception?: { exceptionId?: string; status?: string };
    audit?: ServerAudit;
  } | null;
}

function observed(entry: Omit<AuditEntry, 'source'> & { source?: AuditEntry['source'] }): AuditEntry {
  return { ...entry, source: entry.source ?? 'client_observed' };
}

/**
 * Fold one resolve attempt. Invariant: item.status becomes resolved only when
 * the server body includes a success audit with actor, time, and action.
 */
export function applyResolveAttempt(
  state: OpsAuditState,
  input: {
    actorId: string;
    now: string;
    localAuditId: string;
    plan: ResolvePlan;
    server?: ResolveServerResult;
  },
): { state: OpsAuditState; resolved: boolean; message: string } {
  const itemId = findTargetId(state, input.plan);
  const target = state.cases.find((c) => c.exceptionId === itemId) ?? null;

  if (!input.plan.send) {
    const entry = observed({
      auditId: input.localAuditId,
      actorId: input.actorId,
      occurredAt: input.now,
      action: 'exception_resolve',
      entityType: 'exception_case',
      entityId: target?.exceptionId ?? 'unknown',
      reason: input.plan.message,
      outcome: 'blocked',
      beforeState: target?.status ?? null,
      afterState: target?.status ?? null,
    });
    return {
      state: { cases: state.cases, audit: [...state.audit, entry] },
      resolved: false,
      message: input.plan.message,
    };
  }

  if (!input.server) {
    return { state, resolved: false, message: 'Resolve not sent to the server yet.' };
  }

  const before = target?.status ?? 'open';
  if (input.server.status === 404) {
    const entry = observed({
      auditId: input.localAuditId,
      actorId: input.actorId,
      occurredAt: input.now,
      action: 'exception_resolve',
      entityType: 'exception_case',
      entityId: target?.exceptionId ?? 'unknown',
      reason: `${NOT_FOUND_MESSAGE} Case left open.`,
      outcome: 'not_found',
      beforeState: before,
      afterState: before,
    });
    return {
      state: { cases: state.cases, audit: [...state.audit, entry] },
      resolved: false,
      message: entry.reason ?? 'API gap',
    };
  }

  if (input.server.status < 200 || input.server.status >= 300) {
    const entry = observed({
      auditId: input.localAuditId,
      actorId: input.actorId,
      occurredAt: input.now,
      action: 'exception_resolve',
      entityType: 'exception_case',
      entityId: target?.exceptionId ?? 'unknown',
      reason: `Server denied resolve (HTTP ${input.server.status}). Case left open.`,
      outcome: 'denied',
      beforeState: before,
      afterState: before,
    });
    return {
      state: { cases: state.cases, audit: [...state.audit, entry] },
      resolved: false,
      message: entry.reason ?? 'Denied',
    };
  }

  const audit = input.server.body?.audit;
  const exception = input.server.body?.exception;
  const audited =
    Boolean(audit?.auditId) &&
    Boolean(audit?.actorId) &&
    Boolean(audit?.occurredAt) &&
    Boolean(audit?.action) &&
    audit?.outcome === 'success' &&
    exception?.status === 'resolved';

  if (!audited || !audit || !target) {
    const entry = observed({
      auditId: input.localAuditId,
      actorId: input.actorId,
      occurredAt: input.now,
      action: 'exception_resolve',
      entityType: 'exception_case',
      entityId: target?.exceptionId ?? 'unknown',
      reason: 'Server 2xx without a success audit (who/when/what). Refusing to mark resolved.',
      outcome: 'blocked',
      beforeState: before,
      afterState: before,
    });
    return {
      state: { cases: state.cases, audit: [...state.audit, entry] },
      resolved: false,
      message: entry.reason ?? 'Unaudited',
    };
  }

  const serverEntry: AuditEntry = {
    auditId: audit.auditId as string,
    actorId: audit.actorId as string,
    occurredAt: audit.occurredAt as string,
    action: audit.action as string,
    entityType: audit.entityType ?? 'exception_case',
    entityId: audit.entityId ?? target.exceptionId,
    reason: audit.reason ?? input.plan.body.reason,
    outcome: 'success',
    beforeState: audit.beforeState ?? before,
    afterState: audit.afterState ?? 'resolved',
    source: 'server',
  };
  const cases = state.cases.map((c) =>
    c.exceptionId === target.exceptionId ? { ...c, status: 'resolved' as const } : c,
  );
  return {
    state: { cases, audit: [...state.audit, serverEntry] },
    resolved: true,
    message: 'Resolved with server audit.',
  };
}

function findTargetId(_state: OpsAuditState, plan: ResolvePlan): string | null {
  return plan.exceptionId;
}

export interface RoleAssignPlan {
  send: boolean;
  code: 'OK' | 'ROLE_DENIED';
  message: string;
  path: '/v1/memberships';
}

/** Membership writes are school_admin only. Missing API must not look like success. */
export function decideRoleAssignment(roles: readonly string[]): RoleAssignPlan {
  if (!roles.includes('school_admin')) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      message: 'Only school_admin may assign roles. No membership request will be sent.',
      path: '/v1/memberships',
    };
  }
  return {
    send: true,
    code: 'OK',
    message: 'POST /v1/memberships. Local roles change only if the server audits success.',
    path: '/v1/memberships',
  };
}

export function applyRoleAssignmentAttempt(input: {
  actorId: string;
  /** Membership user the attempt is about. Defaults to the signer. */
  entityId?: string;
  now: string;
  localAuditId: string;
  plan: RoleAssignPlan;
  currentRoles: readonly string[];
  server?: { status: number; body?: { audit?: ServerAudit; roles?: string[] } | null };
}): { roles: string[]; audit: AuditEntry; committed: boolean; message: string } {
  const entityId = input.entityId ?? input.actorId;
  if (!input.plan.send) {
    return {
      roles: [...input.currentRoles],
      committed: false,
      message: input.plan.message,
      audit: observed({
        auditId: input.localAuditId,
        actorId: input.actorId,
        occurredAt: input.now,
        action: 'assign_role',
        entityType: 'membership',
        entityId,
        reason: input.plan.message,
        outcome: 'blocked',
        beforeState: input.currentRoles.join(','),
        afterState: input.currentRoles.join(','),
      }),
    };
  }
  const status = input.server?.status ?? 0;
  const audit = input.server?.body?.audit;
  const nextRoles = input.server?.body?.roles;
  const audited =
    status >= 200 &&
    status < 300 &&
    Boolean(audit?.auditId && audit.actorId && audit.occurredAt && audit.action) &&
    audit?.outcome === 'success' &&
    Array.isArray(nextRoles);
  if (!audited || !audit || !nextRoles) {
    const outcome: AuditOutcome = status === 404 ? 'not_found' : status >= 200 && status < 300 ? 'blocked' : 'denied';
    const reason =
      status === 404
        ? `${NOT_FOUND_MESSAGE} Roles unchanged.`
        : status >= 200 && status < 300
          ? 'Membership 2xx without success audit. Roles unchanged.'
          : `Server denied role assignment (HTTP ${status}). Roles unchanged.`;
    return {
      roles: [...input.currentRoles],
      committed: false,
      message: reason,
      audit: observed({
        auditId: input.localAuditId,
        actorId: input.actorId,
        occurredAt: input.now,
        action: 'assign_role',
        entityType: 'membership',
        entityId,
        reason,
        outcome,
        beforeState: input.currentRoles.join(','),
        afterState: input.currentRoles.join(','),
      }),
    };
  }
  return {
    roles: [...nextRoles],
    committed: true,
    message: 'Role assignment committed with server audit.',
    audit: {
      auditId: audit.auditId as string,
      actorId: audit.actorId as string,
      occurredAt: audit.occurredAt as string,
      action: audit.action as string,
      entityType: audit.entityType ?? 'membership',
      entityId: audit.entityId ?? entityId,
      reason: audit.reason ?? null,
      outcome: 'success',
      beforeState: audit.beforeState ?? input.currentRoles.join(','),
      afterState: audit.afterState ?? nextRoles.join(','),
      source: 'server',
    },
  };
}

/** True when every resolved case has a server success audit naming that entity. */
export function resolvedCasesHaveSuccessAudit(state: OpsAuditState): boolean {
  return state.cases
    .filter((c) => c.status === 'resolved')
    .every((c) =>
      state.audit.some(
        (a) =>
          a.source === 'server' &&
          a.outcome === 'success' &&
          a.entityId === c.exceptionId &&
          Boolean(a.actorId) &&
          Boolean(a.occurredAt) &&
          Boolean(a.action),
      ),
    );
}
