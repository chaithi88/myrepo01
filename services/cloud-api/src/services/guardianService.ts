/**
 * Guardian relationships, school-issued invitations, Parent Today.
 * P2-002 base + P2-014 / SEC-012 isolation + SEC-013 invitation hardening.
 * Synthetic only. No G1. Verified phone ≠ guardianship.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { insertSuccessAuditEvent } from '../util/auditEvent.js';
import { assertRequestTextMaxLength } from '../util/textLimits.js';
import { sha256 } from '../util/hash.js';
import { isValidSchoolDate } from '../util/schoolDate.js';
import { isAtOrPast, isoTs, isoTsOrNull } from '../util/dbTime.js';

/** Default invitation accept-token TTL (7 days). Override via INVITATION_TTL_MS. */
const DEFAULT_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Minimum opaque accept-token length (entropy proxy; not a crypto proof). */
export const MIN_INVITE_ACCEPT_TOKEN_LEN = 28;

function permsCol(db: DbClient): string {
  return db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
}

function permVal(db: DbClient, perms: string[]): string | string[] {
  return db.driver === 'sqljs' ? JSON.stringify(perms) : perms;
}

export function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (raw == null) return [];
  const s = String(raw);
  try {
    const parsed = JSON.parse(s);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    /* fall through */
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    return s
      .slice(1, -1)
      .split(',')
      .map((x) => x.replace(/^"|"$/g, '').trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * P2-042 (P2-040 cancel defect): compare instants, not strings. node-postgres returns
 * TIMESTAMPTZ as a JS Date, and String(Date) ("Fri Oct 09 2026 ...") sorts after any ISO
 * string, which made a current relationship look future-dated on Postgres. Accepts Date
 * objects, ISO strings, and epoch ms. An unparseable bound fails closed (not active).
 */
export function toInstantMs(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  const ms = Date.parse(String(value));
  return Number.isNaN(ms) ? Number.NaN : ms;
}

export function isActiveInterval(from: unknown, to: unknown, now: unknown): boolean {
  const nowMs = toInstantMs(now);
  if (nowMs == null || Number.isNaN(nowMs)) return false;
  const fromMs = toInstantMs(from);
  if (fromMs != null && (Number.isNaN(fromMs) || fromMs > nowMs)) return false;
  const toMs = toInstantMs(to);
  if (toMs != null && (Number.isNaN(toMs) || toMs <= nowMs)) return false;
  return true;
}

function invitationTtlMs(): number {
  const raw = process.env.INVITATION_TTL_MS;
  if (!raw) return DEFAULT_INVITATION_TTL_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_INVITATION_TTL_MS;
}

/** High-entropy opaque invitation accept token (returned once; hash stored). */
export function mintInviteAcceptToken(): string {
  return `inv_${randomBytes(24).toString('base64url')}`;
}

export function assertInviteAcceptTokenOpaque(token: string): void {
  if (!token || token.length < MIN_INVITE_ACCEPT_TOKEN_LEN) {
    throw new ApiError(400, 'INVITE_TOKEN_INVALID', 'Invitation accept token entropy too low');
  }
  const lower = token.toLowerCase();
  for (const needle of ['dob=', 'studentname=', 'fullname=', 'student_id=', 'guardian_id=']) {
    if (lower.includes(needle)) {
      throw new ApiError(400, 'INVITE_TOKEN_INVALID', 'Invitation accept token must be opaque');
    }
  }
}

export type RelationshipRow = {
  id: string;
  schoolId: string;
  guardianUserId: string;
  studentId: string;
  studentDisplayName: string;
  source: string;
  permissions: string[];
  effectiveFrom: string;
  effectiveTo: string | null;
  restrictionRef: string | null;
  status: 'active' | 'pending-school-approval';
};

type RelRowDb = {
  id: string;
  school_id: string;
  guardian_user_id: string;
  student_id: string;
  display_name: string;
  source: string;
  permissions_json: string;
  effective_from: string;
  effective_to: string | null;
  restriction_ref: string | null;
};

function toGuardianRelationship(r: RelRowDb, permissions: string[]): RelationshipRow {
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    guardianUserId: String(r.guardian_user_id),
    studentId: String(r.student_id),
    studentDisplayName: String(r.display_name),
    source: String(r.source),
    permissions,
    effectiveFrom: String(r.effective_from),
    effectiveTo: r.effective_to == null ? null : String(r.effective_to),
    // P2-083 (RF-1): never return the raw restriction reference to the guardian. Only links that
    // pass guardianEligibility === 'eligible' are ever returned, so this is always null.
    restrictionRef: null,
    status: 'active',
  };
}

function latestFirst(a: RelRowDb, b: RelRowDb): number {
  return (toInstantMs(b.effective_from) ?? 0) - (toInstantMs(a.effective_from) ?? 0) || String(a.id).localeCompare(String(b.id));
}

/**
 * SEC-012 + P2-083 (RF-2/RF-3/N-2): the guardian's own active, UNRESTRICTED relationship to a student,
 * decided by the shared guardianEligibility helper over ALL rows (no single arbitrary row).
 * - ineligible (no active row) → 403 RELATIONSHIP_REQUIRED (P2-084b / P2-084a: the one guardian no-link
 *   code; RELATIONSHIP_DENIED is a deprecated contract alias and is no longer emitted).
 * - requirePermission missing on every active row → 403 PERMISSION_DENIED (checked before restriction).
 * - restricted (any active row has a non-empty restriction_ref):
 *     onRestricted 'pickup_restricted' → 409 PICKUP_RESTRICTED (generic, no detail) — write paths;
 *     onRestricted 'denied' (default, fail closed) → 403 RELATIONSHIP_REQUIRED, indistinguishable
 *     from "no relationship" — read paths (the link is also hidden from GET /v1/relationships).
 * Returns the most recent active row; permissions = union over the active (all unrestricted) rows.
 * Does not expand household / siblings.
 */
const UUID_TEXT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requireActiveRelationship(
  db: DbClient,
  actor: ActorContext,
  studentId: string,
  opts: { onRestricted?: 'pickup_restricted' | 'denied'; requirePermission?: string } = {},
): Promise<RelationshipRow> {
  // NF-19: existing 403 RELATIONSHIP_REQUIRED, before the uuid column read (pg/PGlite 500).
  if (typeof studentId !== 'string' || !UUID_TEXT_RE.test(studentId)) {
    throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'No active guardian-student relationship');
  }
  const now = new Date();
  const eligibility = await guardianEligibility(db, actor.schoolId, actor.actorId, studentId, now);
  const rows = eligibility !== 'ineligible'
    ? (await db.all<RelRowDb>(
        `SELECT r.id, r.school_id, r.guardian_user_id, r.student_id, s.display_name,
                r.source, r.permissions_json, r.effective_from, r.effective_to, r.restriction_ref
         FROM guardian_student_relationship r
         JOIN student s ON s.id = r.student_id
         WHERE r.school_id = ? AND r.guardian_user_id = ? AND r.student_id = ?`,
        [actor.schoolId, actor.actorId, studentId],
      )).filter((r) => isActiveInterval(r.effective_from, r.effective_to, now))
    : [];
  if (rows.length === 0) {
    throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'No active guardian-student relationship');
  }
  rows.sort(latestFirst);
  const permissions = [...new Set(rows.flatMap((r) => parseStringArray(r.permissions_json)))];
  // Existing order kept: relationship → permission (403 PERMISSION_DENIED, unchanged) → restriction.
  if (opts.requirePermission && !permissions.includes(opts.requirePermission)) {
    throw new ApiError(403, 'PERMISSION_DENIED', `Guardian lacks ${opts.requirePermission} permission`);
  }
  if (eligibility === 'restricted') {
    if (opts.onRestricted === 'pickup_restricted') {
      throw new ApiError(409, 'PICKUP_RESTRICTED', 'Not available for this student; see the office');
    }
    throw new ApiError(403, 'RELATIONSHIP_REQUIRED', 'No active guardian-student relationship');
  }
  return toGuardianRelationship(rows[0], permissions);
}

