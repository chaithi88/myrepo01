import { createHash, randomUUID } from 'node:crypto';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { revokeDelegation } from './delegationService.js';
import { decideChangeRequest } from './pickupPlanService.js';
import { resolveVisit } from './visitService.js';

/**
 * P2-031b exceptions / audit / membership writes.
 * Source: docs/architecture/EXCEPTIONS_CONTRACTS.md and the OpenAPI schemas
 * it names. Where that doc is silent, this file fails closed and the handoff
 * records the gap. It does not add exception_operator to the Oak seed.
 *
 * Resolve does not write signal_command, dismissal, or visit state.
 * No bay fields are stored or returned.
 */

const EXCEPTION_TYPES = [
  'unknown_tag',
  'unreadable_plate',
  'mismatched_tag_plate',
  'duplicate_active_visit',
  'changed_driver',
  'invalid_qr',
  'missing_student',
  'custody_restriction',
  'late_parent',
  'stalled_vehicle',
  'overtaking',
  'staff_disagreement',
] as const;

const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

const CASE_STATUSES = ['open', 'in_progress', 'pending_secondary', 'deferred', 'resolved'] as const;

/** specs/07 closed set. Forbidden resolutions are never included. */
const SPEC_RESOLUTIONS = [
  'correct_misread_plate',
  'disassociate_false_observation',
  'retain_missing_student',
  'reschedule_pickup_method',
  'reject_invalid_delegation',
  'reconcile_duplicate_visit',
] as const;

const FORBIDDEN_RESOLUTIONS = new Set([
  'grant_guardian_authority',
  'erase_history',
  'confirm_physical_handoff',
  'authorize_exit',
  'mark_collected',
]);

const STAFF_ROLES = [
  'school_admin',
  'rcc_operator',
  'classroom_staff',
  'pickup_staff',
  'enhanced_verifier',
  'exception_operator',
] as const;

const STAFF_SET = new Set<string>(STAFF_ROLES);
const TYPE_SET = new Set<string>(EXCEPTION_TYPES);
const SEVERITY_SET = new Set<string>(SEVERITIES);
const STATUS_SET = new Set<string>(CASE_STATUSES);
const SPEC_SET = new Set<string>(SPEC_RESOLUTIONS);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CREATE_KEYS = new Set([
  'sessionId',
  'type',
  'severity',
  'reason',
  'ownerUserId',
  'studentId',
  'dismissalId',
  'visitId',
  'laneId',
  'delegationId',
  'familyLabel',
  'secondaryReviewerUserId',
  'evidenceRefs',
]);

const RESOLVE_KEYS = new Set([
  'expectedVersion',
  'resolution',
  'reason',
  'evidenceRefs',
  'evidenceRevision',
  'responsibleStaffId',
  'safeDisposition',
]);
const SECONDARY_KEYS = new Set(['expectedVersion', 'proposedResolution', 'evidenceRevision', 'evidenceIds']);

const MEMBERSHIP_KEYS = new Set([
  'userId',
  'schoolId',
  'roles',
  'role',
  'expectedVersion',
  'reason',
]);

const BAY_KEYS = new Set(['bayId', 'pickupBay', 'bayAssignment']);

const SIGNAL_KEYS = new Set([
  'signalState',
  'desiredMovement',
  'writesSignalState',
  'liveSignal',
  'signalCommand',
  'authorizeExit',
  'markCollected',
  'grantsGuardianAuthority',
]);

const EXCEPTION_QUERY_KEYS = new Set([
  'sessionId',
  'severity',
  'type',
  'status',
  'laneId',
  'owner',
  'minAgeMinutes',
]);

const AUDIT_QUERY_KEYS = new Set([
  'sessionId',
  'entityType',
  'entityId',
  'action',
  'since',
  'until',
  'limit',
]);

type ExceptionType = (typeof EXCEPTION_TYPES)[number];

/**
 * P2-042 C3 map from the P2-041 contract on main.
 * allowedResolutions is executable only. The three blocked actions are not invented.
 * Delegation revoke and pickup-plan change-requests stay guardian HTTP routes.
 * Resolve calls the existing service functions and does not add RCC routes.
 */
interface ResolutionActionDto {
  exceptionType: ExceptionType;
  resolution: SpecResolution | null;
  status: 'executable' | 'blocked' | 'unsupported';
  underlyingWorkflow: string | null;
  blockCode: 'EVIDENCE_REGISTRY_UNAVAILABLE' | 'WORKFLOW_MISSING' | null;
  blockReason: string | null;
  evidenceRequired: boolean;
  grantsGuardianAuthority: false;
  clearsCustodyRestriction: false;
  confirmsPhysicalHandoff: false;
  authorizesExit: false;
  marksCollected: false;
  writesSignalState: false;
}

const C3_MAP: Record<
  ExceptionType,
  {
    resolution: SpecResolution | null;
    status: ResolutionActionDto['status'];
    underlyingWorkflow: string | null;
    blockCode: ResolutionActionDto['blockCode'];
    blockReason: string | null;
    evidenceRequired: boolean;
  }
> = {
  unknown_tag: { resolution: null, status: 'unsupported', underlyingWorkflow: null, blockCode: null, blockReason: null, evidenceRequired: false },
  unreadable_plate: {
    resolution: 'correct_misread_plate',
    status: 'blocked',
    underlyingWorkflow: 'POST /visits/{visitId}/resolve',
    blockCode: 'EVIDENCE_REGISTRY_UNAVAILABLE',
    blockReason: 'Approved evidence is required and no evidence registry exists',
    evidenceRequired: true,
  },
  mismatched_tag_plate: {
    resolution: 'disassociate_false_observation',
    status: 'executable',
    underlyingWorkflow: 'POST /visits/{visitId}/resolve',
    blockCode: null,
    blockReason: null,
    evidenceRequired: false,
  },
  duplicate_active_visit: {
    resolution: 'reconcile_duplicate_visit',
    status: 'blocked',
    underlyingWorkflow: null,
    blockCode: 'WORKFLOW_MISSING',
    blockReason: 'No contracted reconcile-duplicate route. Visit resolve does not reconcile two active visits',
    evidenceRequired: false,
  },
  changed_driver: { resolution: null, status: 'unsupported', underlyingWorkflow: null, blockCode: null, blockReason: null, evidenceRequired: false },
  invalid_qr: {
    resolution: 'reject_invalid_delegation',
    status: 'executable',
    underlyingWorkflow: 'POST /delegations/{delegationId}/revoke',
    blockCode: null,
    blockReason: null,
    evidenceRequired: false,
  },
  missing_student: {
    resolution: 'retain_missing_student',
    status: 'blocked',
    underlyingWorkflow: null,
    blockCode: 'WORKFLOW_MISSING',
    blockReason: 'POST /dismissals/{dismissalId}/retain is not in OpenAPI',
    evidenceRequired: false,
  },
  custody_restriction: { resolution: null, status: 'unsupported', underlyingWorkflow: null, blockCode: null, blockReason: null, evidenceRequired: false },
  late_parent: {
    resolution: 'reschedule_pickup_method',
    status: 'executable',
    underlyingWorkflow: 'POST /pickup-plans/{studentId}/change-requests',
    blockCode: null,
    blockReason: null,
    evidenceRequired: false,
  },
  stalled_vehicle: { resolution: null, status: 'unsupported', underlyingWorkflow: null, blockCode: null, blockReason: null, evidenceRequired: false },
  overtaking: { resolution: null, status: 'unsupported', underlyingWorkflow: null, blockCode: null, blockReason: null, evidenceRequired: false },
  staff_disagreement: { resolution: null, status: 'unsupported', underlyingWorkflow: null, blockCode: null, blockReason: null, evidenceRequired: false },
};

