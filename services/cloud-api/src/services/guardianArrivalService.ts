/**
 * P2-077 — guardian arrival (RG-016 Option A, ADR-012, contract P2-076):
 * POST /v1/visits/{visitId}/guardian-arrival (confirmGuardianArrival).
 *
 * A pickup_staff / enhanced_verifier at the visit's school confirms a linked guardian is present
 * for one student on one visit. Writes one guardian visit_party row (delegation_id NULL) stamped
 * with actor, actor_role, source='checkpoint_confirm' and time, plus one audit row, in one
 * transaction. The row is ONLY the Enhanced family-match (c1) input. It grants no pickup authority,
 * reserves/commits nothing, confirms no handoff, clears or bypasses no hold, authorizes no exit,
 * marks nobody collected. No GPS/geofence/hardware. No QR bypass (delegates stay QR-validate only).
 * The QR-validate overwrite of a guardian row (recordDelegateVisitParty) is NOT changed (Q3 open).
 *
 * Contract check order: role → school → visit/session → student link → disassociation →
 * guardian link → restriction → existing row. Nothing is written on any error.
 */
import { randomUUID } from 'node:crypto';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { isActiveInterval } from './guardianService.js';
import { assertVisitStudentLink } from './authorizationProtocolService.js';
import { assertVisitNotDisassociated } from './visitService.js';

const UUID_TEXT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BODY_KEYS = new Set(['studentId', 'guardianUserId']);
const TERMINAL_VISIT_STATES = new Set(['exited', 'cancelled', 'pickup_resolved']);
/** Same set as QR_VALIDATE_ROLES; preference order when a multi-role actor holds both. */
export const GUARDIAN_ARRIVAL_ROLES = ['pickup_staff', 'enhanced_verifier'] as const;
type ArrivalRole = (typeof GUARDIAN_ARRIVAL_ROLES)[number];

type PartyRow = {
  id: string;
  visit_id: string;
  student_id: string;
  guardian_user_id: string | null;
  delegation_id: string | null;
  recorded_at: unknown;
  actor_id: string;
  actor_role: string | null;
  source: string | null;
};

export type GuardianArrivalResponse = {
  visitParty: {
    id: string;
    visitId: string;
    studentId: string;
    guardianUserId: string;
    delegationId: null;
    recordedAt: string;
    actorId: string;
    actorRole: ArrivalRole;
    source?: 'checkpoint_confirm';
  };
  created: boolean;
  grantsPickupAuthority: false;
  confirmsHandoff: false;
  clearsHolds: false;
  authorizesExit: false;
  marksCollected: false;
};

function validation(message: string): never {
  throw new ApiError(422, 'VALIDATION', message);
}
function crossSchool(): never {
  throw new ApiError(403, 'CROSS_SCHOOL_DENIED', 'Not available at this school');
}
function pickupRestricted(): never {
  // E1: generic message only; never restriction_ref / restrictionDetail / custody text.
  throw new ApiError(409, 'PICKUP_RESTRICTED', 'Pickup is restricted for this guardian; see the office');
}
function partyConflict(): never {
  throw new ApiError(409, 'VISIT_PARTY_CONFLICT', 'A different party is already recorded for this student on this visit');
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function toResponse(row: PartyRow, created: boolean, fallbackRole: ArrivalRole): GuardianArrivalResponse {
  const role = (GUARDIAN_ARRIVAL_ROLES as readonly string[]).includes(String(row.actor_role))
    ? (String(row.actor_role) as ArrivalRole)
    : fallbackRole;
  const visitParty: GuardianArrivalResponse['visitParty'] = {
    id: String(row.id),
    visitId: String(row.visit_id),
    studentId: String(row.student_id),
    guardianUserId: String(row.guardian_user_id),
    delegationId: null,
    recordedAt: iso(row.recorded_at),
    actorId: String(row.actor_id),
    actorRole: role,
  };
  if (row.source === 'checkpoint_confirm') visitParty.source = 'checkpoint_confirm';
  return {
    visitParty,
    created,
    grantsPickupAuthority: false,
    confirmsHandoff: false,
    clearsHolds: false,
    authorizesExit: false,
    marksCollected: false,
  };
}

function parseBody(raw: unknown): { studentId: string; guardianUserId: string } {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) validation('body must be an object');
  const body = raw as Record<string, unknown>;
  const extra = Object.keys(body).filter((k) => !BODY_KEYS.has(k));
  if (extra.length) validation(`unknown field(s): ${extra.join(', ')}`);
  if (typeof body.studentId !== 'string' || !UUID_TEXT_RE.test(body.studentId)) validation('studentId must be a uuid');
  if (typeof body.guardianUserId !== 'string' || !UUID_TEXT_RE.test(body.guardianUserId)) {
    validation('guardianUserId must be a uuid');
  }
  return { studentId: body.studentId, guardianUserId: body.guardianUserId };
}