/**
 * Guardian: list own linked children (active relationships) for school scope.
 * P2-083 (RF-1): a student whose link is restricted (shared guardianEligibility) is omitted — the
 * contract's status enum has no restricted value and additionalProperties is false, so omission is
 * the fail-closed option; restrictionRef is always null. One row per student (most recent active).
 */
export async function listGuardianRelationships(
  db: DbClient,
  actor: ActorContext,
): Promise<{ relationships: RelationshipRow[] }> {
  const now = new Date();
  const rows = await db.all<RelRowDb>(
    `SELECT r.id, r.school_id, r.guardian_user_id, r.student_id, s.display_name,
            r.source, r.permissions_json, r.effective_from, r.effective_to, r.restriction_ref
     FROM guardian_student_relationship r
     JOIN student s ON s.id = r.student_id
     WHERE r.school_id = ? AND r.guardian_user_id = ?`,
    [actor.schoolId, actor.actorId],
  );

  // Per-student rows only — never expand household siblings without an explicit link.
  const byStudent = new Map<string, RelRowDb[]>();
  for (const r of rows) {
    if (!isActiveInterval(r.effective_from, r.effective_to, now)) continue;
    const k = String(r.student_id);
    byStudent.set(k, [...(byStudent.get(k) ?? []), r]);
  }
  const relationships: RelationshipRow[] = [];
  for (const [studentId, active] of byStudent) {
    if ((await guardianEligibility(db, actor.schoolId, actor.actorId, studentId, now)) !== 'eligible') continue;
    active.sort(latestFirst);
    relationships.push(toGuardianRelationship(active[0], [...new Set(active.flatMap((r) => parseStringArray(r.permissions_json)))]));
  }
  relationships.sort((a, b) => a.studentDisplayName.localeCompare(b.studentDisplayName) || a.studentId.localeCompare(b.studentId));
  return { relationships };
}

/** School staff: list pending school-approval invitations (not other families' private details beyond needed). */
export async function listPendingSchoolLinks(
  db: DbClient,
  actor: ActorContext,
): Promise<{ pending: InvitationDto[] }> {
  await expireOpenInvitations(db, actor.schoolId);
  return { pending: await listInvitationsForSchool(db, actor.schoolId, ['pending_school_approval']) };
}

export type InvitationDto = {
  invitationId: string;
  schoolId: string;
  familyId: string | null;
  guardianUserId: string;
  guardianDisplayName: string;
  studentId: string;
  studentDisplayName: string;
  state: string;
  permissions: string[];
  note: string | null;
  issuedByUserId: string;
  createdAt: string;
  expiresAt: string | null;
  acceptedAt: string | null;
  version: number;
  /** Plaintext accept token — only present on create response (never stored). */
  acceptToken?: string;
};