function actionForType(type: ExceptionType): ResolutionActionDto {
  const row = C3_MAP[type];
  return {
    exceptionType: type,
    resolution: row.resolution,
    status: row.status,
    underlyingWorkflow: row.underlyingWorkflow,
    blockCode: row.blockCode,
    blockReason: row.blockReason,
    evidenceRequired: row.evidenceRequired,
    grantsGuardianAuthority: false,
    clearsCustodyRestriction: false,
    confirmsPhysicalHandoff: false,
    authorizesExit: false,
    marksCollected: false,
    writesSignalState: false,
  };
}

function resolutionsForType(type: ExceptionType): SpecResolution[] {
  const row = C3_MAP[type];
  return row.status === 'executable' && row.resolution ? [row.resolution] : [];
}
type Severity = (typeof SEVERITIES)[number];
type CaseStatus = (typeof CASE_STATUSES)[number];
type SpecResolution = (typeof SPEC_RESOLUTIONS)[number];
type CreateActorRole = 'exception_operator' | 'school_admin' | 'rcc_operator';

export interface ExceptionCaseDto {
  exceptionId: string;
  schoolId: string;
  sessionId: string;
  studentId: string | null;
  dismissalId: string | null;
  visitId: string | null;
  laneId: string | null;
  familyLabel: string | null;
  type: ExceptionType;
  severity: Severity;
  status: CaseStatus;
  reason: string;
  restrictionDetail: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  evidenceSummary: string | null;
  policySummary: string | null;
  priorActions: string[];
  delegationId: string | null;
  allowedResolutions: SpecResolution[];
  resolutionActions: ResolutionActionDto[];
  secondaryReviewerRequired: boolean;
  secondaryReviewerUserId: string | null;
  secondaryReviewerName: string | null;
  openedAt: string | null;
  version: number;
}

export interface ServerAuditDto {
  auditId: string;
  actorId: string;
  occurredAt: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  outcome: 'success';
  beforeState: string | null;
  afterState: string | null;
}

interface CaseRow {
  id: string;
  school_id: string;
  tenant_id: string;
  session_id: string | null;
  exception_type: string;
  severity: string;
  owner_user_id: string | null;
  state: string;
  reason: string | null;
  version: number;
  student_id: string | null;
  dismissal_id: string | null;
  visit_id: string | null;
  lane_id: string | null;
  delegation_id: string | null;
  family_label: string | null;
  restriction_detail: string | null;
  evidence_summary: string | null;
  policy_summary: string | null;
  prior_actions_json: unknown;
  allowed_resolutions_json: unknown;
  evidence_refs_json: unknown;
  secondary_reviewer_required: number | boolean;
  secondary_reviewer_user_id: string | null;
  resolution: string | null;
  resolved_at: unknown;
  opened_at: unknown;
  actor_id: string | null;
  actor_role: string | null;
  reviewer_approval_user_id?: string | null;
  reviewer_approval_resolution?: string | null;
  reviewer_approval_evidence_revision?: string | null;
  reviewer_approval_version?: number | null;
  owner_name?: string | null;
  reviewer_name?: string | null;
}

function validation(message: string): ApiError {
  return new ApiError(422, 'VALIDATION', message);
}

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function asObject(body: unknown, label: string): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validation(`${label} body must be a JSON object`);
  }
  return body as Record<string, unknown>;
}

function rejectUnknownKeys(body: Record<string, unknown>, allowed: Set<string>): void {
  for (const key of Object.keys(body)) {
    if (BAY_KEYS.has(key)) {
      throw new ApiError(400, 'BAY_FORBIDDEN', 'PRD-004: pickup-bay assignment fields are forbidden');
    }
    if (
      key === 'restrictionDetail' ||
      key === 'custodyNarrative' ||
      key === 'custodyText' ||
      key === 'custodyDetail' ||
      key === 'narrative'
    ) {
      throw new ApiError(422, 'RESTRICTION_DETAIL_FORBIDDEN', 'Clients must not send custody text');
    }
    if (SIGNAL_KEYS.has(key)) {
      throw new ApiError(
        422,
        'SIGNAL_WRITE_FORBIDDEN',
        'This route does not write signal or handoff state',
      );
    }
    if (!allowed.has(key)) {
      throw validation(`Unexpected field ${key}`);
    }
  }
}

function requireReason(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ApiError(422, 'REASON_REQUIRED', 'reason is required');
  }
  return value;
}

function optionalUuid(value: unknown, field: string): string | null {
  if (value == null) return null;
  if (typeof value !== 'string' || !isUuid(value)) {
    throw validation(`${field} must be a uuid`);
  }
  return value;
}

function parseStringArray(value: unknown, field: string): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.length === 0)) {
    throw validation(`${field} must be an array of non-empty strings`);
  }
  return value.map(String);
}

function jsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      return [];
    }
  }
  return [];
}

function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value).trim();
  if (!text) return null;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text;
  return parsed.toISOString();
}

function flag(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true';
}

function parseRoles(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (raw == null) return [];
  const text = String(raw);
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    /* postgres array literal */
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    return text
      .slice(1, -1)
      .split(',')
      .map((part) => part.replace(/^"|"$/g, '').trim())
      .filter(Boolean);
  }
  return [];
}

function canSeeRestriction(actor: ActorContext): boolean {
  return actor.roles.includes('exception_operator') || actor.roles.includes('school_admin');
}

/**
 * Event schema requires exactly one actorRole. The contract does not rank
 * overlapping create roles, so the role that authorized create is chosen in
 * this fixed order when more than one is held: exception_operator,
 * school_admin, rcc_operator.
 */
function createActorRole(actor: ActorContext): CreateActorRole {
  if (actor.roles.includes('exception_operator')) return 'exception_operator';
  if (actor.roles.includes('school_admin')) return 'school_admin';
  if (actor.roles.includes('rcc_operator')) return 'rcc_operator';
  throw new ApiError(403, 'ROLE_DENIED', 'Actor cannot create exceptions');
}

function specResolutionsOnly(values: readonly string[]): SpecResolution[] {
  const out: SpecResolution[] = [];
  for (const value of values) {
    if (SPEC_SET.has(value) && !out.includes(value as SpecResolution)) {
      out.push(value as SpecResolution);
    }
  }
  return out;
}

