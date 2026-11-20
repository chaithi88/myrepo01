import { createHash, randomUUID } from 'node:crypto';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { ApiError } from '../util/errors.js';
import { assertRequestTextMaxLength } from '../util/textLimits.js';
import { latestVisitDisassociation, resolveVisit } from './visitService.js';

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
/** P2-059a: owner assign / eligible-owners / owner-at-create — school_admin or exception_operator only. */
const OWNER_ELIGIBLE_ROLES = new Set<string>(['school_admin', 'exception_operator']);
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

const RESOLVE_KEYS = new Set(['expectedVersion', 'resolution', 'reason', 'evidenceRefs']);
const SECONDARY_KEYS = new Set(['expectedVersion', 'proposalId', 'evidenceIds']);
const PROPOSAL_KEYS = new Set(['expectedVersion', 'proposedResolution', 'evidenceIds']);
const OWNER_KEYS = new Set(['expectedVersion', 'ownerUserId', 'reason']);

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
 * P2-042 C3 map from the P2-041 contract on main (ea499f8 / 03a396f).
 * allowedResolutions is executable only. The three contract-blocked actions are not invented.
 *
 * Coordinator constraint (P2-043 / P2-042 resume, Oct 9): staff actions must not be routed
 * through guardian-only workflows, and their permissions are not broadened.
 *  - invalid_qr → reject_invalid_delegation: POST /v1/delegations/{id}/revoke is guardian-only
 *    (DELEGATION_MUTATION_ROLES = guardian, creator check). No staff-permitted path exists.
 *  - late_parent → reschedule_pickup_method: POST /v1/pickup-plans/{studentId}/change-requests
 *    is guardian-only and decide is school_admin, while resolve is exception_operator only.
 * Both are therefore blocked here with WORKFLOW_MISSING until a staff-permitted workflow is
 * contracted. No late-parent endpoint is added.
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
    status: 'blocked',
    underlyingWorkflow: null,
    blockCode: 'WORKFLOW_MISSING',
    blockReason:
      'POST /delegations/{delegationId}/revoke is guardian-only. No staff-permitted delegation rejection workflow exists',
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
    status: 'blocked',
    underlyingWorkflow: null,
    blockCode: 'WORKFLOW_MISSING',
    blockReason:
      'POST /pickup-plans/{studentId}/change-requests is guardian-only. No staff-permitted reschedule workflow exists',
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
  /** null when the case has no session (never ''). */
  sessionId: string | null;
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
  /**
   * P2-042: set when the case visit's false observation was disassociated via
   * POST /v1/visits/{visitId}/resolve (unknown:true). This is not exception resolution;
   * status stays unresolved until a separate permitted resolve.
   */
  visitDisassociation: {
    disassociationId: string;
    visitId: string;
    actorId: string;
    disassociatedAt: string | null;
    resolvesException: false;
  } | null;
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
  owner_name?: string | null;
  disassociation_id?: string | null;
  disassociation_actor_id?: string | null;
  disassociation_at?: unknown;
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
  assertRequestTextMaxLength(value, 'reason');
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

/**
 * P2-042b: a case without a session maps to null at the API/event boundary, never ''.
 * Legacy rows that stored '' are also mapped to null.
 */
function sessionIdOrNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value);
  return text === '' ? null : text;
}