/**
 * P2-105 (Security NF-13): the create response minus its plaintext acceptToken, for persisting in
 * idempotency_record.response_body. A same-key replay then returns the stored body without the token
 * (the token is shown once, on the first 201; only accept_token_hash is kept).
 */
export function invitationIdempotencyBody(dto: InvitationDto): Omit<InvitationDto, 'acceptToken'> {
  const { acceptToken: _secret, ...rest } = dto;
  return rest;
}

async function mapInvitationRows(
  rows: Array<{
    id: string;
    school_id: string;
    family_id: string | null;
    guardian_user_id: string;
    guardian_name: string;
    student_id: string;
    student_name: string;
    state: string;
    permissions_json: string;
    note: string | null;
    issued_by_user_id: string;
    created_at: string;
    expires_at: string | null;
    accepted_at: string | null;
    version: number;
  }>,
): Promise<InvitationDto[]> {
  return rows.map((r) => ({
    invitationId: String(r.id),
    schoolId: String(r.school_id),
    familyId: r.family_id == null ? null : String(r.family_id),
    guardianUserId: String(r.guardian_user_id),
    guardianDisplayName: String(r.guardian_name),
    studentId: String(r.student_id),
    studentDisplayName: String(r.student_name),
    state: String(r.state),
    permissions: parseStringArray(r.permissions_json),
    note: r.note == null ? null : String(r.note),
    issuedByUserId: String(r.issued_by_user_id),
    // P2-104: driver-neutral ISO 8601 (pg/PGlite return Date; String(Date) was server-local text).
    createdAt: isoTs(r.created_at),
    expiresAt: isoTsOrNull(r.expires_at),
    acceptedAt: isoTsOrNull(r.accepted_at),
    version: Number(r.version),
  }));
}

const INVITE_SELECT = `SELECT i.id, i.school_id, i.family_id, i.guardian_user_id, gu.display_name AS guardian_name,
            i.student_id, st.display_name AS student_name, i.state, i.permissions_json, i.note,
            i.issued_by_user_id, i.created_at, i.expires_at, i.accepted_at, i.version
     FROM guardian_invitation i
     JOIN app_user gu ON gu.id = i.guardian_user_id
     JOIN student st ON st.id = i.student_id`;

export async function listInvitationsForSchool(
  db: DbClient,
  schoolId: string,
  states: string[],
): Promise<InvitationDto[]> {
  const placeholders = states.map(() => '?').join(', ');
  const rows = await db.all<{
    id: string;
    school_id: string;
    family_id: string | null;
    guardian_user_id: string;
    guardian_name: string;
    student_id: string;
    student_name: string;
    state: string;
    permissions_json: string;
    note: string | null;
    issued_by_user_id: string;
    created_at: string;
    expires_at: string | null;
    accepted_at: string | null;
    version: number;
  }>(
    `${INVITE_SELECT}
     WHERE i.school_id = ? AND i.state IN (${placeholders})
     ORDER BY i.created_at ASC`,
    [schoolId, ...states],
  );
  return mapInvitationRows(rows);
}

/** Lazy-expire open invitations past expires_at (SEC-013 TTL). */
export async function expireOpenInvitations(db: DbClient, schoolId: string): Promise<void> {
  const now = new Date().toISOString();
  // P2-123j / P2-120f AU-1: per-row SELECT + CAS (no bulk UPDATE). Audit only when
  // changes === 1. Never include note, permissions, accept_token_hash, or guardian_user_id.
  // Sweep placement is unchanged (approve in-tx; deny / accept pre-check).
  await db.transaction(async () => {
    const rows = await db.all<{
      id: string;
      tenant_id: string;
      school_id: string;
      version: number;
      state: string;
      expires_at: string;
    }>(
      `SELECT id, tenant_id, school_id, version, state, expires_at
       FROM guardian_invitation
       WHERE school_id = ?
         AND state IN ('proposed','pending_guardian_approval','pending_school_approval')
         AND expires_at IS NOT NULL
         AND expires_at <= ?
       ORDER BY id`,
      [schoolId, now],
    );
    for (const row of rows) {
      const upd = await db.run(
        `UPDATE guardian_invitation
         SET state = 'expired', version = version + 1
         WHERE id = ? AND version = ?
           AND state IN ('proposed','pending_guardian_approval','pending_school_approval')`,
        [row.id, row.version],
      );
      if (upd.changes !== 1) continue;
      await insertSuccessAuditEvent(db, {
        tenantId: String(row.tenant_id),
        schoolId: String(row.school_id),
        actorId: 'system-lazy-expire',
        action: 'guardian_invitation.expired',
        entityType: 'guardian_invitation',
        entityId: String(row.id),
        reason: 'expires_at_passed',
        stateVersion: Number(row.version) + 1,
        beforeState: { state: String(row.state), version: Number(row.version) },
        afterState: {
          state: 'expired',
          version: Number(row.version) + 1,
          expiresAt: isoTs(row.expires_at),
          detectedAt: now,
        },
        recordedAt: now,
      });
    }
  });
}