function toCaseDto(row: CaseRow, actor: ActorContext): ExceptionCaseDto {
  const detail = row.restriction_detail == null ? null : String(row.restriction_detail);
  return {
    exceptionId: String(row.id),
    schoolId: String(row.school_id),
    sessionId: row.session_id == null ? '' : String(row.session_id),
    studentId: row.student_id == null ? null : String(row.student_id),
    dismissalId: row.dismissal_id == null ? null : String(row.dismissal_id),
    visitId: row.visit_id == null ? null : String(row.visit_id),
    laneId: row.lane_id == null ? null : String(row.lane_id),
    delegationId: row.delegation_id == null ? null : String(row.delegation_id),
    familyLabel: row.family_label == null ? null : String(row.family_label),
    type: String(row.exception_type) as ExceptionType,
    severity: String(row.severity) as Severity,
    status: String(row.state) as CaseStatus,
    reason: row.reason == null ? '' : String(row.reason),
    restrictionDetail: canSeeRestriction(actor) ? detail : null,
    ownerUserId: row.owner_user_id == null ? null : String(row.owner_user_id),
    ownerName: row.owner_name == null ? null : String(row.owner_name),
    evidenceSummary: row.evidence_summary == null ? null : String(row.evidence_summary),
    policySummary: row.policy_summary == null ? null : String(row.policy_summary),
    priorActions: jsonArray(row.prior_actions_json),
    allowedResolutions: resolutionsForType(String(row.exception_type) as ExceptionType),
    resolutionActions: [actionForType(String(row.exception_type) as ExceptionType)],
    secondaryReviewerRequired: flag(row.secondary_reviewer_required),
    secondaryReviewerUserId:
      row.secondary_reviewer_user_id == null ? null : String(row.secondary_reviewer_user_id),
    secondaryReviewerName: row.reviewer_name == null ? null : String(row.reviewer_name),
    openedAt: iso(row.opened_at),
    version: Number(row.version),
  };
}

const CASE_SELECT = `
  SELECT c.*,
         owner.display_name AS owner_name,
         reviewer.display_name AS reviewer_name
  FROM exception_case c
  LEFT JOIN app_user owner ON owner.id = c.owner_user_id
  LEFT JOIN app_user reviewer ON reviewer.id = c.secondary_reviewer_user_id
`;

async function loadCase(
  db: DbClient,
  schoolId: string,
  exceptionId: string,
): Promise<CaseRow | undefined> {
  return db.get<CaseRow>(
    `${CASE_SELECT} WHERE c.id = ? AND c.school_id = ?`,
    [exceptionId, schoolId],
  );
}

function assertNoEvidenceRefs(refs: string[]): void {
  if (refs.length === 0) return;
  // No approved-evidence registry is defined on this contract.
  throw new ApiError(
    422,
    'EVIDENCE_REGISTRY_UNAVAILABLE',
    'evidenceRefs cannot be checked against an approved-evidence registry',
  );
}

async function assertSession(db: DbClient, actor: ActorContext, sessionId: string): Promise<void> {
  const row = await db.get<{ id: string }>(
    `SELECT id FROM dismissal_session WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [sessionId, actor.schoolId, actor.tenantId],
  );
  if (!row) throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found for this school');
}

async function assertStudent(db: DbClient, actor: ActorContext, studentId: string): Promise<void> {
  const row = await db.get<{ id: string }>(
    `SELECT id FROM student WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [studentId, actor.schoolId, actor.tenantId],
  );
  if (!row) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found for this school');
}

async function assertDismissal(
  db: DbClient,
  actor: ActorContext,
  dismissalId: string,
  sessionId: string,
): Promise<void> {
  const row = await db.get<{ id: string }>(
    `SELECT id FROM student_dismissal WHERE id = ? AND school_id = ? AND tenant_id = ? AND session_id = ?`,
    [dismissalId, actor.schoolId, actor.tenantId, sessionId],
  );
  if (!row) throw new ApiError(404, 'DISMISSAL_NOT_FOUND', 'Dismissal not found for this session');
}