function arrivalRole(actor: ActorContext): ArrivalRole {
  const have = new Set(actor.roles.map(String));
  for (const r of GUARDIAN_ARRIVAL_ROLES) if (have.has(r)) return r;
  throw new ApiError(
    403,
    'ROLE_DENIED',
    `Actor roles [${actor.roles.join(', ') || 'none'}] lack required role(s): ${GUARDIAN_ARRIVAL_ROLES.join(' | ')}`,
  );
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return e?.code === '23505' || /UNIQUE constraint failed/i.test(String(e?.message ?? ''));
}

async function loadParty(db: DbClient, visitId: string, studentId: string): Promise<PartyRow | undefined> {
  return db.get<PartyRow>(
    `SELECT id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id, actor_role, source
     FROM visit_party WHERE visit_id = ? AND student_id = ?`,
    [visitId, studentId],
  );
}

/** Existing row for (visit, student): same guardian → idempotent 200; anything else → 409. */
function resolveExisting(existing: PartyRow, guardianUserId: string, role: ArrivalRole): GuardianArrivalResponse {
  if (existing.delegation_id == null && existing.guardian_user_id != null && String(existing.guardian_user_id) === guardianUserId) {
    return toResponse(existing, false, role);
  }
  partyConflict();
}

export async function confirmGuardianArrival(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  raw: unknown,
): Promise<GuardianArrivalResponse> {
  // 1) role
  const role = arrivalRole(actor);
  const { studentId, guardianUserId } = parseBody(raw);

  // 2)–5) school (visit, student) → visit/session → student link → disassociation (shared with GET)
  const visit = await assertArrivalContext(db, actor, visitId, studentId, async () => {
    // 2b) guardian at another school (still the school step; no detail leaked)
    const guardianSchools = await db.all<{ school_id: string }>(
      `SELECT DISTINCT school_id FROM guardian_student_relationship WHERE guardian_user_id = ?`,
      [guardianUserId],
    );
    if (guardianSchools.length > 0 && !guardianSchools.some((g) => String(g.school_id) === actor.schoolId)) crossSchool();
  });

  // 6)–7) guardian link + restriction (shared predicate with GET)
  const now = new Date();
  const eligibility = await guardianEligibility(db, actor.schoolId, guardianUserId, studentId, now);
  if (eligibility === 'ineligible') {
    throw new ApiError(409, 'VISIT_MISMATCH', 'Guardian has no active relationship to the student');
  }
  if (eligibility === 'restricted') pickupRestricted();

  // 8) existing row
  const existing = await loadParty(db, visitId, studentId);
  if (existing) return resolveExisting(existing, guardianUserId, role);

  const id = randomUUID();
  const recordedAt = now.toISOString();
  const auditId = randomUUID();
  try {
    await db.transaction(async () => {
      // Re-check inside the transaction (a racing writer may have recorded a party).
      const inTx = await loadParty(db, visitId, studentId);
      if (inTx) {
        resolveExisting(inTx, guardianUserId, role); // throws 409 on conflict
        throw new IdempotentHit(inTx);
      }
      await db.run(
        `INSERT INTO visit_party
          (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id, actor_role, source)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'checkpoint_confirm')`,
        [id, actor.tenantId, actor.schoolId, visitId, studentId, guardianUserId, recordedAt, actor.actorId, role],
      );
      await db.run(
        `INSERT INTO audit_event
          (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, outcome, state_version,
           before_state, after_state, session_id, recorded_at)
         VALUES (?, ?, ?, ?, 'guardian_arrival_confirm', 'visit_party', ?, ?, 'success', 1, NULL, ?, ?, ?)`,
        [
          auditId,
          actor.tenantId,
          actor.schoolId,
          actor.actorId,
          id,
          `actor_role=${role}`,
          JSON.stringify({ visitId, studentId, guardianUserId, actorRole: role, source: 'checkpoint_confirm' }),
          String(visit.session_id),
          recordedAt,
        ],
      );
    });
  } catch (err) {
    if (err instanceof IdempotentHit) return toResponse(err.row, false, role);
    if (isUniqueViolation(err)) {
      // Lost a race on visit_party (visit_id, student_id): the whole tx rolled back.
      const winner = await loadParty(db, visitId, studentId);
      if (winner) return resolveExisting(winner, guardianUserId, role);
    }
    throw err;
  }
  const written = await loadParty(db, visitId, studentId);
  return toResponse(written!, true, role);
}