function toCaseDto(row: CaseRow, actor: ActorContext): ExceptionCaseDto {
  const detail = row.restriction_detail == null ? null : String(row.restriction_detail);
  return {
    exceptionId: String(row.id),
    schoolId: String(row.school_id),
    sessionId: sessionIdOrNull(row.session_id),
    studentId: row.student_id == null ? null : String(row.student_id),
    dismissalId: row.dismissal_id == null ? null : String(row.dismissal_id),
    visitId: row.visit_id == null ? null : String(row.visit_id),
    laneId: row.lane_id == null ? null : String(row.lane_id),
    delegationId: row.delegation_id == null ? null : String(row.delegation_id),
    visitDisassociation:
      row.disassociation_id == null || row.visit_id == null
        ? null
        : {
            disassociationId: String(row.disassociation_id),
            visitId: String(row.visit_id),
            actorId: String(row.disassociation_actor_id ?? ''),
            disassociatedAt: iso(row.disassociation_at),
            resolvesException: false,
          },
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
         reviewer.display_name AS reviewer_name,
         (SELECT d.id FROM visit_disassociation d
           WHERE d.visit_id = c.visit_id AND d.school_id = c.school_id
           ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS disassociation_id,
         (SELECT d.actor_id FROM visit_disassociation d
           WHERE d.visit_id = c.visit_id AND d.school_id = c.school_id
           ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS disassociation_actor_id,
         (SELECT d.created_at FROM visit_disassociation d
           WHERE d.visit_id = c.visit_id AND d.school_id = c.school_id
           ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS disassociation_at
  FROM exception_case c
  LEFT JOIN app_user owner ON owner.id = c.owner_user_id
  LEFT JOIN app_user reviewer ON reviewer.id = c.secondary_reviewer_user_id
`;

async function loadCase(
  db: DbClient,
  schoolId: string,
  exceptionId: string,
): Promise<CaseRow | undefined> {
  // NF-19: existing 404 NOT_FOUND at callers, before the uuid column read (pg/PGlite 500).
  if (typeof exceptionId !== 'string' || !isUuid(exceptionId)) {
    return undefined;
  }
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
  // P2-050e: a deactivated app_user (app_user.deactivated_at set) is never active staff, even if
  // the membership row itself is still active. The INNER JOIN also drops a membership whose
  // app_user row is missing.
  const row = await db.get<{ roles_json: unknown; deactivated_at: string | null; user_deactivated_at: string | null }>(
    `SELECT m.roles_json AS roles_json, m.deactivated_at AS deactivated_at, u.deactivated_at AS user_deactivated_at
       FROM membership m
       JOIN app_user u ON u.id = m.user_id
      WHERE m.user_id = ? AND m.school_id = ? AND m.tenant_id = ?`,
    [userId, actor.schoolId, actor.tenantId],
  );
  if (!row || row.deactivated_at || row.user_deactivated_at) return null;
  return parseRoles(row.roles_json).filter((role) => STAFF_SET.has(role));
}

/**
 * P2-050e: owner-at-create and create-time secondaryReviewerUserId checks. Unchanged codes
 * (422 OWNER_NOT_STAFF / 422 REVIEWER_NOT_QUALIFIED); staffRolesAtSchool now also excludes a
 * deactivated app_user. Run before the transaction (fast fail) and again inside it.
 */
async function assertCreateParticipants(
  db: DbClient,
  actor: ActorContext,
  ownerUserId: string | null,
  reviewerId: string | null,
): Promise<void> {
  if (ownerUserId) {
    const roles = await staffRolesAtSchool(db, actor, ownerUserId);
    if (!roles || !roles.some((role) => OWNER_ELIGIBLE_ROLES.has(role))) {
      throw new ApiError(
        422,
        'OWNER_NOT_STAFF',
        'ownerUserId must hold school_admin or exception_operator at this school',
      );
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
}

/**
 * P2-048f: the one owner-eligibility function. Both POST /v1/exceptions/:id/owner
 * (assignExceptionOwner) and GET /v1/exceptions/:id/eligible-owners (listEligibleExceptionOwners)
 * call this, so the list and the write route cannot disagree (P2-048e contract).
 *
 * Eligible iff: a membership at the actor's school and tenant with membership.deactivated_at null,
 * app_user.deactivated_at null (P2-048f defect fix), and at least one role in STAFF_ROLES (the
 * contract's StaffRole set). Returns userId, displayName (app_user.display_name) and the user's staff
 * roles at this school. No contact fields are selected. Pass onlyUserId to test one user.
 * Ordered by user id (stable, non-normative).
 *
 * Owner-at-create (ownerUserId on POST /v1/exceptions) and the create-time reviewer check use
 * staffRolesAtSchool (codes OWNER_NOT_STAFF / REVIEWER_NOT_QUALIFIED); P2-050e added the same
 * app_user.deactivated_at exclusion there and to eligibleReviewerIds.
 */
export interface EligibleOwnerDto {
  userId: string;
  displayName: string | null;
  roles: string[];
}

async function eligibleOwnersAtSchool(
  db: DbClient,
  actor: ActorContext,
  onlyUserId?: string,
): Promise<EligibleOwnerDto[]> {
  const params: string[] = [actor.schoolId, actor.tenantId];
  let filter = '';
  if (onlyUserId !== undefined) {
    filter = ' AND m.user_id = ?';
    params.push(onlyUserId);
  }
  const rows = await db.all<{ user_id: string; roles_json: unknown; display_name: string | null }>(
    `SELECT m.user_id AS user_id, m.roles_json AS roles_json, u.display_name AS display_name
       FROM membership m
       JOIN app_user u ON u.id = m.user_id
      WHERE m.school_id = ? AND m.tenant_id = ?
        AND m.deactivated_at IS NULL
        AND u.deactivated_at IS NULL${filter}
      ORDER BY m.user_id`,
    params,
  );
  const out: EligibleOwnerDto[] = [];
  for (const row of rows) {
    const roles = [...new Set(parseRoles(row.roles_json).filter((role) => STAFF_SET.has(role)))];
    // P2-059a: only school_admin / exception_operator are eligible owners.
    if (!roles.some((role) => OWNER_ELIGIBLE_ROLES.has(role))) continue;
    out.push({
      userId: String(row.user_id),
      displayName: row.display_name == null ? null : String(row.display_name),
      roles,
    });
  }
  return out;
}

async function isEligibleOwner(db: DbClient, actor: ActorContext, userId: string): Promise<boolean> {
  return (await eligibleOwnersAtSchool(db, actor, userId)).length > 0;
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

  await assertCreateParticipants(db, actor, ownerUserId, reviewerId);

  const type = body.type as ExceptionType;
  const secondaryRequired = type === 'custody_restriction' || type === 'staff_disagreement';
  const status: CaseStatus = ownerUserId ? 'in_progress' : 'open';
  const actorRole = createActorRole(actor);
  const id = randomUUID();
  const openedAt = new Date().toISOString();
  const allowed = JSON.stringify(resolutionsForType(type));

  await db.transaction(async () => {
    // P2-050e: authoritative re-check inside the write transaction (a deactivation between the
    // pre-check and the insert must still reject, writing nothing).
    await assertCreateParticipants(db, actor, ownerUserId, reviewerId);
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
  // D1: any non-empty ref is EVIDENCE_REGISTRY_UNAVAILABLE (no registry this wave).
  assertNoEvidenceRefs(evidenceRefs);
  if (resolution === 'correct_misread_plate') {
    // D1: this action requires approved evidence; omitted or empty refs cannot satisfy it.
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
  const sessionId = sessionIdOrNull(existing.session_id);
  const restrictionBefore = existing.restriction_detail == null ? null : String(existing.restriction_detail);

  await db.transaction(async () => {
    // P2-042f item 3: the B1 gate runs inside the same transaction as the resolve writes, against
    // a re-read of the case, so a proposal/approval change cannot land between check and write,
    // and any failure after the check rolls everything back.
    const current = await loadCase(db, actor.schoolId, exceptionId);
    if (!current) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
    if (String(current.state) === 'resolved') {
      throw new ApiError(409, 'ALREADY_RESOLVED', 'Exception is already resolved');
    }
    if (Number(current.version) !== expectedVersion) {
      throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${current.version}`);
    }
    // B1 gate. No executable action exists for the two secondary-review types this wave, so
    // this is not reached through them today. It is kept so a later executable action cannot skip it.
    if (flag(current.secondary_reviewer_required)) {
      await assertSecondaryApprovalGate(db, actor, exceptionId, resolution);
    }
    await applyExecutableWorkflow(db, actor, current, resolution, reason, exceptionId, expectedVersion);
    // P2-061 (NEW-4): row-count guard (P2-058 D-1 pattern). 0 rows means another write won the
    // version; the throw rolls back the whole transaction (no audit, no outbox).
    const resolveRun = await db.run(
      `UPDATE exception_case
       SET state = 'resolved', version = ?, resolution = ?, resolved_at = ?
       WHERE id = ? AND school_id = ? AND version = ? AND state <> 'resolved'`,
      [nextVersion, resolution, resolvedAt, exceptionId, actor.schoolId, expectedVersion],
    );
    if (resolveRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before resolve');
    }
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
        sessionId,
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

/**
 * Executable C3 workflows. Only mismatched_tag_plate → disassociate_false_observation is
 * executable for staff this wave. Its underlying workflow is POST /v1/visits/{visitId}/resolve
 * (unknown:true), which exception_operator may already call (VISIT_RESOLVE_ROLES).
 * If RCC already disassociated the visit, that persisted disassociation is the workflow
 * result and is not repeated. Otherwise the visit must still need resolution.
 */
async function applyExecutableWorkflow(
  db: DbClient,
  actor: ActorContext,
  existing: CaseRow,
  resolution: SpecResolution,
  _reason: string,
  exceptionId: string,
  expectedVersion: number,
): Promise<void> {
  if (resolution === 'disassociate_false_observation') {
    const visitId = existing.visit_id == null ? '' : String(existing.visit_id);
    if (!visitId) {
      throw new ApiError(422, 'WORKFLOW_TARGET_MISSING', 'mismatched_tag_plate needs the case visitId');
    }
    const visit = await db.get<{ version: number; session_id: string; state: string }>(
      `SELECT version, session_id, state FROM vehicle_visit WHERE id = ? AND school_id = ? AND tenant_id = ?`,
      [visitId, actor.schoolId, actor.tenantId],
    );
    if (!visit || String(visit.session_id) !== String(existing.session_id)) {
      throw new ApiError(422, 'WORKFLOW_TARGET_MISSING', 'Case visit is not in this session');
    }
    const prior = await latestVisitDisassociation(db, actor.schoolId, visitId);
    if (prior) return;
    const state = String(visit.state);
    if (state !== 'detected' && state !== 'needs_resolution') {
      throw new ApiError(
        422,
        'WORKFLOW_TARGET_MISSING',
        `Case visit is ${state} and has no recorded disassociation`,
      );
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
  // invalid_qr / late_parent / blocked / unsupported never reach here (not in allowedResolutions).
  throw new ApiError(422, 'RESOLUTION_NOT_ALLOWED', 'resolution has no executable workflow');
}

/** Evidence revision token for the only acceptable evidence set this wave (empty; D1). */
export const EMPTY_EVIDENCE_REVISION = 'evidence:none';

/**
 * B1 resolve gate (P2-042d). Requires the current server-stored proposal for this resolution and a
 * still-valid approval bound to that proposal id + server revision, by a reviewer who is not the
 * proposer, the case creator, or anyone who owned the case at or after the proposal's creation
 * (P2-048d), who currently holds exception_operator or school_admin here, and who is not the
 * resolver. Naming a reviewer on the case is not considered.
 */
export async function assertSecondaryApprovalGate(
  db: DbClient,
  actor: ActorContext,
  exceptionId: string,
  resolution: string,
): Promise<void> {
  // P2-042d B1: the proposal, its proposer, and its revision are server-owned. The resolver
  // supplies only the resolution; no client evidence revision is consulted.
  const existing = await loadCase(db, actor.schoolId, exceptionId);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  const proposal = await currentProposal(db, actor.schoolId, exceptionId);
  if (!proposal) {
    throw new ApiError(
      409,
      'SECONDARY_APPROVAL_REQUIRED',
      'A stored resolution proposal approved by a different exception_operator or school_admin is required',
    );
  }
  if (String(proposal.proposed_resolution) !== resolution) {
    throw new ApiError(
      409,
      'SECONDARY_APPROVAL_INVALID',
      'resolution differs from the current approved proposal',
    );
  }
  if (proposalDigestFor(exceptionId, proposal) !== String(proposal.proposal_digest)) {
    throw new ApiError(409, 'SECONDARY_APPROVAL_INVALID', 'Stored proposal digest does not match its contents');
  }
  const approvals = await db.all<{
    reviewer_user_id: string;
    proposal_id: string | null;
    proposal_revision: number | null;
    proposal_digest: string;
    valid: number | boolean;
  }>(
    `SELECT reviewer_user_id, proposal_id, proposal_revision, proposal_digest, valid FROM exception_secondary_approval
     WHERE exception_id = ? AND school_id = ? ORDER BY approved_at DESC, id DESC`,
    [exceptionId, actor.schoolId],
  );
  const current = approvals.filter(
    (row) =>
      flag(row.valid) &&
      row.proposal_id != null &&
      String(row.proposal_id) === String(proposal.id) &&
      Number(row.proposal_revision) === Number(proposal.revision) &&
      String(row.proposal_digest) === String(proposal.proposal_digest),
  );
  if (current.length === 0) {
    if (approvals.length > 0) {
      throw new ApiError(
        409,
        'SECONDARY_APPROVAL_STALE',
        'The proposal or evidence revision changed after approval; a new approval is required',
      );
    }
    throw new ApiError(
      409,
      'SECONDARY_APPROVAL_REQUIRED',
      'A different exception_operator or school_admin must approve this proposal first',
    );
  }
  const conflicted = await separationIds(db, actor.schoolId, existing, proposal);
  const eligible = await eligibleReviewerIds(db, actor);
  const independent = current.filter(
    (row) => !conflicted.has(String(row.reviewer_user_id)) && eligible.includes(String(row.reviewer_user_id)),
  );
  if (independent.length === 0) {
    throw new ApiError(
      409,
      'SECONDARY_APPROVAL_INVALID',
      'No still-valid approval by an independent, currently eligible reviewer',
    );
  }
  if (independent.every((row) => String(row.reviewer_user_id) === actor.actorId)) {
    throw new ApiError(403, 'RESOLVER_IS_APPROVER', 'The approver cannot also resolve this exception');
  }
}

interface ProposalRow {
  id: string;
  exception_id: string;
  proposer_user_id: string;
  proposed_resolution: string;
  evidence_ids_json: string;
  revision: number;
  evidence_revision: string;
  proposal_digest: string;
  created_at: unknown;
  superseded_at: unknown;
}

async function currentProposal(db: DbClient, schoolId: string, exceptionId: string): Promise<ProposalRow | undefined> {
  return db.get<ProposalRow>(
    `SELECT id, exception_id, proposer_user_id, proposed_resolution, evidence_ids_json, revision,
            evidence_revision, proposal_digest, created_at, superseded_at
     FROM exception_resolution_proposal
     WHERE exception_id = ? AND school_id = ? AND superseded_at IS NULL
     ORDER BY revision DESC`,
    [exceptionId, schoolId],
  );
}

function throwSelfApproval(actor: ActorContext, existing: CaseRow, proposerUserId: string): never {
  const why =
    actor.actorId === proposerUserId
      ? 'the proposer'
      : existing.actor_id != null && actor.actorId === String(existing.actor_id)
        ? 'the case creator'
        : existing.owner_user_id != null && actor.actorId === String(existing.owner_user_id)
          ? 'the case owner'
          : 'a case owner at or after the time the proposal was created';
  throw new ApiError(403, 'SELF_APPROVAL_FORBIDDEN', `The approver cannot be ${why}`);
}

/**
 * Approver must differ from the proposer, the case creator, and anyone who was the case owner at
 * the time the proposal was created or at any time after (P2-048d, Security NEW-1). The current
 * owner is always included.
 */
async function separationIds(
  db: DbClient,
  schoolId: string,
  existing: CaseRow,
  proposal: ProposalRow,
): Promise<Set<string>> {
  const ids = new Set<string>([String(proposal.proposer_user_id)]);
  if (existing.actor_id != null) ids.add(String(existing.actor_id));
  for (const id of await ownersSinceProposal(db, schoolId, existing, proposal)) ids.add(id);
  return ids;
}

/**
 * P2-048d: every user who owned the case at the time `proposal` was created or at any time after,
 * derived from the exception_owner_assign audit history (before_state = previous owner,
 * after_state = new owner) plus the current owner.
 *
 * Ordering uses the case version: the proposal's audit row and each owner-assign audit row carry
 * the case state_version they produced, and every one of those writes bumps the version under an
 * expectedVersion check, so versions are strictly ordered with no timestamp ties. If either side
 * lacks a state_version (legacy rows), recorded/created timestamps are compared instead, and a tie
 * counts as "at or after" the proposal (conservative).
 *
 * Owner at proposal time = new owner of the last assignment before the proposal; if no assignment
 * preceded it, the case's create-time owner (the first assignment's previous owner, or the current
 * owner when no assignment audit exists at all; a legacy owner set at create with no audit is
 * treated as owner from case creation).
 */
async function ownersSinceProposal(
  db: DbClient,
  schoolId: string,
  existing: CaseRow,
  proposal: ProposalRow,
): Promise<Set<string>> {
  const owners = new Set<string>();
  const add = (value: unknown) => {
    if (value != null && String(value).trim() !== '') owners.add(String(value));
  };
  add(existing.owner_user_id);
  const proposalAudit = await db.get<{ state_version: number | null; recorded_at: unknown }>(
    `SELECT a.state_version, a.recorded_at FROM audit_event a
     JOIN exception_resolution_proposal p ON p.audit_id = a.id
     WHERE p.id = ? AND p.school_id = ? AND a.school_id = ?`,
    [String(proposal.id), schoolId, schoolId],
  );
  const proposalVersion =
    proposalAudit?.state_version == null ? null : Number(proposalAudit.state_version);
  const proposalTime = Date.parse(iso(proposal.created_at) ?? iso(proposalAudit?.recorded_at) ?? '');
  const rows = await db.all<{
    before_state: string | null;
    after_state: string | null;
    state_version: number | null;
    recorded_at: unknown;
  }>(
    `SELECT before_state, after_state, state_version, recorded_at FROM audit_event
     WHERE school_id = ? AND entity_type = 'exception_case' AND entity_id = ?
       AND action = 'exception_owner_assign' AND outcome = 'success'
     ORDER BY state_version, recorded_at, id`,
    [schoolId, String(existing.id)],
  );
  const atOrAfterProposal = (row: { state_version: number | null; recorded_at: unknown }): boolean => {
    if (proposalVersion != null && row.state_version != null) {
      return Number(row.state_version) >= proposalVersion;
    }
    const t = Date.parse(iso(row.recorded_at) ?? '');
    if (Number.isNaN(t) || Number.isNaN(proposalTime)) return true; // unknown order: count it
    return t >= proposalTime;
  };
  const before = rows.filter((r) => !atOrAfterProposal(r));
  const after = rows.filter((r) => atOrAfterProposal(r));
  if (before.length > 0) {
    add(before[before.length - 1].after_state);
  } else if (rows.length > 0) {
    add(rows[0].before_state);
  }
  for (const row of after) {
    add(row.before_state);
    add(row.after_state);
  }
  return owners;
}

/** Server-owned evidence revision token: proposal revision + evidence set (always empty this wave, D1). */
function serverEvidenceRevision(revision: number, evidenceIds: string[]): string {
  const evidenceSet = evidenceIds.length === 0 ? EMPTY_EVIDENCE_REVISION : createHash('sha256').update(JSON.stringify([...evidenceIds].sort())).digest('hex');
  return `r${revision}:${evidenceSet}`;
}

function proposalDigestFor(
  exceptionId: string,
  p: Pick<ProposalRow, 'id' | 'proposer_user_id' | 'proposed_resolution' | 'revision' | 'evidence_revision'>,
): string {
  return createHash('sha256')
    .update(
      [exceptionId, String(p.id), String(p.proposer_user_id), String(p.proposed_resolution), String(p.revision), String(p.evidence_revision)].join('\n'),
    )
    .digest('hex');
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

/**
 * Reviewer eligibility (approval, NO_ELIGIBLE_REVIEWER count, resolve gate, secondary-review read
 * reviewerStillEligible). P2-050e: excludes a deactivated app_user as well as a deactivated
 * membership, so an approval by a user deactivated later stops counting.
 */
async function eligibleReviewerIds(db: DbClient, actor: ActorContext): Promise<string[]> {
  const rows = await db.all<{ user_id: string; roles_json: unknown }>(
    `SELECT m.user_id AS user_id, m.roles_json AS roles_json
       FROM membership m
       JOIN app_user u ON u.id = m.user_id
      WHERE m.school_id = ? AND m.tenant_id = ?
        AND m.deactivated_at IS NULL
        AND u.deactivated_at IS NULL`,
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

/** Fields an approver must not send: the proposal and its revision are server-owned (P2-042d B1). */
const SERVER_OWNED_PROPOSAL_FIELDS = ['proposedResolution', 'evidenceRevision', 'proposalDigest', 'proposerUserId'];

/**
 * P2-042d B1: store the proposed resolution with its proposer. exception_operator only (the
 * role that may resolve). A new proposal increments the server-owned revision, supersedes the
 * prior proposal, and invalidates every approval of it. The client never supplies a revision.
 */
export async function proposeExceptionResolution(
  db: DbClient,
  actor: ActorContext,
  exceptionId: string,
  raw: unknown,
): Promise<{
  proposal: {
    proposalId: string;
    exceptionId: string;
    proposerUserId: string;
    proposedResolution: SpecResolution;
    revision: number;
    evidenceRevision: string;
    proposalDigest: string;
    supersedesProposalId: string | null;
    createdAt: string;
    authorizesResolution: false;
  };
  audit: ServerAuditDto;
}> {
  if (!actor.roles.includes('exception_operator')) {
    throw new ApiError(403, 'ROLE_DENIED', 'Only exception_operator may propose a resolution');
  }
  const body = asObject(raw, 'resolution proposal');
  for (const key of Object.keys(body)) {
    if (/break.?glass|override|emergency/i.test(key)) {
      throw new ApiError(422, 'BREAK_GLASS_FORBIDDEN', 'break-glass is not accepted');
    }
  }
  if ('evidenceRevision' in body || 'revision' in body || 'proposalDigest' in body) {
    throw new ApiError(422, 'EVIDENCE_REVISION_SERVER_OWNED', 'The evidence revision is assigned by the server');
  }
  rejectUnknownKeys(body, PROPOSAL_KEYS);
  if (body.expectedVersion === undefined || body.expectedVersion === null) {
    throw new ApiError(409, 'VERSION_REQUIRED', 'expectedVersion is required');
  }
  if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    throw validation('expectedVersion must be an integer >= 1');
  }
  const expectedVersion = body.expectedVersion;
  if (typeof body.proposedResolution !== 'string' || FORBIDDEN_RESOLUTIONS.has(body.proposedResolution)) {
    throw new ApiError(422, 'RESOLUTION_FORBIDDEN', 'proposedResolution is not allowed');
  }
  if (!SPEC_SET.has(body.proposedResolution)) {
    throw validation('proposedResolution is not a specs/07 resolution');
  }
  const proposedResolution = body.proposedResolution as SpecResolution;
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
    throw new ApiError(409, 'SECONDARY_REVIEW_NOT_APPLICABLE', 'Secondary review does not apply to this exception type');
  }

  const createdAt = new Date().toISOString();
  const proposalId = randomUUID();
  const auditId = randomUUID();
  const nextVersion = expectedVersion + 1;
  const beforeStatus = String(existing.state);
  const sessionId = sessionIdOrNull(existing.session_id);
  let supersedesProposalId: string | null = null;
  let revision = 1;
  let evidenceRevision = '';
  let digest = '';

  await db.transaction(async () => {
    // P2-056 (NEW-2): the authoritative version check runs inside the write transaction against a
    // re-read case, so a write that lands after the pre-check is refused instead of absorbed.
    const caseNow = await loadCase(db, actor.schoolId, exceptionId);
    if (!caseNow) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
    if (String(caseNow.state) === 'resolved') {
      throw new ApiError(409, 'ALREADY_RESOLVED', 'Exception is already resolved');
    }
    if (Number(caseNow.version) !== expectedVersion) {
      throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${caseNow.version}`);
    }
    // P2-061 (NEW-4/NEW-6): compare-and-swap the case version FIRST and require exactly one row
    // (P2-058 D-1 pattern). On Postgres this takes the row lock before any dependent read or write,
    // so a concurrent write at the same version blocks, then sees 0 rows and gets 409 here instead
    // of passing a version read-back or colliding on the proposal revision index. The throw rolls
    // back the whole transaction: no proposal/approval row, no audit, no outbox.
    const casRun = await db.run(
      `UPDATE exception_case SET version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND state <> 'resolved'`,
      [nextVersion, exceptionId, actor.schoolId, expectedVersion],
    );
    if (casRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before proposal');
    }
    const prior = await currentProposal(db, actor.schoolId, exceptionId);
    supersedesProposalId = prior ? String(prior.id) : null;
    const max = await db.get<{ m: number | null }>(
      `SELECT MAX(revision) AS m FROM exception_resolution_proposal WHERE exception_id = ? AND school_id = ?`,
      [exceptionId, actor.schoolId],
    );
    revision = Number(max?.m ?? 0) + 1;
    evidenceRevision = serverEvidenceRevision(revision, evidenceIds);
    digest = proposalDigestFor(exceptionId, {
      id: proposalId,
      proposer_user_id: actor.actorId,
      proposed_resolution: proposedResolution,
      revision,
      evidence_revision: evidenceRevision,
    });
    await db.run(
      `UPDATE exception_resolution_proposal SET superseded_at = ?
       WHERE exception_id = ? AND school_id = ? AND superseded_at IS NULL`,
      [createdAt, exceptionId, actor.schoolId],
    );
    await db.run(
      `UPDATE exception_secondary_approval SET valid = 0, invalidated_at = ?
       WHERE exception_id = ? AND school_id = ? AND valid = 1`,
      [createdAt, exceptionId, actor.schoolId],
    );
    await db.run(
      `INSERT INTO exception_resolution_proposal
        (id, tenant_id, school_id, exception_id, proposer_user_id, proposed_resolution, evidence_ids_json,
         revision, evidence_revision, proposal_digest, created_at, audit_id)
       VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`,
      [
        proposalId,
        actor.tenantId,
        actor.schoolId,
        exceptionId,
        actor.actorId,
        proposedResolution,
        revision,
        evidenceRevision,
        digest,
        createdAt,
        auditId,
      ],
    );
    const updated = await db.get<{ version: number; state: string }>(
      `SELECT version, state FROM exception_case WHERE id = ? AND school_id = ?`,
      [exceptionId, actor.schoolId],
    );
    if (!updated || Number(updated.version) !== nextVersion || String(updated.state) !== beforeStatus) {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before proposal');
    }
    await db.run(
      `INSERT INTO audit_event
        (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason,
         state_version, outcome, before_state, after_state, session_id, recorded_at)
       VALUES (?, ?, ?, ?, 'exception_resolution_proposal', 'exception_case', ?, ?, ?, 'success', ?, ?, ?, ?)`,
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
        sessionId,
        createdAt,
      ],
    );
  });

  return {
    proposal: {
      proposalId,
      exceptionId,
      proposerUserId: actor.actorId,
      proposedResolution,
      revision,
      evidenceRevision,
      proposalDigest: digest,
      supersedesProposalId,
      createdAt,
      authorizesResolution: false,
    },
    audit: {
      auditId,
      actorId: actor.actorId,
      occurredAt: createdAt,
      action: 'exception_resolution_proposal',
      entityType: 'exception_case',
      entityId: exceptionId,
      reason: proposedResolution,
      outcome: 'success',
      beforeState: beforeStatus,
      afterState: beforeStatus,
    },
  };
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
    proposalId: string;
    proposalRevision: number;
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
  for (const key of Object.keys(body)) {
    if (/break.?glass|override|emergency/i.test(key)) {
      throw new ApiError(422, 'BREAK_GLASS_FORBIDDEN', 'break-glass is not accepted');
    }
  }
  // P2-042d B1: the approver approves a stored proposal by id. The approver must not author
  // or edit the proposal, and a client-supplied evidence revision is never trusted.
  for (const key of SERVER_OWNED_PROPOSAL_FIELDS) {
    if (key in body) {
      throw new ApiError(
        422,
        key === 'evidenceRevision' ? 'EVIDENCE_REVISION_SERVER_OWNED' : 'PROPOSAL_SERVER_OWNED',
        `${key} is server-owned; approve a stored proposal by proposalId`,
      );
    }
  }
  rejectUnknownKeys(body, SECONDARY_KEYS);
  if (body.expectedVersion === undefined || body.expectedVersion === null) {
    throw new ApiError(409, 'VERSION_REQUIRED', 'expectedVersion is required');
  }
  if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    throw validation('expectedVersion must be an integer >= 1');
  }
  const expectedVersion = body.expectedVersion;
  if (typeof body.proposalId !== 'string' || !isUuid(body.proposalId)) {
    throw validation('proposalId (uuid) is required');
  }
  const proposalId = body.proposalId;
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
  const proposal = await db.get<ProposalRow>(
    `SELECT id, exception_id, proposer_user_id, proposed_resolution, evidence_ids_json, revision,
            evidence_revision, proposal_digest, created_at, superseded_at
     FROM exception_resolution_proposal WHERE id = ? AND exception_id = ? AND school_id = ?`,
    [proposalId, exceptionId, actor.schoolId],
  );
  if (!proposal) throw new ApiError(404, 'PROPOSAL_NOT_FOUND', 'No stored proposal with this id on this exception');
  if (proposal.superseded_at != null) {
    throw new ApiError(409, 'PROPOSAL_SUPERSEDED', 'This proposal was superseded by a newer revision');
  }
  if (proposalDigestFor(exceptionId, proposal) !== String(proposal.proposal_digest)) {
    throw new ApiError(409, 'SECONDARY_APPROVAL_INVALID', 'Stored proposal digest does not match its contents');
  }
  const proposerUserId = String(proposal.proposer_user_id);
  // Separation (obs a) and ordering (obs c): a conflicted caller gets 403 before any 409.
  const conflicted = await separationIds(db, actor.schoolId, existing, proposal);
  if (conflicted.has(actor.actorId)) throwSelfApproval(actor, existing, proposerUserId);
  const eligible = await eligibleReviewerIds(db, actor);
  if (!eligible.includes(actor.actorId)) {
    throw new ApiError(403, 'ROLE_DENIED', 'Reviewer must currently hold exception_operator or school_admin');
  }
  if (eligible.filter((id) => !conflicted.has(id)).length === 0) {
    throw new ApiError(409, 'NO_ELIGIBLE_REVIEWER', 'No independent reviewer currently holds exception_operator or school_admin');
  }
  const reviewerRole: 'exception_operator' | 'school_admin' = actor.roles.includes('exception_operator')
    ? 'exception_operator'
    : 'school_admin';
  const proposedResolution = String(proposal.proposed_resolution) as SpecResolution;
  const evidenceRevision = String(proposal.evidence_revision);
  const digest = String(proposal.proposal_digest);
  const proposalRevision = Number(proposal.revision);
  const nextVersion = expectedVersion + 1;
  const approvedAt = new Date().toISOString();
  const auditId = randomUUID();
  const approvalId = randomUUID();
  const beforeStatus = String(existing.state);
  const sessionId = sessionIdOrNull(existing.session_id);
  const restrictionBefore = existing.restriction_detail == null ? null : String(existing.restriction_detail);

  await db.transaction(async () => {
    const still = await currentProposal(db, actor.schoolId, exceptionId);
    if (!still || String(still.id) !== proposalId || Number(still.revision) !== proposalRevision) {
      throw new ApiError(409, 'PROPOSAL_SUPERSEDED', 'This proposal was superseded by a newer revision');
    }
    // P2-048d (NEW-1): re-check separation inside the write transaction against a re-read case and
    // the owner-assignment history, so an ownership change cannot land between check and write.
    const caseNow = await loadCase(db, actor.schoolId, exceptionId);
    if (!caseNow) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
    if ((await separationIds(db, actor.schoolId, caseNow, still)).has(actor.actorId)) {
      throwSelfApproval(actor, caseNow, proposerUserId);
    }
    // P2-056 (NEW-2): authoritative in-transaction version check (after separation, so a caller who
    // became conflicted still gets 403 first, matching the pre-check ordering).
    if (String(caseNow.state) === 'resolved') {
      throw new ApiError(409, 'ALREADY_RESOLVED', 'Exception is already resolved');
    }
    // P2-050e: re-check reviewer eligibility inside the write transaction (same order as the
    // pre-check: separation 403, then ROLE_DENIED, then NO_ELIGIBLE_REVIEWER; then version), so a
    // deactivation (app_user or membership) between check and write still refuses the approval.
    const eligibleNow = await eligibleReviewerIds(db, actor);
    if (!eligibleNow.includes(actor.actorId)) {
      throw new ApiError(403, 'ROLE_DENIED', 'Reviewer must currently hold exception_operator or school_admin');
    }
    const conflictedNow = await separationIds(db, actor.schoolId, caseNow, still);
    if (eligibleNow.filter((id) => !conflictedNow.has(id)).length === 0) {
      throw new ApiError(409, 'NO_ELIGIBLE_REVIEWER', 'No independent reviewer currently holds exception_operator or school_admin');
    }
    if (Number(caseNow.version) !== expectedVersion) {
      throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${caseNow.version}`);
    }
    // P2-061 (NEW-4/NEW-6): compare-and-swap the case version FIRST and require exactly one row
    // (P2-058 D-1 pattern). On Postgres this takes the row lock before any dependent read or write,
    // so a concurrent write at the same version blocks, then sees 0 rows and gets 409 here instead
    // of passing a version read-back or colliding on the proposal revision index. The throw rolls
    // back the whole transaction: no proposal/approval row, no audit, no outbox.
    const casRun = await db.run(
      `UPDATE exception_case SET version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND state <> 'resolved'`,
      [nextVersion, exceptionId, actor.schoolId, expectedVersion],
    );
    if (casRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before secondary approval');
    }
    await db.run(
      `UPDATE exception_secondary_approval SET valid = 0, invalidated_at = ?
       WHERE exception_id = ? AND school_id = ? AND valid = 1 AND (proposal_id IS NULL OR proposal_id <> ?)`,
      [approvedAt, exceptionId, actor.schoolId, proposalId],
    );
    await db.run(
      `INSERT INTO exception_secondary_approval
        (id, tenant_id, school_id, exception_id, reviewer_user_id, reviewer_role, proposer_user_id,
         proposed_resolution, evidence_revision, proposal_digest, valid, approved_at, audit_id,
         proposal_id, proposal_revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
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
        proposalId,
        proposalRevision,
      ],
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
        sessionId,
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
      proposalId,
      proposalRevision,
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

/** P2-048a ExceptionOwnerAssignment (additionalProperties: false). */
export interface ExceptionOwnerAssignmentDto {
  previousOwnerUserId: string | null;
  newOwnerUserId: string;
  actorId: string;
  assignedAt: string;
  reason: string;
  /** Ownership is accountability only. */
  grantsRoles: false;
  grantsReleaseAuthority: false;
  permitsSelfSecondaryApproval: false;
}

/**
 * P2-059a/c (RG-016): assign or reassign the case owner.
 * POST /v1/exceptions/:id/owner (assignExceptionOwner).
 *
 * - Caller: school_admin or exception_operator (403 ROLE_DENIED).
 * - New owner: active school_admin or exception_operator at this school (422 OWNER_NOT_ELIGIBLE).
 * - Order after version check: ALREADY_RESOLVED, SESSION_CLOSED, OWNER_NOT_ELIGIBLE, OWNER_UNCHANGED.
 * - Refusals write nothing. No notifications.
 * - P2-059c: ANY successful ownership change (including first assignment) invalidates still-valid
 *   secondary approvals (valid=false, invalidatedAt). Resolve then gets SECONDARY_APPROVAL_STALE.
 * - Ownership grants no roles / release authority / self-approval (P2-048d former-owner unchanged).
 */
export async function assignExceptionOwner(
  db: DbClient,
  actor: ActorContext,
  exceptionId: string,
  raw: unknown,
): Promise<{ exception: ExceptionCaseDto; audit: ServerAuditDto; assignment: ExceptionOwnerAssignmentDto }> {
  if (!actor.roles.includes('exception_operator') && !actor.roles.includes('school_admin')) {
    throw new ApiError(403, 'ROLE_DENIED', 'Only school_admin or exception_operator may assign an exception owner');
  }
  const body = asObject(raw, 'owner assignment');
  rejectUnknownKeys(body, OWNER_KEYS);
  if (body.expectedVersion === undefined || body.expectedVersion === null) {
    throw new ApiError(409, 'VERSION_REQUIRED', 'expectedVersion is required');
  }
  if (typeof body.expectedVersion !== 'number' || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    throw validation('expectedVersion must be an integer >= 1');
  }
  const expectedVersion = body.expectedVersion;
  if (typeof body.ownerUserId !== 'string' || !isUuid(body.ownerUserId)) {
    throw validation('ownerUserId (uuid) is required');
  }
  const ownerUserId = body.ownerUserId;
  const reason = requireReason(body.reason);

  const existing = await loadCase(db, actor.schoolId, exceptionId);
  if (!existing || String(existing.tenant_id) !== actor.tenantId) {
    throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  }
  if (Number(existing.version) !== expectedVersion) {
    throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${existing.version}`);
  }

  const assertOwnerRouteGates = async (row: CaseRow) => {
    if (String(row.state) === 'resolved') {
      throw new ApiError(409, 'ALREADY_RESOLVED', 'Exception is already resolved');
    }
    if (row.session_id != null && String(row.session_id) !== '') {
      const session = await db.get<{ status: string }>(
        `SELECT status FROM dismissal_session WHERE id = ? AND school_id = ?`,
        [String(row.session_id), actor.schoolId],
      );
      if (session && String(session.status) === 'closed') {
        throw new ApiError(409, 'SESSION_CLOSED', 'Cannot assign an owner while the case session is closed');
      }
    }
    if (!(await isEligibleOwner(db, actor, ownerUserId))) {
      throw new ApiError(
        422,
        'OWNER_NOT_ELIGIBLE',
        'ownerUserId must hold school_admin or exception_operator through an active membership at this school',
      );
    }
    const previous = row.owner_user_id == null ? null : String(row.owner_user_id);
    if (previous === ownerUserId) {
      throw new ApiError(409, 'OWNER_UNCHANGED', 'ownerUserId is already the case owner');
    }
  };
  await assertOwnerRouteGates(existing);

  const assignedAt = new Date().toISOString();
  const auditId = randomUUID();
  const nextVersion = expectedVersion + 1;
  const actorRole: 'exception_operator' | 'school_admin' = actor.roles.includes('exception_operator')
    ? 'exception_operator'
    : 'school_admin';
  let previousOwnerUserId: string | null = null;

  await db.transaction(async () => {
    const current = await loadCase(db, actor.schoolId, exceptionId);
    if (!current || String(current.tenant_id) !== actor.tenantId) {
      throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
    }
    if (Number(current.version) !== expectedVersion) {
      throw new ApiError(409, 'STALE_VERSION', `expectedVersion ${expectedVersion} does not match version ${current.version}`);
    }
    await assertOwnerRouteGates(current);
    previousOwnerUserId = current.owner_user_id == null ? null : String(current.owner_user_id);
    const restrictionBefore = current.restriction_detail == null ? null : String(current.restriction_detail);
    // P2-061 (NEW-4): row-count guard (P2-058 D-1 pattern); 0 rows → 409 and full rollback.
    const ownerRun = await db.run(
      `UPDATE exception_case SET owner_user_id = ?, version = ?
       WHERE id = ? AND school_id = ? AND tenant_id = ? AND version = ?`,
      [ownerUserId, nextVersion, exceptionId, actor.schoolId, actor.tenantId, expectedVersion],
    );
    if (ownerRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before owner assignment');
    }
    const updated = await db.get<{ version: number; owner_user_id: string | null; restriction_detail: string | null }>(
      `SELECT version, owner_user_id, restriction_detail FROM exception_case WHERE id = ? AND school_id = ?`,
      [exceptionId, actor.schoolId],
    );
    if (!updated || Number(updated.version) !== nextVersion || String(updated.owner_user_id) !== ownerUserId) {
      throw new ApiError(409, 'STALE_VERSION', 'Exception version changed before owner assignment');
    }
    const restrictionAfter = updated.restriction_detail == null ? null : String(updated.restriction_detail);
    if (restrictionAfter !== restrictionBefore) {
      throw new ApiError(500, 'INTERNAL', 'Owner assignment changed restriction_detail');
    }
    // P2-059c: any ownership change invalidates still-valid secondary approvals.
    await db.run(
      `UPDATE exception_secondary_approval SET valid = 0, invalidated_at = ?
       WHERE exception_id = ? AND school_id = ? AND valid = 1`,
      [assignedAt, exceptionId, actor.schoolId],
    );
    const sessionId = sessionIdOrNull(current.session_id);
    await db.run(
      `INSERT INTO audit_event
        (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason,
         state_version, outcome, before_state, after_state, session_id, recorded_at)
       VALUES (?, ?, ?, ?, 'exception_owner_assign', 'exception_case', ?, ?, ?, 'success', ?, ?, ?, ?)`,
      [
        auditId,
        actor.tenantId,
        actor.schoolId,
        actor.actorId,
        exceptionId,
        reason,
        nextVersion,
        previousOwnerUserId,
        ownerUserId,
        sessionId,
        assignedAt,
      ],
    );
    await insertOutbox(db, {
      eventId: randomUUID(),
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      sessionId,
      aggregateId: exceptionId,
      aggregateVersion: nextVersion,
      eventType: 'exception.owner_assigned',
      payload: {
        exceptionId,
        schoolId: actor.schoolId,
        sessionId,
        previousOwnerUserId,
        newOwnerUserId: ownerUserId,
        actorId: actor.actorId,
        actorRole,
        reason,
        assignedAt,
        grantsRoles: false,
        grantsReleaseAuthority: false,
        permitsSelfSecondaryApproval: false,
      },
    });
  });

  const row = await loadCase(db, actor.schoolId, exceptionId);
  if (!row) throw new ApiError(500, 'INTERNAL', 'Exception missing after owner assignment');
  return {
    exception: toCaseDto(row, actor),
    audit: {
      auditId,
      actorId: actor.actorId,
      occurredAt: assignedAt,
      action: 'exception_owner_assign',
      entityType: 'exception_case',
      entityId: exceptionId,
      reason,
      outcome: 'success',
      beforeState: previousOwnerUserId,
      afterState: ownerUserId,
    },
    assignment: {
      previousOwnerUserId,
      newOwnerUserId: ownerUserId,
      actorId: actor.actorId,
      assignedAt,
      reason,
      grantsRoles: false,
      grantsReleaseAuthority: false,
      permitsSelfSecondaryApproval: false,
    },
  };
}

/**
 * P2-048f / P2-059a/c: GET /v1/exceptions/:id/eligible-owners.
 * Same eligibility function as the owner route (school_admin | exception_operator).
 * P2-059c: resolved cases and closed sessions return 200 with an empty list (not 409).
 * Reopened is not closed; a case with no session is never session-closed.
 */
export async function listEligibleExceptionOwners(
  db: DbClient,
  actor: ActorContext,
  exceptionId: string,
): Promise<{ eligibleOwners: EligibleOwnerDto[] }> {
  if (!actor.roles.includes('exception_operator') && !actor.roles.includes('school_admin')) {
    throw new ApiError(403, 'ROLE_DENIED', 'Only school_admin or exception_operator may list eligible exception owners');
  }
  const existing = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(exceptionId)
    ? await loadCase(db, actor.schoolId, exceptionId)
    : undefined;
  if (!existing || String(existing.tenant_id) !== actor.tenantId) {
    throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  }
  if (String(existing.state) === 'resolved') {
    return { eligibleOwners: [] };
  }
  if (existing.session_id != null && String(existing.session_id) !== '') {
    const session = await db.get<{ status: string }>(
      `SELECT status FROM dismissal_session WHERE id = ? AND school_id = ?`,
      [String(existing.session_id), actor.schoolId],
    );
    if (session && String(session.status) === 'closed') {
      return { eligibleOwners: [] };
    }
  }
  return { eligibleOwners: await eligibleOwnersAtSchool(db, actor) };
}

export async function getExceptionSecondaryReview(db: DbClient, actor: ActorContext, exceptionId: string) {
  const existing = await loadCase(db, actor.schoolId, exceptionId);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Exception not found');
  const proposals = await db.all<ProposalRow>(
    `SELECT id, exception_id, proposer_user_id, proposed_resolution, evidence_ids_json, revision,
            evidence_revision, proposal_digest, created_at, superseded_at
     FROM exception_resolution_proposal WHERE exception_id = ? AND school_id = ? ORDER BY revision`,
    [exceptionId, actor.schoolId],
  );
  const current = proposals.find((p) => p.superseded_at == null) ?? null;
  const approvals = await db.all<{
    id: string;
    reviewer_user_id: string;
    reviewer_role: string;
    proposal_id: string | null;
    proposal_revision: number | null;
    evidence_revision: string;
    proposal_digest: string;
    valid: number | boolean;
    approved_at: unknown;
    invalidated_at: unknown;
  }>(
    `SELECT id, reviewer_user_id, reviewer_role, proposal_id, proposal_revision, evidence_revision, proposal_digest,
            valid, approved_at, invalidated_at
     FROM exception_secondary_approval WHERE exception_id = ? AND school_id = ? ORDER BY approved_at, id`,
    [exceptionId, actor.schoolId],
  );
  const eligible = await eligibleReviewerIds(db, actor);
  const conflicted = current ? await separationIds(db, actor.schoolId, existing, current) : new Set<string>();
  const approvalDtos = approvals.map((a) => {
    const boundToCurrentRevision =
      current != null &&
      a.proposal_id != null &&
      String(a.proposal_id) === String(current.id) &&
      Number(a.proposal_revision) === Number(current.revision) &&
      String(a.proposal_digest) === String(current.proposal_digest);
    const valid = flag(a.valid) && boundToCurrentRevision;
    return {
      approvalId: String(a.id),
      reviewerUserId: String(a.reviewer_user_id),
      reviewerRole: String(a.reviewer_role),
      proposalId: a.proposal_id == null ? null : String(a.proposal_id),
      proposalRevision: a.proposal_revision == null ? null : Number(a.proposal_revision),
      evidenceRevision: String(a.evidence_revision),
      approvedAt: iso(a.approved_at),
      boundToCurrentRevision,
      valid,
      invalidatedAt: iso(a.invalidated_at),
      reviewerStillEligible: eligible.includes(String(a.reviewer_user_id)) && !conflicted.has(String(a.reviewer_user_id)),
    };
  });
  return {
    exceptionId: String(existing.id),
    exceptionType: String(existing.exception_type),
    secondaryReviewerRequired: flag(existing.secondary_reviewer_required),
    caseVersion: Number(existing.version),
    currentProposal: current
      ? {
          proposalId: String(current.id),
          proposedResolution: String(current.proposed_resolution),
          proposerUserId: String(current.proposer_user_id),
          revision: Number(current.revision),
          evidenceRevision: String(current.evidence_revision),
          proposalDigest: String(current.proposal_digest),
          createdAt: iso(current.created_at),
        }
      : null,
    proposalHistory: proposals.map((p) => ({
      proposalId: String(p.id),
      proposedResolution: String(p.proposed_resolution),
      proposerUserId: String(p.proposer_user_id),
      revision: Number(p.revision),
      evidenceRevision: String(p.evidence_revision),
      createdAt: iso(p.created_at),
      supersededAt: iso(p.superseded_at),
    })),
    approvals: approvalDtos,
    approvedForCurrentRevision: approvalDtos.some((a) => a.valid && a.reviewerStillEligible),
    authorizesResolution: false as const,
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
    // P2-061: row-count guard (P2-058 D-1 pattern); 0 rows → 409 and full rollback.
    const membershipRun = await db.run(
      `UPDATE membership SET roles_json = ?, version = ?
       WHERE id = ? AND school_id = ? AND version = ? AND deactivated_at IS NULL`,
      [JSON.stringify(nextRoles), nextVersion, existing.id, actor.schoolId, expectedVersion],
    );
    if (membershipRun.changes !== 1) {
      throw new ApiError(409, 'STALE_VERSION', 'Membership version changed before update');
    }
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
    sessionId: string | null;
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