async function assertDelegation(db: DbClient, actor: ActorContext, delegationId: string): Promise<void> {
  const row = await db.get<{ id: string }>(
    `SELECT id FROM delegation WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [delegationId, actor.schoolId, actor.tenantId],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Delegation not found for this school');
}

async function assertVisit(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  sessionId: string,
): Promise<void> {
  const row = await db.get<{ id: string }>(
    `SELECT id FROM vehicle_visit WHERE id = ? AND school_id = ? AND tenant_id = ? AND session_id = ?`,
    [visitId, actor.schoolId, actor.tenantId, sessionId],
  );
  if (!row) throw new ApiError(404, 'VISIT_NOT_FOUND', 'Visit not found for this session');
}

async function assertLane(
  db: DbClient,
  actor: ActorContext,
  laneId: string,
  sessionId: string,
): Promise<void> {
  const row = await db.get<{ id: string }>(
    `SELECT id FROM lane WHERE id = ? AND school_id = ? AND session_id = ?`,
    [laneId, actor.schoolId, sessionId],
  );
  if (!row) throw new ApiError(404, 'LANE_NOT_FOUND', 'Lane not found for this session');
}

async function staffRolesAtSchool(
  db: DbClient,
  actor: ActorContext,
  userId: string,
): Promise<string[] | null> {
  const row = await db.get<{ roles_json: unknown; deactivated_at: string | null }>(
    `SELECT roles_json, deactivated_at FROM membership WHERE user_id = ? AND school_id = ? AND tenant_id = ?`,
    [userId, actor.schoolId, actor.tenantId],
  );
  if (!row || row.deactivated_at) return null;
  return parseRoles(row.roles_json).filter((role) => STAFF_SET.has(role));
}

function assertQueryKeys(query: Record<string, unknown>, allowed: Set<string>, code: string): void {
  for (const key of Object.keys(query)) {
    if (!allowed.has(key)) {
      throw new ApiError(400, code, `Query filter ${key} is not allowed`);
    }
  }
}

function oneQuery(value: unknown, field: string): string | undefined {
  if (value == null || value === '') return undefined;
  if (Array.isArray(value)) throw validation(`${field} must be a single value`);
  return String(value);
}

export async function listExceptions(
  db: DbClient,
  actor: ActorContext,
  query: Record<string, unknown>,
): Promise<{ exceptions: ExceptionCaseDto[] }> {
  assertQueryKeys(query, EXCEPTION_QUERY_KEYS, 'QUERY_FORBIDDEN');
  const where = ['c.school_id = ?', 'c.tenant_id = ?'];
  const params: Array<string | number> = [actor.schoolId, actor.tenantId];

  const sessionId = oneQuery(query.sessionId, 'sessionId');
  if (sessionId) {
    if (!isUuid(sessionId)) throw validation('sessionId must be a uuid');
    where.push('c.session_id = ?');
    params.push(sessionId);
  }
  const severity = oneQuery(query.severity, 'severity');
  if (severity) {
    if (!SEVERITY_SET.has(severity)) throw validation('severity is not a known value');
    where.push('c.severity = ?');
    params.push(severity);
  }
  const type = oneQuery(query.type, 'type');
  if (type) {
    if (!TYPE_SET.has(type)) throw validation('type is not a known value');
    where.push('c.exception_type = ?');
    params.push(type);
  }
  const status = oneQuery(query.status, 'status');
  if (status) {
    if (!STATUS_SET.has(status)) throw validation('status is not a known value');
    where.push('c.state = ?');
    params.push(status);
  }
  const laneId = oneQuery(query.laneId, 'laneId');
  if (laneId) {
    if (!isUuid(laneId)) throw validation('laneId must be a uuid');
    where.push('c.lane_id = ?');
    params.push(laneId);
  }
  const owner = oneQuery(query.owner, 'owner');
  if (owner === 'unassigned') {
    where.push('c.owner_user_id IS NULL');
  } else if (owner === 'assigned') {
    where.push('c.owner_user_id IS NOT NULL');
  } else if (owner) {
    if (!isUuid(owner)) throw validation('owner must be unassigned, assigned, or a user uuid');
    where.push('c.owner_user_id = ?');
    params.push(owner);
  }
  const minAgeRaw = oneQuery(query.minAgeMinutes, 'minAgeMinutes');
  if (minAgeRaw != null) {
    if (!/^\d+$/.test(minAgeRaw)) throw validation('minAgeMinutes must be an integer >= 0');
    const minutes = Number(minAgeRaw);
    const cutoff = new Date(Date.now() - minutes * 60_000).toISOString();
    where.push('c.opened_at IS NOT NULL');
    where.push('c.opened_at <= ?');
    params.push(cutoff);
  }

  const rows = await db.all<CaseRow>(
    `${CASE_SELECT}
     WHERE ${where.join(' AND ')}
     ORDER BY CASE WHEN c.opened_at IS NULL THEN 1 ELSE 0 END, c.opened_at DESC, c.id ASC`,
    params,
  );
  return { exceptions: rows.map((row) => toCaseDto(row, actor)) };
}

export async function getException(
  db: DbClient,
  actor: ActorContext,
  exceptionId: string,
): Promise<ExceptionCaseDto> {
  if (!exceptionId) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  const row = await loadCase(db, actor.schoolId, exceptionId);
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  return toCaseDto(row, actor);
}

export interface CreateExceptionInput {
  sessionId?: unknown;
  type?: unknown;
  severity?: unknown;
  reason?: unknown;
  ownerUserId?: unknown;
  studentId?: unknown;
  dismissalId?: unknown;
  visitId?: unknown;
  laneId?: unknown;
  familyLabel?: unknown;
  secondaryReviewerUserId?: unknown;
  evidenceRefs?: unknown;
}

export async function createException(
  db: DbClient,
  actor: ActorContext,
  raw: unknown,
): Promise<ExceptionCaseDto> {
  const body = asObject(raw, 'create');
  rejectUnknownKeys(body, CREATE_KEYS);
  const sessionId = optionalUuid(body.sessionId, 'sessionId');
  if (!sessionId) throw validation('sessionId is required');
  if (typeof body.type !== 'string' || !TYPE_SET.has(body.type)) {
    throw validation('type is not in the exception catalog');
  }
  if (typeof body.severity !== 'string' || !SEVERITY_SET.has(body.severity)) {
    throw validation('severity is not a known value');
  }
  const reason = requireReason(body.reason);
  const ownerUserId = optionalUuid(body.ownerUserId, 'ownerUserId');
  const studentId = optionalUuid(body.studentId, 'studentId');
  const dismissalId = optionalUuid(body.dismissalId, 'dismissalId');
  const visitId = optionalUuid(body.visitId, 'visitId');
  const laneId = optionalUuid(body.laneId, 'laneId');
  const delegationId = optionalUuid(body.delegationId, 'delegationId');
  const reviewerId = optionalUuid(body.secondaryReviewerUserId, 'secondaryReviewerUserId');
  const evidenceRefs = parseStringArray(body.evidenceRefs, 'evidenceRefs');
  assertNoEvidenceRefs(evidenceRefs);
  let familyLabel: string | null = null;
  if (body.familyLabel != null) {
    if (typeof body.familyLabel !== 'string') throw validation('familyLabel must be a string');
    familyLabel = body.familyLabel.trim() ? body.familyLabel : null;
  }

  await assertSession(db, actor, sessionId);
  if (studentId) await assertStudent(db, actor, studentId);
  if (dismissalId) await assertDismissal(db, actor, dismissalId, sessionId);
  if (visitId) await assertVisit(db, actor, visitId, sessionId);
  if (laneId) await assertLane(db, actor, laneId, sessionId);
  if (delegationId) await assertDelegation(db, actor, delegationId);

  if (ownerUserId) {
    const roles = await staffRolesAtSchool(db, actor, ownerUserId);
    if (!roles || roles.length === 0) {
      throw new ApiError(422, 'OWNER_NOT_STAFF', 'ownerUserId must be active staff at this school');
    }
  }
  if (reviewerId) {
    const roles = await staffRolesAtSchool(db, actor, reviewerId);
    if (!roles || !roles.some((role) => role === 'exception_operator' || role === 'school_admin')) {
      throw new ApiError(
        422,
        'REVIEWER_NOT_QUALIFIED',
        'secondaryReviewerUserId must hold exception_operator or school_admin at this school',
      );
    }
  }

  const type = body.type as ExceptionType;
  const secondaryRequired = type === 'custody_restriction' || type === 'staff_disagreement';
  const status: CaseStatus = ownerUserId ? 'in_progress' : 'open';
  const actorRole = createActorRole(actor);
  const id = randomUUID();
  const openedAt = new Date().toISOString();
  const allowed = JSON.stringify(resolutionsForType(type));

  await db.transaction(async () => {
    await db.run(
      `INSERT INTO exception_case (
         id, tenant_id, school_id, session_id, exception_type, severity, owner_user_id,
         state, reason, version, student_id, dismissal_id, visit_id, lane_id, delegation_id, family_label,
         prior_actions_json, allowed_resolutions_json, evidence_refs_json,
         secondary_reviewer_required, secondary_reviewer_user_id, opened_at, created_at,
         actor_id, actor_role
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, '[]', ?, '[]', ?, ?, ?, ?, ?, ?)`,
      [
        id,
        actor.tenantId,
        actor.schoolId,
        sessionId,
        type,
        body.severity as string,
        ownerUserId,
        status,
        reason,
        studentId,
        dismissalId,
        visitId,
        laneId,
        delegationId,
        familyLabel,
        allowed,
        secondaryRequired ? 1 : 0,
        reviewerId,
        openedAt,
        openedAt,
        actor.actorId,
        actorRole,
      ],
    );
    await insertOutbox(db, {
      eventId: randomUUID(),
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      sessionId,
      aggregateId: id,
      aggregateVersion: 1,
      eventType: 'exception.created',
      payload: {
        exceptionId: id,
        schoolId: actor.schoolId,
        tenantId: actor.tenantId,
        sessionId,
        type,
        severity: body.severity as Severity,
        status,
        reason,
        actorId: actor.actorId,
        actorRole,
        ownerUserId,
        studentId,
        dismissalId,
        visitId,
        delegationId,
        laneId,
        secondaryReviewerRequired: secondaryRequired,
        openedAt,
        version: 1,
      },
    });
  });

  const row = await loadCase(db, actor.schoolId, id);
  if (!row) throw new ApiError(500, 'INTERNAL', 'Exception insert did not persist');
  return toCaseDto(row, actor);
}

export async function resolveException(
  db: DbClient,
  actor: ActorContext,
  exceptionId: string,
  raw: unknown,
): Promise<{ exception: ExceptionCaseDto; audit: ServerAuditDto }> {
  const body = asObject(raw, 'resolve');
  rejectUnknownKeys(body, RESOLVE_KEYS);
  if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    throw validation('expectedVersion is required (integer >= 1)');
  }
  const expectedVersion = body.expectedVersion;
  if (typeof body.resolution !== 'string' || FORBIDDEN_RESOLUTIONS.has(body.resolution) || !SPEC_SET.has(body.resolution)) {
    throw new ApiError(422, 'RESOLUTION_FORBIDDEN', 'resolution is not an allowed specs/07 value');
  }
  const resolution = body.resolution as SpecResolution;
  const reason = requireReason(body.reason);
  const evidenceRefs = parseStringArray(body.evidenceRefs, 'evidenceRefs');
  assertNoEvidenceRefs(evidenceRefs);
  if (resolution === 'correct_misread_plate') {
    throw new ApiError(
      422,
      'EVIDENCE_REQUIRED',
      'correct_misread_plate requires approved evidence and no evidence registry exists',
    );
  }

  const existing = await loadCase(db, actor.schoolId, exceptionId);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  if (String(existing.state) === 'resolved') {
    throw new ApiError(409, 'ALREADY_RESOLVED', 'Exception is already resolved');
  }
  if (Number(existing.version) !== expectedVersion) {
    throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${existing.version}`);
  }
  const type = String(existing.exception_type) as ExceptionType;
  const action = actionForType(type);
  if (action.status === 'blocked' && action.resolution === resolution) {
    throw new ApiError(
      422,
      'RESOLUTION_ACTION_BLOCKED',
      action.blockReason ?? 'This resolution action is blocked',
    );
  }
  const allowed = resolutionsForType(type);
  if (!allowed.includes(resolution)) {
    throw new ApiError(422, 'RESOLUTION_NOT_ALLOWED', 'resolution is not in this case allowedResolutions');
  }

  const beforeStatus = String(existing.state);
  const resolvedAt = new Date().toISOString();
  const auditId = randomUUID();
  const nextVersion = expectedVersion + 1;
  const sessionId = existing.session_id == null ? '' : String(existing.session_id);
  const restrictionBefore = existing.restriction_detail == null ? null : String(existing.restriction_detail);

  await db.transaction(async () => {
    await applyExecutableWorkflow(db, actor, existing, resolution, reason, exceptionId, expectedVersion);
    await db.run(
      `UPDATE exception_case
       SET state = 'resolved', version = ?, resolution = ?, resolved_at = ?
       WHERE id = ? AND school_id = ? AND version = ? AND state <> 'resolved'`,
      [nextVersion, resolution, resolvedAt, exceptionId, actor.schoolId, expectedVersion],
    );
    const updated = await db.get<{ version: number; state: string; restriction_detail: string | null }>(
      `SELECT version, state, restriction_detail FROM exception_case WHERE id = ? AND school_id = ?`,
      [exceptionId, actor.schoolId],
    );
    if (!updated || Number(updated.version) !== nextVersion || String(updated.state) !== 'resolved') {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before resolve');
    }
    const restrictionAfter = updated.restriction_detail == null ? null : String(updated.restriction_detail);
    if (restrictionAfter !== restrictionBefore) {
      throw new ApiError(500, 'INTERNAL', 'Resolve changed restriction_detail');
    }
    await db.run(
      `INSERT INTO audit_event
        (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason,
         state_version, outcome, before_state, after_state, session_id, recorded_at)
       VALUES (?, ?, ?, ?, 'exception_resolve', 'exception_case', ?, ?, ?, 'success', ?, 'resolved', ?, ?)`,
      [
        auditId,
        actor.tenantId,
        actor.schoolId,
        actor.actorId,
        exceptionId,
        reason,
        nextVersion,
        beforeStatus,
        sessionId || null,
        resolvedAt,
      ],
    );
    await insertOutbox(db, {
      eventId: randomUUID(),
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      sessionId,
      aggregateId: exceptionId,
      aggregateVersion: nextVersion,
      eventType: 'exception.resolved',
      payload: {
        exceptionId,
        schoolId: actor.schoolId,
        tenantId: actor.tenantId,
        sessionId,
        type,
        resolution,
        reason,
        actorId: actor.actorId,
        actorRole: 'exception_operator',
        beforeStatus,
        afterStatus: 'resolved',
        auditId,
        expectedVersion,
        version: nextVersion,
        resolvedAt,
        grantsGuardianAuthority: false,
        clearsCustodyRestriction: false,
        confirmsPhysicalHandoff: false,
        authorizesExit: false,
        marksCollected: false,
        writesSignalState: false,
      },
    });
  });

  const row = await loadCase(db, actor.schoolId, exceptionId);
  if (!row) throw new ApiError(500, 'INTERNAL', 'Resolved exception missing');
  return {
    exception: toCaseDto(row, actor),
    audit: {
      auditId,
      actorId: actor.actorId,
      occurredAt: resolvedAt,
      action: 'exception_resolve',
      entityType: 'exception_case',
      entityId: exceptionId,
      reason,
      outcome: 'success',
      beforeState: beforeStatus,
      afterState: 'resolved',
    },
  };
}