/**
 * Shared by POST guardian-arrival and GET .../guardians (P2-077b): school (visit, student) →
 * visit/session → student link → disassociation. Returns the visit row. Read-only.
 */
export async function assertArrivalContext(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  studentId: string,
  /** POST only: extra school-step check (guardian at another school) before visit/session. */
  afterSchool?: () => Promise<void>,
): Promise<{ id: string; school_id: string; session_id: string; state: string }> {
  if (!UUID_TEXT_RE.test(visitId)) throw new ApiError(404, 'NOT_FOUND', 'Visit not found');
  const visit = await db.get<{ id: string; school_id: string; session_id: string; state: string }>(
    `SELECT id, school_id, session_id, state FROM vehicle_visit WHERE id = ?`,
    [visitId],
  );
  if (!visit) throw new ApiError(404, 'NOT_FOUND', 'Visit not found');
  if (String(visit.school_id) !== actor.schoolId) crossSchool();
  if (!UUID_TEXT_RE.test(studentId)) throw new ApiError(404, 'NOT_FOUND', 'Student not found');
  const student = await db.get<{ id: string; school_id: string }>(`SELECT id, school_id FROM student WHERE id = ?`, [studentId]);
  if (!student) throw new ApiError(404, 'NOT_FOUND', 'Student not found');
  if (String(student.school_id) !== actor.schoolId) crossSchool();
  if (afterSchool) await afterSchool();
  const session = await db.get<{ status: string }>(
    `SELECT status FROM dismissal_session WHERE id = ? AND school_id = ?`,
    [String(visit.session_id), actor.schoolId],
  );
  if (!session) throw new ApiError(404, 'NOT_FOUND', 'Visit not found');
  if (String(session.status) === 'closed') throw new ApiError(409, 'SESSION_CLOSED', 'Session is closed');
  if (TERMINAL_VISIT_STATES.has(String(visit.state))) {
    throw new ApiError(409, 'INVALID_TRANSITION', `Visit is ${String(visit.state)}`);
  }
  await assertVisitStudentLink(db, actor.schoolId, String(visit.session_id), visitId, studentId);
  await assertVisitNotDisassociated(db, actor.schoolId, visitId);
  return visit;
}

export type GuardianEligibility = 'ineligible' | 'restricted' | 'eligible';

/** Active relationships (same interval predicate as guardianActiveForStudent) at this school. */
async function activeRelationships(
  db: DbClient,
  schoolId: string,
  studentId: string,
  now: Date,
  guardianUserId?: string,
): Promise<Array<{ guardian_user_id: string; restriction_ref: string | null }>> {
  const rows = await db.all<{ guardian_user_id: string; effective_from: unknown; effective_to: unknown; restriction_ref: string | null }>(
    `SELECT guardian_user_id, effective_from, effective_to, restriction_ref FROM guardian_student_relationship
     WHERE school_id = ? AND student_id = ?${guardianUserId ? ' AND guardian_user_id = ?' : ''}`,
    guardianUserId ? [schoolId, studentId, guardianUserId] : [schoolId, studentId],
  );
  return rows.filter((r) => isActiveInterval(r.effective_from, r.effective_to, now));
}