/** Guardian: own invitations (any open/terminal for transparency). */
export async function listGuardianInvitations(
  db: DbClient,
  actor: ActorContext,
): Promise<{ invitations: InvitationDto[] }> {
  await expireOpenInvitations(db, actor.schoolId);
  const rows = await db.all<{
    id: string;
    school_id: string;
    family_id: string | null;
    guardian_user_id: string;
    guardian_name: string;
    student_id: string;
    student_name: string;
    state: string;
    permissions_json: string;
    note: string | null;
    issued_by_user_id: string;
    created_at: string;
    expires_at: string | null;
    accepted_at: string | null;
    version: number;
  }>(
    `${INVITE_SELECT}
     WHERE i.school_id = ? AND i.guardian_user_id = ?
     ORDER BY i.created_at ASC`,
    [actor.schoolId, actor.actorId],
  );
  return { invitations: await mapInvitationRows(rows) };
}

export async function createInvitation(
  db: DbClient,
  actor: ActorContext,
  body: {
    guardianUserId: string;
    studentId: string;
    familyId?: string | null;
    permissions?: string[];
    note?: string | null;
    state?: 'pending_school_approval' | 'pending_guardian_approval' | 'proposed';
  },
): Promise<InvitationDto> {
  const student = await db.get<{ id: string; school_id: string }>(
    `SELECT id, school_id FROM student WHERE id = ? AND school_id = ? AND active = 1`,
    [body.studentId, actor.schoolId],
  );
  if (!student) {
    throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in school scope');
  }

  const guardian = await db.get<{ id: string }>(
    `SELECT u.id FROM app_user u
     JOIN membership m ON m.user_id = u.id AND m.school_id = ? AND m.deactivated_at IS NULL
     WHERE u.id = ?`,
    [actor.schoolId, body.guardianUserId],
  );
  if (!guardian) {
    throw new ApiError(404, 'GUARDIAN_NOT_FOUND', 'Guardian user not found in school membership');
  }

  // SEC-013: cannot create a link that auto-activates — school review path only.
  const state = body.state ?? 'pending_school_approval';
  if (!['proposed', 'pending_guardian_approval', 'pending_school_approval'].includes(state)) {
    throw new ApiError(400, 'INVITATION_STATE_INVALID', 'Invitation must start in a pending/open state');
  }

  const existingRel = await db.get<{ id: string }>(
    `SELECT id FROM guardian_student_relationship
     WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?
       AND (effective_to IS NULL OR effective_to > ?)`,
    [actor.schoolId, body.guardianUserId, body.studentId, new Date().toISOString()],
  );
  if (existingRel) {
    throw new ApiError(409, 'RELATIONSHIP_EXISTS', 'Active relationship already exists');
  }

  const openInvite = await db.get<{ id: string }>(
    `SELECT id FROM guardian_invitation
     WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?
       AND state IN ('proposed','pending_guardian_approval','pending_school_approval')`,
    [actor.schoolId, body.guardianUserId, body.studentId],
  );
  if (openInvite) {
    throw new ApiError(409, 'INVITATION_OPEN', 'Open invitation already exists for this pair');
  }

  const id = randomUUID();
  const permissions = body.permissions?.length ? body.permissions : ['view_today'];
  const col = permsCol(db);
  const acceptToken = mintInviteAcceptToken();
  assertInviteAcceptTokenOpaque(acceptToken);
  const tokenHash = sha256(acceptToken);
  const expiresAt = new Date(Date.now() + invitationTtlMs()).toISOString();

  await db.transaction(async () => {
    const ins = await db.run(
      `INSERT INTO guardian_invitation
        (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, ${col}, note, accept_token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        actor.tenantId,
        actor.schoolId,
        body.familyId ?? null,
        body.guardianUserId,
        body.studentId,
        actor.actorId,
        state,
        permVal(db, permissions),
        body.note ?? null,
        tokenHash,
        expiresAt,
      ],
    );
    if (Number(ins.changes) !== 1) {
      throw new ApiError(500, 'INTERNAL', 'Invitation insert did not apply');
    }
    const row = await db.get<{ state: string; version: number; expires_at: unknown }>(
      `SELECT state, version, expires_at FROM guardian_invitation WHERE id = ?`,
      [id],
    );
    if (!row) throw new ApiError(500, 'INTERNAL', 'Invitation created but not readable');
    await insertSuccessAuditEvent(db, {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      actorId: actor.actorId,
      action: 'guardian_invitation.created',
      entityType: 'guardian_invitation',
      entityId: id,
      reason: 'invitation_created',
      stateVersion: Number(row.version),
      sessionId: null,
      beforeState: null,
      afterState: {
        state: String(row.state),
        version: Number(row.version),
        expiresAt: isoTs(row.expires_at),
        actorRole: String(actor.roles[0] ?? ''),
      },
    });
  });

  const listed = await listInvitationsForSchool(db, actor.schoolId, [
    'proposed',
    'pending_guardian_approval',
    'pending_school_approval',
    'active',
    'denied',
    'revoked',
    'expired',
  ]);
  const created = listed.find((i) => i.invitationId === id);
  if (!created) {
    throw new ApiError(500, 'INTERNAL', 'Invitation created but not readable');
  }
  return { ...created, acceptToken };
}

/**
 * SEC-013: guardian one-time accept of school-issued invite token.
 * Does NOT create guardianship — school approve still required.
 */
export async function acceptInvitation(
  db: DbClient,
  actor: ActorContext,
  token: string,
): Promise<InvitationDto> {
  assertInviteAcceptTokenOpaque(token);
  await expireOpenInvitations(db, actor.schoolId);

  const tokenHash = sha256(token);
  const invite = await db.get<{
    id: string;
    tenant_id: string;
    school_id: string;
    guardian_user_id: string;
    student_id: string;
    state: string;
    expires_at: string | null;
    accepted_at: string | null;
    version: number;
  }>(
    `SELECT id, tenant_id, school_id, guardian_user_id, student_id, state, expires_at, accepted_at, version
     FROM guardian_invitation WHERE accept_token_hash = ?`,
    [tokenHash],
  );

  // Non-enumerating denials for wrong/missing token.
  if (!invite) {
    throw new ApiError(404, 'INVITATION_NOT_FOUND', 'Invitation not found');
  }
  if (String(invite.tenant_id) !== actor.tenantId) {
    throw new ApiError(403, 'CROSS_TENANT_DENIED', 'Invitation belongs to another tenant');
  }
  if (String(invite.school_id) !== actor.schoolId) {
    throw new ApiError(403, 'CROSS_SCHOOL_DENIED', 'Invitation belongs to another school');
  }
  if (String(invite.guardian_user_id) !== actor.actorId) {
    throw new ApiError(403, 'INVITATION_NOT_YOURS', 'Invitation is for a different guardian');
  }
  if (invite.accepted_at) {
    throw new ApiError(409, 'INVITATION_TOKEN_CONSUMED', 'Invitation accept token already used');
  }
  // P2-104: compare instants (pg/PGlite return a Date; String(Date) <= ISO text was always false).
  if (invite.expires_at && isAtOrPast(invite.expires_at)) {
    throw new ApiError(409, 'INVITATION_EXPIRED', 'Invitation accept token expired');
  }
  if (
    !['proposed', 'pending_guardian_approval', 'pending_school_approval'].includes(String(invite.state))
  ) {
    throw new ApiError(409, 'INVITATION_NOT_OPEN', `Invitation state is ${invite.state}`);
  }

  const now = new Date().toISOString();
  const nextVersion = Number(invite.version) + 1;
  // Accept acknowledges possession only — stays pending_school_approval (or pending_guardian → pending_school).
  const nextState =
    String(invite.state) === 'pending_guardian_approval' || String(invite.state) === 'proposed'
      ? 'pending_school_approval'
      : String(invite.state);

  // P2-107: one conditional transition gated on its row count (still unaccepted, open, not expired, same
  // version). If a lazy expire or a decision landed after the checks above, report it with the same frozen
  // codes instead of returning 200 with an untouched invitation.
  await db.transaction(async () => {
    const won = await db.run(
      `UPDATE guardian_invitation
       SET accepted_at = ?, state = ?, version = ?
       WHERE id = ? AND version = ? AND accepted_at IS NULL
         AND state IN ('proposed','pending_guardian_approval','pending_school_approval')
         AND (expires_at IS NULL OR expires_at > ?)`,
      [now, nextState, nextVersion, invite.id, invite.version, now],
    );
    if (Number(won.changes) !== 1) {
      const cur = await db.get<{ state: string; expires_at: string | null; accepted_at: string | null }>(
        `SELECT state, expires_at, accepted_at FROM guardian_invitation WHERE id = ?`,
        [invite.id],
      );
      if (cur?.accepted_at) {
        throw new ApiError(409, 'INVITATION_TOKEN_CONSUMED', 'Invitation accept token already used');
      }
      const open = ['proposed', 'pending_guardian_approval', 'pending_school_approval'].includes(String(cur?.state));
      if (!cur || String(cur.state) === 'expired' || (open && cur.expires_at && isAtOrPast(cur.expires_at, Date.parse(now)))) {
        throw new ApiError(409, 'INVITATION_EXPIRED', 'Invitation accept token expired');
      }
      throw new ApiError(409, 'INVITATION_NOT_OPEN', `Invitation state is ${cur.state}`);
    }
    await insertSuccessAuditEvent(db, {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      actorId: actor.actorId,
      action: 'guardian_invitation.accepted',
      entityType: 'guardian_invitation',
      entityId: String(invite.id),
      reason: 'invitation_accepted',
      stateVersion: nextVersion,
      sessionId: null,
      beforeState: {
        state: String(invite.state),
        version: Number(invite.version),
        accepted: Boolean(invite.accepted_at),
      },
      afterState: {
        state: nextState,
        version: nextVersion,
        accepted: true,
        actorRole: String(actor.roles[0] ?? ''),
      },
    });
  });

  const listed = await listInvitationsForSchool(db, actor.schoolId, [
    'proposed',
    'pending_guardian_approval',
    'pending_school_approval',
    'active',
    'denied',
    'revoked',
    'expired',
  ]);
  const updated = listed.find((i) => i.invitationId === String(invite.id));
  if (!updated) {
    throw new ApiError(500, 'INTERNAL', 'Invitation accepted but not readable');
  }
  return updated;
}

/** P2-107: unique-constraint violation on any driver (pg/PGlite SQLSTATE 23505, sqlite UNIQUE). */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (!e) return false;
  if (String(e.code ?? '') === '23505') return true;
  return /UNIQUE constraint failed|duplicate key value violates unique constraint/i.test(String(e.message ?? ''));
}

/**
 * P2-107: a guarded invitation transition matched 0 rows. Re-read the committed row and throw the frozen 409 the
 * up-front checks use, in the same order: INVITATION_EXPIRED, INVITATION_NOT_OPEN, VERSION_CONFLICT.
 */
async function throwLostInvitationTransition(
  db: DbClient,
  invitationId: string,
  expectedVersion: number,
  nowIso: string,
  requireAccepted: boolean,
): Promise<never> {
  const cur = await db.get<{ state: string; expires_at: string | null; accepted_at: unknown; version: number }>(
    `SELECT state, expires_at, accepted_at, version FROM guardian_invitation WHERE id = ?`,
    [invitationId],
  );
  if (!cur) throw new ApiError(404, 'INVITATION_NOT_FOUND', 'Invitation not found in school scope');
  const open = ['proposed', 'pending_guardian_approval', 'pending_school_approval'].includes(String(cur.state));
  if (String(cur.state) === 'expired' || (open && cur.expires_at && isAtOrPast(cur.expires_at, Date.parse(nowIso)))) {
    throw new ApiError(409, 'INVITATION_EXPIRED', 'Invitation expired');
  }
  if (!open) throw new ApiError(409, 'INVITATION_NOT_OPEN', `Invitation state is ${cur.state}`);
  if (requireAccepted && cur.accepted_at == null) invitationNotAccepted();
  if (Number(cur.version) === expectedVersion) {
    // P2-110 (c): the invitation itself is unchanged; the winner's relationship insert hit a unique violation from
    // a concurrent relationship writer and the transaction rolled back. Same frozen code, honest message.
    throw new ApiError(
      409,
      'VERSION_CONFLICT',
      'A relationship for this guardian and student was written concurrently; re-read the invitation and retry',
    );
  }
  throw new ApiError(409, 'VERSION_CONFLICT', `expected version ${expectedVersion} but invitation is at ${cur.version}`);
}

function invitationNotAccepted(): never {
  throw new ApiError(409, 'INVITATION_NOT_ACCEPTED', 'Guardian must accept the invitation before school approval');
}

export async function decideInvitation(
  db: DbClient,
  actor: ActorContext,
  invitationId: string,
  decision: 'approve' | 'deny',
  body: { expectedVersion: number; reason?: string },
): Promise<InvitationDto> {
  // A missing-acceptance refusal must not write even unrelated lazy-expiry rows.
  if (decision === 'deny') await expireOpenInvitations(db, actor.schoolId);
  if (body.reason != null && body.reason !== '') {
    assertRequestTextMaxLength(body.reason, 'reason');
  }

  // NF-19: existing 404 INVITATION_NOT_FOUND, before the uuid column read (pg/PGlite 500).
  if (typeof invitationId !== 'string' || !UUID_TEXT_RE.test(invitationId)) {
    throw new ApiError(404, 'INVITATION_NOT_FOUND', 'Invitation not found in school scope');
  }
  // P2-123l NF-26: canonicalize so pg/PGlite uuid matches and sql.js text ids agree; never
  // compare the client-cased path id to a list row after commit.
  invitationId = invitationId.toLowerCase();

  const invite = await db.get<{
    id: string;
    tenant_id: string;
    school_id: string;
    family_id: string | null;
    guardian_user_id: string;
    student_id: string;
    state: string;
    permissions_json: string;
    expires_at: string | null;
    accepted_at: unknown;
    version: number;
  }>(
    `SELECT id, tenant_id, school_id, family_id, guardian_user_id, student_id, state, permissions_json, expires_at, accepted_at, version
     FROM guardian_invitation WHERE id = ?`,
    [invitationId],
  );
  if (!invite || String(invite.school_id) !== actor.schoolId) {
    throw new ApiError(404, 'INVITATION_NOT_FOUND', 'Invitation not found in school scope');
  }
  if (String(invite.tenant_id) !== actor.tenantId) {
    throw new ApiError(403, 'CROSS_TENANT_DENIED', 'Invitation belongs to another tenant');
  }
  // SEC-013: cannot self-approve as the invited guardian (even if dual-roled).
  if (String(invite.guardian_user_id) === actor.actorId) {
    throw new ApiError(
      403,
      'SELF_APPROVE_FORBIDDEN',
      'Invited guardian cannot approve or deny their own invitation',
    );
  }
  // Prefer semantic expiry/open denials over version conflict after lazy-expire bumps version.
  // P2-104: compare instants (pg/PGlite return a Date; String(Date) <= ISO text was always false).
  if (invite.expires_at && isAtOrPast(invite.expires_at)) {
    // Preserve established lazy expiry for an actually expired target.
    if (decision === 'approve') await expireOpenInvitations(db, actor.schoolId);
    throw new ApiError(409, 'INVITATION_EXPIRED', 'Invitation expired');
  }
  if (
    !['proposed', 'pending_guardian_approval', 'pending_school_approval'].includes(String(invite.state))
  ) {
    throw new ApiError(409, 'INVITATION_NOT_OPEN', `Invitation state is ${invite.state}`);
  }
  if (decision === 'approve' && invite.accepted_at == null) invitationNotAccepted();
  if (Number(invite.version) !== body.expectedVersion) {
    throw new ApiError(
      409,
      'VERSION_CONFLICT',
      `expected version ${body.expectedVersion} but invitation is at ${invite.version}`,
    );
  }

  const now = new Date().toISOString();
  const nextState = decision === 'approve' ? 'active' : 'denied';
  const nextVersion = Number(invite.version) + 1;

  // P2-107 (NF-16): the checks above are a fast path only. The transition itself is ONE conditional UPDATE
  // (still open, not expired at `now`, still at expectedVersion), gated on its row count, and the relationship
  // insert runs in the same transaction only for the winner. A concurrent lazy expire, deny or approve that
  // landed after the checks makes this UPDATE match 0 rows; the loser then gets the same frozen 409 the checks
  // would have given (INVITATION_EXPIRED / INVITATION_NOT_OPEN / VERSION_CONFLICT) and nothing is written.
  try {
    await db.transaction(async () => {
      // Roll back lazy expiry too if approval loses its conditional transition.
      if (decision === 'approve') await expireOpenInvitations(db, actor.schoolId);
      const won = await db.run(
        `UPDATE guardian_invitation
         SET state = ?, decided_at = ?, decided_by_user_id = ?, version = ?
         WHERE id = ? AND school_id = ? AND version = ?
           AND state IN ('proposed','pending_guardian_approval','pending_school_approval')
           AND (expires_at IS NULL OR expires_at > ?)
           AND (? = 'deny' OR accepted_at IS NOT NULL)`,
        [nextState, now, actor.actorId, nextVersion, invitationId, actor.schoolId, body.expectedVersion, now, decision],
      );
      if (Number(won.changes) !== 1) {
        await throwLostInvitationTransition(db, invitationId, body.expectedVersion, now, decision === 'approve');
      }

      if (decision === 'approve') {
        // Conflict-safe: only the transition winner reaches this point, and it adds a relationship only if
        // the pair has no current one, so a duplicate or orphan relationship cannot be created here.
        const current = await db.get<{ id: string }>(
          `SELECT id FROM guardian_student_relationship
           WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?
             AND (effective_to IS NULL OR effective_to > ?)`,
          [actor.schoolId, invite.guardian_user_id, invite.student_id, now],
        );
        let relationshipId: string;
        let relationshipCreated = false;
        if (current) {
          relationshipId = String(current.id);
        } else {
          const relId = randomUUID();
          const col = permsCol(db);
          const perms = parseStringArray(invite.permissions_json);
          const relIns = await db.run(
            `INSERT INTO guardian_student_relationship
              (id, tenant_id, school_id, guardian_user_id, student_id, source, ${col}, effective_from)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              relId,
              actor.tenantId,
              actor.schoolId,
              invite.guardian_user_id,
              invite.student_id,
              'school_invitation',
              permVal(db, perms),
              now,
            ],
          );
          if (Number(relIns.changes) !== 1) {
            throw new ApiError(500, 'INTERNAL', 'Relationship insert did not apply');
          }
          relationshipId = relId;
          relationshipCreated = true;
        }
        await insertSuccessAuditEvent(db, {
          tenantId: actor.tenantId,
          schoolId: actor.schoolId,
          actorId: actor.actorId,
          action: 'guardian_invitation.approved',
          entityType: 'guardian_invitation',
          entityId: String(invite.id),
          reason: 'invitation_approved',
          stateVersion: nextVersion,
          sessionId: null,
          beforeState: { state: String(invite.state), version: Number(invite.version) },
          afterState: {
            state: nextState,
            version: nextVersion,
            relationshipId,
            relationshipCreated,
            actorRole: String(actor.roles[0] ?? ''),
          },
        });
      } else {
        await insertSuccessAuditEvent(db, {
          tenantId: actor.tenantId,
          schoolId: actor.schoolId,
          actorId: actor.actorId,
          action: 'guardian_invitation.denied',
          entityType: 'guardian_invitation',
          entityId: String(invite.id),
          reason: 'invitation_denied',
          stateVersion: nextVersion,
          sessionId: null,
          beforeState: { state: String(invite.state), version: Number(invite.version) },
          afterState: {
            state: nextState,
            version: nextVersion,
            actorRole: String(actor.roles[0] ?? ''),
          },
        });
      }
    });
  } catch (err) {
    // Backstop: a unique violation from a concurrent writer is a lost race, never a 5xx. The transaction
    // rolled back (no invitation change, no relationship); classify against the committed state.
    if (isUniqueViolation(err)) {
      await throwLostInvitationTransition(db, invitationId, body.expectedVersion, new Date().toISOString(), decision === 'approve');
    }
    throw err;
  }

  const rows = await listInvitationsForSchool(db, actor.schoolId, [
    'proposed',
    'pending_guardian_approval',
    'pending_school_approval',
    'active',
    'denied',
    'revoked',
    'expired',
  ]);
  const updated = rows.find((i) => i.invitationId === String(invite.id));
  if (!updated) {
    throw new ApiError(500, 'INTERNAL', 'Invitation updated but not readable');
  }
  return updated;
}