async function applyExecutableWorkflow(
  db: DbClient,
  actor: ActorContext,
  existing: CaseRow,
  resolution: SpecResolution,
  reason: string,
  exceptionId: string,
  expectedVersion: number,
): Promise<void> {
  if (resolution === 'disassociate_false_observation') {
    const visitId = existing.visit_id == null ? '' : String(existing.visit_id);
    if (!visitId) {
      throw new ApiError(422, 'WORKFLOW_TARGET_MISSING', 'mismatched_tag_plate needs the case visitId');
    }
    const visit = await db.get<{ version: number; session_id: string }>(
      `SELECT version, session_id FROM vehicle_visit WHERE id = ? AND school_id = ? AND tenant_id = ?`,
      [visitId, actor.schoolId, actor.tenantId],
    );
    if (!visit || String(visit.session_id) !== String(existing.session_id)) {
      throw new ApiError(422, 'WORKFLOW_TARGET_MISSING', 'Case visit is not in this session');
    }
    await resolveVisit(
      db,
      actor,
      visitId,
      { expectedVersion: Number(visit.version), unknown: true },
      `exception-disassociate:${exceptionId}:${expectedVersion}`,
    );
    return;
  }
  if (resolution === 'reject_invalid_delegation') {
    const delegationId = existing.delegation_id == null ? '' : String(existing.delegation_id);
    if (!delegationId) {
      throw new ApiError(422, 'WORKFLOW_TARGET_MISSING', 'invalid_qr needs the case delegationId');
    }
    const before = await db.get<{ state: string; version: number }>(
      `SELECT state, version FROM delegation WHERE id = ? AND school_id = ? AND tenant_id = ?`,
      [delegationId, actor.schoolId, actor.tenantId],
    );
    if (!before) {
      throw new ApiError(422, 'WORKFLOW_TARGET_MISSING', 'Case delegation is not in this school');
    }
    const handoffBefore = await handoffSnapshot(db, actor, existing);
    const outcome = await revokeDelegation(
      db,
      actor,
      delegationId,
      { expectedVersion: Number(before.version), reason },
      { schoolScope: true },
    );
    const handoffAfter = await handoffSnapshot(db, actor, existing);
    if (handoffBefore !== handoffAfter) {
      throw new ApiError(500, 'INTERNAL', 'Delegation revoke changed handoff status');
    }
    if (outcome.revocationStatus === 'already_committed') {
      const after = await db.get<{ state: string }>(
        `SELECT state FROM delegation WHERE id = ? AND school_id = ?`,
        [delegationId, actor.schoolId],
      );
      if (!after || String(after.state) !== String(before.state)) {
        throw new ApiError(500, 'INTERNAL', 'already_committed revoke changed the delegation');
      }
    }
    return;
  }
  if (resolution === 'reschedule_pickup_method') {
    const studentId = existing.student_id == null ? '' : String(existing.student_id);
    if (!studentId) {
      throw new ApiError(422, 'WORKFLOW_TARGET_MISSING', 'late_parent needs the case studentId');
    }
    const pending = await db.get<{ id: string; version: number }>(
      `SELECT id, version FROM pickup_plan_change_request
       WHERE school_id = ? AND tenant_id = ? AND student_id = ? AND disposition = 'pending_school_review'
       ORDER BY created_at DESC, id DESC`,
      [actor.schoolId, actor.tenantId, studentId],
    );
    if (!pending) {
      throw new ApiError(
        422,
        'WORKFLOW_TARGET_MISSING',
        'late_parent needs an existing pickup-plan change request pending school review. This route does not create one',
      );
    }
    await decideChangeRequest(db, actor, String(pending.id), {
      decision: 'approve',
      reason,
      expectedVersion: Number(pending.version),
    });
    return;
  }
  throw new ApiError(422, 'RESOLUTION_NOT_ALLOWED', 'resolution has no executable workflow');
}