/**
 * Restriction predicate (Q2 open): a non-empty restriction_ref on any active relationship.
 * There is no pickup-permission value in the synthetic data model, so permissions are not used.
 */
function isRestrictedRef(ref: string | null): boolean {
  return ref != null && String(ref).trim() !== '';
}

/** THE eligibility + restriction helper for both POST and GET (they cannot disagree). */
export async function guardianEligibility(
  db: DbClient,
  schoolId: string,
  guardianUserId: string,
  studentId: string,
  now: Date,
): Promise<GuardianEligibility> {
  const active = await activeRelationships(db, schoolId, studentId, now, guardianUserId);
  if (active.length === 0) return 'ineligible';
  return active.some((r) => isRestrictedRef(r.restriction_ref)) ? 'restricted' : 'eligible';
}

export type VisitStudentGuardiansResponse = {
  visitId: string;
  studentId: string;
  partyRecorded: 'none' | 'guardian' | 'delegate';
  guardians: Array<{
    guardianUserId: string;
    displayName: string;
    restricted: boolean;
    confirmable: boolean;
    arrivalConfirmed: boolean;
    displayHint?: 'See office';
  }>;
};

/**
 * P2-077b — GET /v1/visits/{visitId}/students/{studentId}/guardians (listVisitStudentGuardians,
 * contract P2-076b). Read-only. Linked active guardians, display name only. Restricted rows are
 * opaque ("See office"); never restrictionDetail, never PICKUP_RESTRICTED on this GET.
 * confirmable = what the POST would accept right now: eligible (not restricted) AND (no party yet,
 * or this guardian already holds the guardian row → idempotent 200). Another party → POST would
 * return VISIT_PARTY_CONFLICT → confirmable false.
 */
export async function listVisitStudentGuardians(
  db: DbClient,
  actor: ActorContext,
  visitId: string,
  studentId: string,
): Promise<VisitStudentGuardiansResponse> {
  arrivalRole(actor);
  await assertArrivalContext(db, actor, visitId, studentId);
  const now = new Date();
  const party = await loadParty(db, visitId, studentId);
  const partyRecorded: VisitStudentGuardiansResponse['partyRecorded'] = !party
    ? 'none'
    : party.delegation_id != null
      ? 'delegate'
      : 'guardian';
  const ids = [...new Set((await activeRelationships(db, actor.schoolId, studentId, now)).map((r) => String(r.guardian_user_id)))];
  const guardians: VisitStudentGuardiansResponse['guardians'] = [];
  for (const id of ids) {
    const eligibility = await guardianEligibility(db, actor.schoolId, id, studentId, now);
    if (eligibility === 'ineligible') continue;
    const user = await db.get<{ display_name: string | null }>(`SELECT display_name FROM app_user WHERE id = ?`, [id]);
    const displayName = String(user?.display_name ?? '').trim() || 'Guardian';
    if (eligibility === 'restricted') {
      guardians.push({ guardianUserId: id, displayName, restricted: true, confirmable: false, arrivalConfirmed: false, displayHint: 'See office' });
      continue;
    }
    const holdsRow = partyRecorded === 'guardian' && String(party!.guardian_user_id) === id;
    guardians.push({
      guardianUserId: id,
      displayName,
      restricted: false,
      confirmable: partyRecorded === 'none' || holdsRow,
      arrivalConfirmed: holdsRow,
    });
  }
  guardians.sort((a, b) => a.displayName.localeCompare(b.displayName) || a.guardianUserId.localeCompare(b.guardianUserId));
  return { visitId, studentId, partyRecorded, guardians };
}

class IdempotentHit extends Error {
  constructor(readonly row: PartyRow) {
    super('idempotent');
  }
}