/**
 * SEC-013 / PD-T3: verified phone/email alone is never guardianship.
 * Always deny self-asserted link attempts.
 */
export async function rejectSelfLink(
  _db: DbClient,
  _actor: ActorContext,
  _body: { studentId?: string; verifiedPhone?: string; verifiedEmail?: string },
): Promise<never> {
  throw new ApiError(
    403,
    'LINK_REVIEW_REQUIRED',
    'Verified channel is not guardianship; school-reviewed invitation required',
  );
}

/** Broad ParentView Today status (specs/09) — no queue position. */
export type BroadPickupStatus =
  | 'expected'
  | 'in-progress'
  | 'completed'
  | 'held'
  | 'other';

export function mapDismissalToBroad(state: string | null | undefined): BroadPickupStatus | null {
  if (!state) return null;
  switch (state) {
    case 'expected':
      return 'expected';
    case 'staging_requested':
    case 'staging_acknowledged':
    case 'ready_for_pickup':
    case 'release_authorized':
      return 'in-progress';
    case 'handed_over':
      return 'completed';
    case 'held':
      return 'held';
    case 'absent':
    case 'dismissed_other_method':
      return 'other';
    default:
      return 'other';
  }
}

export type ParentTodayChild = {
  studentId: string;
  displayName: string;
  relationshipStatus: 'active' | 'pending-school-approval';
  permissions: string[];
  pickupMethod: string | null;
  broadStatus: BroadPickupStatus | null;
  dismissalState: string | null;
  /** P2-131a additive: bus|walker on dismiss-other-method rows; null otherwise (incl. retained). */
  otherMethod: 'bus' | 'walker' | null;
  familyId: string | null;
  /** Explicit: pending invite never grants student operational access (SEC-013). */
  accessGranted: boolean;
};