async function handoffSnapshot(db: DbClient, actor: ActorContext, existing: CaseRow): Promise<string> {
  const dismissalId = existing.dismissal_id == null ? '' : String(existing.dismissal_id);
  if (!dismissalId) return '';
  const row = await db.get<{ state: string }>(
    `SELECT state FROM student_dismissal WHERE id = ? AND school_id = ? AND tenant_id = ?`,
    [dismissalId, actor.schoolId, actor.tenantId],
  );
  return row ? String(row.state) : '';
}

function proposalDigest(resolution: string, evidenceRevision: string): string {
  return createHash('sha256').update(`${resolution}\n${evidenceRevision}`).digest('hex');
}

async function eligibleReviewerIds(db: DbClient, actor: ActorContext): Promise<string[]> {
  const rows = await db.all<{ user_id: string; roles_json: unknown }>(
    `SELECT user_id, roles_json FROM membership
     WHERE school_id = ? AND tenant_id = ? AND deactivated_at IS NULL`,
    [actor.schoolId, actor.tenantId],
  );
  const ids: string[] = [];
  for (const row of rows) {
    const roles = parseRoles(row.roles_json);
    if (roles.includes('exception_operator') || roles.includes('school_admin')) {
      ids.push(String(row.user_id));
    }
  }
  return ids;
}

export async function approveExceptionSecondary(
  db: DbClient,
  actor: ActorContext,
  exceptionId: string,
  raw: unknown,
): Promise<{
  approval: {
    approvalId: string;
    exceptionId: string;
    exceptionType: 'custody_restriction' | 'staff_disagreement';
    reviewerUserId: string;
    reviewerRole: 'exception_operator' | 'school_admin';
    proposerUserId: string;
    proposedResolution: SpecResolution;
    evidenceRevision: string;
    proposalDigest: string;
    approvedAt: string;
    valid: true;
    authorizesResolution: false;
    c3Action: 'unsupported';
    clearsHold: false;
    breakGlass: false;
  };
  audit: ServerAuditDto;
}> {
  if (!actor.roles.includes('exception_operator') && !actor.roles.includes('school_admin')) {
    throw new ApiError(403, 'ROLE_DENIED', 'Reviewer must hold exception_operator or school_admin');
  }
  const body = asObject(raw, 'secondary approval');
  if ('breakGlass' in body || 'break_glass' in body) {
    throw new ApiError(422, 'VALIDATION', 'break-glass is not accepted');
  }
  rejectUnknownKeys(body, SECONDARY_KEYS);
  if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    throw validation('expectedVersion is required (integer >= 1)');
  }
  const expectedVersion = body.expectedVersion;
  if (typeof body.proposedResolution !== 'string' || FORBIDDEN_RESOLUTIONS.has(body.proposedResolution)) {
    throw new ApiError(422, 'RESOLUTION_FORBIDDEN', 'proposedResolution is not allowed');
  }
  if (!SPEC_SET.has(body.proposedResolution)) {
    throw validation('proposedResolution is not a specs/07 resolution');
  }
  const proposedResolution = body.proposedResolution as SpecResolution;
  if (typeof body.evidenceRevision !== 'string' || !body.evidenceRevision.trim()) {
    throw validation('evidenceRevision is required');
  }
  const evidenceRevision = body.evidenceRevision.trim();
  const evidenceIds = parseStringArray(body.evidenceIds, 'evidenceIds');
  assertNoEvidenceRefs(evidenceIds);

  const existing = await loadCase(db, actor.schoolId, exceptionId);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  if (String(existing.state) === 'resolved') {
    throw new ApiError(409, 'ALREADY_RESOLVED', 'Exception is already resolved');
  }
  if (Number(existing.version) !== expectedVersion) {
    throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${existing.version}`);
  }
  const type = String(existing.exception_type);
  if (type !== 'custody_restriction' && type !== 'staff_disagreement') {
    throw new ApiError(409, 'SECONDARY_REVIEW_NOT_APPLICABLE', 'Secondary approval does not apply to this exception type');
  }
  const proposerUserId =
    existing.owner_user_id != null
      ? String(existing.owner_user_id)
      : existing.actor_id != null
        ? String(existing.actor_id)
        : '';
  const eligible = await eligibleReviewerIds(db, actor);
  const others = eligible.filter((id) => id !== proposerUserId);
  if (actor.actorId === proposerUserId) {
    if (others.length === 0) {
      throw new ApiError(409, 'NO_ELIGIBLE_REVIEWER', 'No other eligible reviewer currently holds exception_operator or school_admin');
    }
    throw new ApiError(403, 'SELF_APPROVAL_FORBIDDEN', 'The proposer cannot approve their own resolution');
  }
  if (!eligible.includes(actor.actorId)) {
    throw new ApiError(403, 'ROLE_DENIED', 'Reviewer must currently hold exception_operator or school_admin');
  }
  const reviewerRole: 'exception_operator' | 'school_admin' = actor.roles.includes('exception_operator')
    ? 'exception_operator'
    : 'school_admin';
  const digest = proposalDigest(proposedResolution, evidenceRevision);
  const nextVersion = expectedVersion + 1;
  const approvedAt = new Date().toISOString();
  const auditId = randomUUID();
  const approvalId = randomUUID();
  const beforeStatus = String(existing.state);
  const sessionId = existing.session_id == null ? '' : String(existing.session_id);
  const restrictionBefore = existing.restriction_detail == null ? null : String(existing.restriction_detail);

  await db.transaction(async () => {
    await db.run(
      `UPDATE exception_secondary_approval SET valid = 0
       WHERE exception_id = ? AND school_id = ? AND proposal_digest <> ?`,
      [exceptionId, actor.schoolId, digest],
    );
    await db.run(
      `INSERT INTO exception_secondary_approval
        (id, tenant_id, school_id, exception_id, reviewer_user_id, reviewer_role, proposer_user_id,
         proposed_resolution, evidence_revision, proposal_digest, valid, approved_at, audit_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        approvalId,
        actor.tenantId,
        actor.schoolId,
        exceptionId,
        actor.actorId,
        reviewerRole,
        proposerUserId,
        proposedResolution,
        evidenceRevision,
        digest,
        approvedAt,
        auditId,
      ],
    );
    await db.run(
      `UPDATE exception_case SET version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND state <> 'resolved'`,
      [nextVersion, exceptionId, actor.schoolId, expectedVersion],
    );
    const updated = await db.get<{ version: number; state: string; restriction_detail: string | null }>(
      `SELECT version, state, restriction_detail FROM exception_case WHERE id = ? AND school_id = ?`,
      [exceptionId, actor.schoolId],
    );
    if (!updated || Number(updated.version) !== nextVersion || String(updated.state) !== beforeStatus) {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before secondary approval');
    }
    const restrictionAfter = updated.restriction_detail == null ? null : String(updated.restriction_detail);
    if (restrictionAfter !== restrictionBefore) {
      throw new ApiError(500, 'INTERNAL', 'Secondary approval changed restriction_detail');
    }
    await db.run(
      `INSERT INTO audit_event
        (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason,
         state_version, outcome, before_state, after_state, session_id, recorded_at)
       VALUES (?, ?, ?, ?, 'exception_secondary_approval', 'exception_case', ?, ?, ?, 'success', ?, ?, ?, ?)`,
      [
        auditId,
        actor.tenantId,
        actor.schoolId,
        actor.actorId,
        exceptionId,
        `${proposedResolution} ${evidenceRevision}`,
        nextVersion,
        beforeStatus,
        beforeStatus,
        sessionId || null,
        approvedAt,
      ],
    );
    await insertOutbox(db, {
      eventId: randomUUID(),
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      sessionId,
      aggregateId: exceptionId,
      aggregateVersion: nextVersion,
      eventType: 'exception.secondary_approved',
      payload: {
        exceptionId,
        schoolId: actor.schoolId,
        tenantId: actor.tenantId,
        sessionId,
        exceptionType: type,
        approvalId,
        proposedResolution,
        evidenceRevision,
        proposalDigest: digest,
        reviewerUserId: actor.actorId,
        reviewerRole,
        proposerUserId,
        authorizesResolution: false,
        c3Action: 'unsupported',
        breakGlass: false,
        auditId,
        approvedAt,
        writesSignalState: false,
      },
    });
  });

  return {
    approval: {
      approvalId,
      exceptionId,
      exceptionType: type,
      reviewerUserId: actor.actorId,
      reviewerRole,
      proposerUserId,
      proposedResolution,
      evidenceRevision,
      proposalDigest: digest,
      approvedAt,
      valid: true,
      authorizesResolution: false,
      c3Action: 'unsupported',
      clearsHold: false,
      breakGlass: false,
    },
    audit: {
      auditId,
      actorId: actor.actorId,
      occurredAt: approvedAt,
      action: 'exception_secondary_approval',
      entityType: 'exception_case',
      entityId: exceptionId,
      reason: proposedResolution,
      outcome: 'success',
      beforeState: beforeStatus,
      afterState: beforeStatus,
    },
  };
}

interface AuditRow {
  id: string;
  actor_id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
  outcome: string;
  before_state: string | null;
  after_state: string | null;
  recorded_at: unknown;
}

export async function listAuditEvents(
  db: DbClient,
  actor: ActorContext,
  query: Record<string, unknown>,
): Promise<{ auditEvents: ServerAuditDto[] }> {
  assertQueryKeys(query, AUDIT_QUERY_KEYS, 'AUDIT_QUERY_FORBIDDEN');
  const where = ['school_id = ?', 'tenant_id = ?', `outcome = 'success'`];
  const params: Array<string | number> = [actor.schoolId, actor.tenantId];

  const sessionId = oneQuery(query.sessionId, 'sessionId');
  if (sessionId) {
    if (!isUuid(sessionId)) throw validation('sessionId must be a uuid');
    where.push('session_id = ?');
    params.push(sessionId);
  }
  const entityType = oneQuery(query.entityType, 'entityType');
  if (entityType) {
    where.push('entity_type = ?');
    params.push(entityType);
  }
  const entityId = oneQuery(query.entityId, 'entityId');
  if (entityId) {
    where.push('entity_id = ?');
    params.push(entityId);
  }
  const action = oneQuery(query.action, 'action');
  if (action) {
    where.push('action = ?');
    params.push(action);
  }
  const since = oneQuery(query.since, 'since');
  const until = oneQuery(query.until, 'until');
  const sinceIso = since ? parseDateTime(since, 'since') : null;
  const untilIso = until ? parseDateTime(until, 'until') : null;
  if (sinceIso && untilIso && sinceIso > untilIso) {
    throw validation('since must be <= until');
  }
  if (sinceIso) {
    where.push('recorded_at >= ?');
    params.push(sinceIso);
  }
  if (untilIso) {
    where.push('recorded_at <= ?');
    params.push(untilIso);
  }
  let limit = 50;
  const limitRaw = oneQuery(query.limit, 'limit');
  if (limitRaw != null) {
    if (!/^\d+$/.test(limitRaw)) throw validation('limit must be an integer from 1 to 200');
    limit = Number(limitRaw);
    if (limit < 1 || limit > 200) throw validation('limit must be an integer from 1 to 200');
  }

  const rows = await db.all<AuditRow>(
    `SELECT id, actor_id, action, entity_type, entity_id, reason, outcome,
            before_state, after_state, recorded_at
     FROM audit_event
     WHERE ${where.join(' AND ')}
     ORDER BY recorded_at DESC, id ASC
     LIMIT ${limit}`,
    params,
  );
  return {
    auditEvents: rows.map((row) => ({
      auditId: String(row.id),
      actorId: String(row.actor_id),
      occurredAt: iso(row.recorded_at) ?? '',
      action: String(row.action),
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      reason: row.reason == null ? null : String(row.reason),
      outcome: 'success',
      beforeState: row.before_state == null ? null : String(row.before_state),
      afterState: row.after_state == null ? null : String(row.after_state),
    })),
  };
}

function parseDateTime(value: string, field: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) throw validation(`${field} must be a date-time`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw validation(`${field} must be a date-time`);
  return parsed.toISOString();
}

interface MembershipRow {
  id: string;
  user_id: string;
  school_id: string;
  roles_json: unknown;
  version: number | null;
  deactivated_at: string | null;
}

function dedupeStaff(roles: string[]): string[] {
  const out: string[] = [];
  for (const role of roles) {
    if (!STAFF_SET.has(role)) {
      throw new ApiError(422, 'ROLE_NOT_STAFF', `Role ${role} is not a staff role`);
    }
    if (!out.includes(role)) out.push(role);
  }
  if (out.length === 0) throw validation('at least one staff role is required');
  return out;
}