export type ParentTodayResponse = {
  generatedAt: string;
  schoolId: string;
  schoolName: string;
  timezone: string;
  schoolDate: string;
  guardian: { userId: string; displayName: string };
  children: ParentTodayChild[];
  privacyNote: string;
};

export async function getParentToday(
  db: DbClient,
  actor: ActorContext,
  schoolDate?: string,
): Promise<ParentTodayResponse> {
  const school = await db.get<{ id: string; name: string; timezone: string }>(
    `SELECT id, name, timezone FROM school WHERE id = ?`,
    [actor.schoolId],
  );
  if (!school) {
    throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found');
  }

  const date =
    schoolDate && isValidSchoolDate(schoolDate)
      ? schoolDate
      : new Intl.DateTimeFormat('en-CA', {
          timeZone: String(school.timezone),
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date());

  await expireOpenInvitations(db, actor.schoolId);
  const { relationships } = await listGuardianRelationships(db, actor);
  const { invitations } = await listGuardianInvitations(db, actor);
  const pendingInvites = invitations.filter((i) =>
    ['proposed', 'pending_guardian_approval', 'pending_school_approval'].includes(i.state),
  );

  const activeStudentIds = new Set(relationships.map((r) => r.studentId));
  const children: ParentTodayChild[] = [];

  for (const rel of relationships) {
    const plan = await db.get<{ method: string }>(
      `SELECT method FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
      [actor.schoolId, rel.studentId, date],
    );
    const dismissal = await db.get<{ state: string; other_method: string | null }>(
      `SELECT sd.state, sd.other_method FROM student_dismissal sd
       JOIN dismissal_session sess ON sess.id = sd.session_id
       WHERE sd.school_id = ? AND sd.student_id = ? AND sess.school_date = ?
       ORDER BY sd.version DESC`,
      [actor.schoolId, rel.studentId, date],
    );
    const invFamily =
      invitations.find((i) => i.studentId === rel.studentId && i.familyId)?.familyId ?? null;

    children.push({
      studentId: rel.studentId,
      displayName: rel.studentDisplayName,
      relationshipStatus: 'active',
      permissions: rel.permissions,
      pickupMethod: plan ? String(plan.method) : null,
      broadStatus:
        mapDismissalToBroad(dismissal?.state ? String(dismissal.state) : null) ??
        (plan ? 'expected' : null),
      dismissalState: dismissal?.state ? String(dismissal.state) : null,
      otherMethod:
        dismissal &&
        String(dismissal.state) === 'dismissed_other_method' &&
        (dismissal.other_method === 'bus' || dismissal.other_method === 'walker')
          ? dismissal.other_method
          : null,
      familyId: invFamily,
      accessGranted: true,
    });
  }

  // Pending invitations: chip only — no plan/dismissal/permissions (SEC-013).
  for (const inv of pendingInvites) {
    if (activeStudentIds.has(inv.studentId)) continue;
    children.push({
      studentId: inv.studentId,
      displayName: inv.studentDisplayName,
      relationshipStatus: 'pending-school-approval',
      permissions: [],
      pickupMethod: null,
      broadStatus: null,
      dismissalState: null,
      otherMethod: null,
      familyId: inv.familyId,
      accessGranted: false,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    schoolId: String(school.id),
    schoolName: String(school.name),
    timezone: String(school.timezone),
    schoolDate: date,
    guardian: { userId: actor.actorId, displayName: actor.displayName },
    children,
    privacyNote: 'Fictional — synthetic demo data',
  };
}

/* ---- P2-081: shared guardian eligibility (moved from guardianArrivalService, P2-077/077b) ----
 * Used by POST guardian-arrival, GET .../guardians and the Enhanced family match (c1), so the three
 * cannot disagree. Imports only isActiveInterval from this module (no cycles). */
export type GuardianEligibility = 'ineligible' | 'restricted' | 'eligible';

/** Active relationships (isActiveInterval predicate) at this school. */
export async function activeRelationships(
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

/**
 * P2-084 (RF-4): the guardian's students at this school for which the shared guardianEligibility is
 * 'eligible' (≥1 active row, no active row restricted). Read-only. Used to scope guardian list reads.
 */
export async function eligibleStudentIds(
  db: DbClient,
  schoolId: string,
  guardianUserId: string,
  now: Date = new Date(),
): Promise<Set<string>> {
  const rows = await db.all<{ student_id: string }>(
    `SELECT DISTINCT student_id FROM guardian_student_relationship WHERE school_id = ? AND guardian_user_id = ?`,
    [schoolId, guardianUserId],
  );
  const out = new Set<string>();
  for (const r of rows) {
    if ((await guardianEligibility(db, schoolId, guardianUserId, String(r.student_id), now)) === 'eligible') {
      out.add(String(r.student_id));
    }
  }
  return out;
}