export async function assignMembership(
  db: DbClient,
  actor: ActorContext,
  raw: unknown,
): Promise<{
  status: 200 | 201;
  body: { membership: MembershipDto; roles: string[]; audit: ServerAuditDto };
}> {
  const body = asObject(raw, 'membership');
  rejectUnknownKeys(body, MEMBERSHIP_KEYS);
  const userId = optionalUuid(body.userId, 'userId');
  if (!userId) throw validation('userId is required');
  if (body.schoolId != null && body.schoolId !== actor.schoolId) {
    throw new ApiError(422, 'SCHOOL_MISMATCH', 'schoolId must equal X-School-Id');
  }
  const reason = requireReason(body.reason);
  const hasRoles = Object.prototype.hasOwnProperty.call(body, 'roles');
  const hasRole = Object.prototype.hasOwnProperty.call(body, 'role');
  if (!hasRoles && !hasRole) throw validation('role or roles is required');
  let replace: string[] | null = null;
  if (hasRoles) {
    if (!Array.isArray(body.roles) || body.roles.length === 0) {
      throw validation('roles must be a non-empty array');
    }
    replace = dedupeStaff(body.roles.map(String));
  }
  let add: string | null = null;
  if (hasRole) {
    if (typeof body.role !== 'string') throw validation('role must be a staff role');
    add = dedupeStaff([body.role])[0]!;
    if (replace && !replace.includes(add)) {
      throw validation('role must be included in roles when both are sent');
    }
  }
  const expectedProvided = Object.prototype.hasOwnProperty.call(body, 'expectedVersion');
  let expectedVersion: number | null = null;
  if (expectedProvided) {
    if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
      throw validation('expectedVersion must be an integer >= 1');
    }
    expectedVersion = body.expectedVersion;
  }

  const user = await db.get<{ id: string; deactivated_at: string | null }>(
    `SELECT id, deactivated_at FROM app_user WHERE id = ?`,
    [userId],
  );
  if (!user || user.deactivated_at) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const existing = await db.get<MembershipRow>(
    `SELECT id, user_id, school_id, roles_json, version, deactivated_at
     FROM membership WHERE user_id = ? AND school_id = ? AND tenant_id = ?`,
    [userId, actor.schoolId, actor.tenantId],
  );

  if (!existing) {
    if (expectedVersion != null) {
      throw new ApiError(404, 'NOT_FOUND', 'No membership for this user at this school');
    }
    const nextRoles = replace ?? [add!];
    const membershipId = randomUUID();
    const auditId = randomUUID();
    const occurredAt = new Date().toISOString();
    const afterState = nextRoles.join(',');
    await db.transaction(async () => {
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [membershipId, actor.tenantId, actor.schoolId, userId, JSON.stringify(nextRoles)],
      );
      await insertAssignAudit(db, {
        auditId,
        actor,
        userId,
        reason,
        beforeState: null,
        afterState,
        version: 1,
        occurredAt,
      });
    });
    return {
      status: 201,
      body: membershipBody({
        membershipId,
        userId,
        schoolId: actor.schoolId,
        roles: nextRoles,
        version: 1,
        auditId,
        actorId: actor.actorId,
        occurredAt,
        reason,
        beforeState: null,
        afterState,
      }),
    };
  }

  if (existing.deactivated_at) {
    throw new ApiError(409, 'MEMBERSHIP_INACTIVE', 'Deactivated membership is not reactivated by this route');
  }
  if (expectedVersion == null) {
    throw new ApiError(409, 'VERSION_REQUIRED', 'expectedVersion is required when the membership exists');
  }
  if (Number(existing.version ?? 1) !== expectedVersion) {
    throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${existing.version}`);
  }

  // Contract does not say to strip guardian or device_adapter. Fail closed:
  // refuse the write instead of dropping a non-staff role.
  const storedAll = parseRoles(existing.roles_json);
  if (storedAll.some((role) => !STAFF_SET.has(role))) {
    throw new ApiError(
      409,
      'MEMBERSHIP_NON_STAFF',
      'Existing membership includes a non-staff role; this route will not rewrite it',
    );
  }
  const current = dedupeStaff(storedAll);
  let nextRoles: string[];
  if (replace) {
    nextRoles = replace;
  } else {
    nextRoles = current.includes(add!) ? [...current] : [...current, add!];
  }
  const nextVersion = expectedVersion + 1;
  const beforeState = current.join(',');
  const afterState = nextRoles.join(',');
  const auditId = randomUUID();
  const occurredAt = new Date().toISOString();

  await db.transaction(async () => {
    await db.run(
      `UPDATE membership SET roles_json = ?, version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND deactivated_at IS NULL`,
      [JSON.stringify(nextRoles), nextVersion, existing.id, actor.schoolId, expectedVersion],
    );
    const check = await db.get<{ version: number; roles_json: unknown }>(
      `SELECT version, roles_json FROM membership WHERE id = ? AND school_id = ?`,
      [existing.id, actor.schoolId],
    );
    if (!check || Number(check.version) !== nextVersion) {
      throw new ApiError(409, 'STALE_VERSION', 'Membership version changed before update');
    }
    await insertAssignAudit(db, {
      auditId,
      actor,
      userId,
      reason,
      beforeState,
      afterState,
      version: nextVersion,
      occurredAt,
    });
  });

  return {
    status: 200,
    body: membershipBody({
      membershipId: String(existing.id),
      userId,
      schoolId: actor.schoolId,
      roles: nextRoles,
      version: nextVersion,
      auditId,
      actorId: actor.actorId,
      occurredAt,
      reason,
      beforeState,
      afterState,
    }),
  };
}

interface MembershipDto {
  membershipId: string;
  userId: string;
  schoolId: string;
  roles: string[];
  version: number;
}

function membershipBody(input: {
  membershipId: string;
  userId: string;
  schoolId: string;
  roles: string[];
  version: number;
  auditId: string;
  actorId: string;
  occurredAt: string;
  reason: string;
  beforeState: string | null;
  afterState: string;
}): { membership: MembershipDto; roles: string[]; audit: ServerAuditDto } {
  return {
    membership: {
      membershipId: input.membershipId,
      userId: input.userId,
      schoolId: input.schoolId,
      roles: input.roles,
      version: input.version,
    },
    roles: input.roles,
    audit: {
      auditId: input.auditId,
      actorId: input.actorId,
      occurredAt: input.occurredAt,
      action: 'assign_role',
      entityType: 'membership',
      entityId: input.userId,
      reason: input.reason,
      outcome: 'success',
      beforeState: input.beforeState,
      afterState: input.afterState,
    },
  };
}

async function insertAssignAudit(
  db: DbClient,
  input: {
    auditId: string;
    actor: ActorContext;
    userId: string;
    reason: string;
    beforeState: string | null;
    afterState: string;
    version: number;
    occurredAt: string;
  },
): Promise<void> {
  await db.run(
    `INSERT INTO audit_event
      (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason,
       state_version, outcome, before_state, after_state, recorded_at)
     VALUES (?, ?, ?, ?, 'assign_role', 'membership', ?, ?, ?, 'success', ?, ?, ?)`,
    [
      input.auditId,
      input.actor.tenantId,
      input.actor.schoolId,
      input.actor.actorId,
      input.userId,
      input.reason,
      input.version,
      input.beforeState,
      input.afterState,
      input.occurredAt,
    ],
  );
}

async function insertOutbox(
  db: DbClient,
  input: {
    eventId: string;
    tenantId: string;
    schoolId: string;
    sessionId: string;
    aggregateId: string;
    aggregateVersion: number;
    eventType: string;
    payload: Record<string, unknown>;
  },
): Promise<void> {
  const payloadJson = JSON.stringify(input.payload);
  if (db.driver === 'sqljs') {
    await db.run(
      `INSERT INTO outbox_event
        (id, event_id, tenant_id, school_id, session_id, aggregate_id, aggregate_version, event_type, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.eventId,
        input.eventId,
        input.tenantId,
        input.schoolId,
        input.sessionId,
        input.aggregateId,
        input.aggregateVersion,
        input.eventType,
        payloadJson,
      ],
    );
    return;
  }
  await db.run(
    `INSERT INTO outbox_event
      (id, event_id, tenant_id, school_id, session_id, aggregate_id, aggregate_version, event_type, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.eventId,
      input.eventId,
      input.tenantId,
      input.schoolId,
      input.sessionId,
      input.aggregateId,
      input.aggregateVersion,
      input.eventType,
      payloadJson,
    ],
  );
}
