/**
 * Synthetic CSV roster/guardian import (P2-017 / SEC-005).
 * Connector: validate → preview → commit with checksum + importer version.
 * Relationship/permission diffs → pending school review (guardian_invitation).
 * Never auto-activate guardianship. Missing rows ≠ deletions. Privilege columns rejected.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { ActorContext } from '../auth/actor.js';
import type { DbClient } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { sha256 } from '../util/hash.js';
import { isoTs, isoTsOrNull } from '../util/dbTime.js';
import { insertSuccessAuditEvent } from '../util/auditEvent.js';

export const IMPORTER_VERSION = 'synth-csv-v1';

/** Whitelisted CSV headers (case-insensitive). */
export const ALLOWED_COLUMNS = ['student_external_id', 'student_display_name', 'classroom_id', 'guardian_external_id', 'guardian_display_name', 'guardian_email', 'guardian_phone_e164', 'permissions'] as const;

/** Permissions allowed on relationship rows — never staff/admin roles. */
export const ALLOWED_PERMISSIONS = ['view_today', 'request_plan_change', 'create_delegation'] as const;

const PRIVILEGE_COLUMN_RE =
  /^(role|roles|user_role|staff_role|membership_role|membership_roles|admin|is_admin|school_admin|privilege|privileges|elevated_role|rcc_operator|classroom_staff|pickup_staff|enhanced_verifier|exception_operator|device_adapter)$/i;

export type ImportJobStatus =
  | 'uploaded'
  | 'validated'
  | 'rejected'
  | 'previewed'
  | 'committed'
  | 'failed';

export type RowOutcome =
  | 'student_create'
  | 'student_update'
  | 'relationship_review'
  | 'noop'
  | 'conflict'
  | 'error'
  | 'skip';

export interface PreviewCounts {
  studentCreates: number;
  studentUpdates: number;
  relationshipReviews: number;
  noops: number;
  conflicts: number;
  errors: number;
  skips: number;
  /** Explicit: partial import does not delete absent roster rows. */
  missingRowsAreNotDeletions: true;
}

export interface CommitResultDto {
  studentCreates: number;
  studentUpdates: number;
  relationshipReviewsCreated: number;
  noops: number;
  conflicts: number;
  invitationIds: string[];
  checksumSha256: string;
  importerVersion: string;
  missingRowsAreNotDeletions: true;
}

export interface ImportJobDto {
  importId: string;
  schoolId: string;
  status: ImportJobStatus;
  checksumSha256: string;
  importerVersion: string;
  sourceFilename: string | null;
  preview: PreviewCounts | null;
  commitResult: CommitResultDto | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  validatedAt: string | null;
  committedAt: string | null;
  version: number;
  idempotentReplay?: boolean;
}

interface ParsedRow {
  rowNumber: number;
  fields: Record<string, string>;
}

interface ClassifiedRow {
  rowNumber: number;
  fields: Record<string, string>;
  outcome: RowOutcome;
  detail: Record<string, unknown>;
  permissions: string[];
}

function permsCol(db: DbClient): string {
  return db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
}

function permVal(db: DbClient, perms: string[]): string | string[] {
  return db.driver === 'sqljs' ? JSON.stringify(perms) : perms;
}

function rolesCol(db: DbClient): string {
  return db.driver === 'sqljs' ? 'roles_json' : 'roles';
}

function roleVal(db: DbClient, roles: string[]): string | string[] {
  return db.driver === 'sqljs' ? JSON.stringify(roles) : roles;
}

function jsonStore(value: unknown): string {
  return JSON.stringify(value);
}

function parseJsonField(raw: unknown): unknown {
  if (raw == null) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

function parseStringArray(raw: unknown): string[] {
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

function samePerms(a: string[], b: string[]): boolean {
  return [...a].sort().join(',') === [...b].sort().join(',');
}

/** Minimal RFC4180-ish CSV parse (quoted fields, commas, newlines). */
export function parseCsv(text: string): { headers: string[]; rows: ParsedRow[] } {
  const grid: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      continue;
    }
    if (c === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) grid.push(row);
      row = [];
      continue;
    }
    field += c;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) grid.push(row);
  }

  if (grid.length === 0) {
    throw new ApiError(400, 'IMPORT_CSV_EMPTY', 'CSV has no header row');
  }

  const headers = grid[0]!.map((h) => h.trim());
  const rows: ParsedRow[] = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r]!;
    const fields: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c]!;
      if (!key) continue;
      fields[key] = (cells[c] ?? '').trim();
    }
    rows.push({ rowNumber: r + 1, fields });
  }
  return { headers, rows };
}

export function assertSafeColumns(headers: string[]): void {
  const normalized = headers.map((h) => h.trim()).filter(Boolean);
  if (normalized.length === 0) {
    throw new ApiError(400, 'IMPORT_CSV_EMPTY', 'CSV header row is empty');
  }

  const allowed = new Set<string>(ALLOWED_COLUMNS.map((c) => c.toLowerCase()));
  const seen = new Set<string>();

  for (const h of normalized) {
    const lower = h.toLowerCase();
    if (
      PRIVILEGE_COLUMN_RE.test(lower) ||
      (lower !== 'permissions' && /privilege|admin|^roles?$/i.test(lower))
    ) {
      throw new ApiError(
        400,
        'IMPORT_PRIVILEGE_COLUMN_REJECTED',
        `Privilege or role column not allowed in roster import: ${h}`,
      );
    }
    if (!allowed.has(lower)) {
      throw new ApiError(
        400,
        'IMPORT_UNKNOWN_COLUMN',
        `Unknown column rejected (synthetic schema allowlist): ${h}`,
      );
    }
    if (seen.has(lower)) {
      throw new ApiError(400, 'IMPORT_DUPLICATE_COLUMN', `Duplicate column: ${h}`);
    }
    seen.add(lower);
  }

  if (!seen.has('student_external_id')) {
    throw new ApiError(
      400,
      'IMPORT_MISSING_REQUIRED_COLUMN',
      'student_external_id column is required',
    );
  }
}

function normalizeRowFields(fields: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k.trim().toLowerCase()] = v.trim();
  }
  return out;
}

function parsePermissions(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return ['view_today'];
  const parts = raw
    .split(/[|;,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return ['view_today'];

  const allowed = new Set<string>(ALLOWED_PERMISSIONS);
  for (const p of parts) {
    if (!allowed.has(p)) {
      throw new ApiError(
        400,
        'IMPORT_PERMISSION_INVALID',
        `Permission value not allowed on roster import: ${p}`,
      );
    }
  }
  return [...new Set(parts)];
}

function emptyPreview(): PreviewCounts {
  return {
    studentCreates: 0,
    studentUpdates: 0,
    relationshipReviews: 0,
    noops: 0,
    conflicts: 0,
    errors: 0,
    skips: 0,
    missingRowsAreNotDeletions: true,
  };
}

function tally(preview: PreviewCounts, outcome: RowOutcome): void {
  switch (outcome) {
    case 'student_create':
      preview.studentCreates++;
      break;
    case 'student_update':
      preview.studentUpdates++;
      break;
    case 'relationship_review':
      preview.relationshipReviews++;
      break;
    case 'noop':
      preview.noops++;
      break;
    case 'conflict':
      preview.conflicts++;
      break;
    case 'error':
      preview.errors++;
      break;
    case 'skip':
      preview.skips++;
      break;
  }
}

function hasGuardianFields(fields: Record<string, string>): boolean {
  return Boolean(
    fields.guardian_email ||
      fields.guardian_external_id ||
      fields.guardian_display_name ||
      fields.guardian_phone_e164,
  );
}

async function classifyRows(
  db: DbClient,
  actor: ActorContext,
  parsed: ParsedRow[],
): Promise<{ classified: ClassifiedRow[]; preview: PreviewCounts }> {
  const preview = emptyPreview();
  const classified: ClassifiedRow[] = [];
  const nowIso = new Date().toISOString();

  for (const row of parsed) {
    const fields = normalizeRowFields(row.fields);
    const externalId = fields.student_external_id ?? '';
    if (!externalId) {
      classified.push({
        rowNumber: row.rowNumber,
        fields,
        outcome: 'error',
        detail: { code: 'IMPORT_ROW_MISSING_STUDENT_EXTERNAL_ID' },
        permissions: [],
      });
      tally(preview, 'error');
      continue;
    }

    const permissions = parsePermissions(fields.permissions);

    const elsewhere = await db.get<{ id: string; school_id: string }>(
      `SELECT id, school_id FROM student WHERE external_id = ? AND school_id <> ? LIMIT 1`,
      [externalId, actor.schoolId],
    );
    if (elsewhere) {
      classified.push({
        rowNumber: row.rowNumber,
        fields,
        outcome: 'conflict',
        detail: {
          code: 'IMPORT_CROSS_SCHOOL_EXTERNAL_ID',
          message: 'student_external_id belongs to another school',
          otherSchoolId: String(elsewhere.school_id),
        },
        permissions,
      });
      tally(preview, 'conflict');
      continue;
    }

    const existing = await db.get<{
      id: string;
      display_name: string;
      classroom_id: string | null;
    }>(
      `SELECT id, display_name, classroom_id FROM student WHERE school_id = ? AND external_id = ?`,
      [actor.schoolId, externalId],
    );

    const displayName = fields.student_display_name ?? '';
    const classroomId = fields.classroom_id || null;
    const guardian = hasGuardianFields(fields);

    if (!existing) {
      if (!displayName) {
        classified.push({
          rowNumber: row.rowNumber,
          fields,
          outcome: 'error',
          detail: { code: 'IMPORT_ROW_MISSING_DISPLAY_NAME' },
          permissions,
        });
        tally(preview, 'error');
        continue;
      }
      classified.push({
        rowNumber: row.rowNumber,
        fields,
        outcome: 'student_create',
        detail: {
          classroomId,
          willCreateStudent: true,
          relationshipReview: guardian,
        },
        permissions,
      });
      tally(preview, 'student_create');
      if (guardian) preview.relationshipReviews++;
      continue;
    }

    const nameChanged =
      Boolean(displayName) && displayName !== String(existing.display_name);
    const classChanged =
      fields.classroom_id !== undefined &&
      fields.classroom_id !== '' &&
      String(classroomId ?? '') !== String(existing.classroom_id ?? '');

    let outcome: RowOutcome = 'noop';
    const detail: Record<string, unknown> = { studentId: existing.id };

    if (nameChanged || classChanged) {
      outcome = 'student_update';
      detail.nameChanged = nameChanged;
      detail.classChanged = classChanged;
    }

    if (guardian) {
      let guardianUserId: string | null = null;
      const email = (fields.guardian_email || '').toLowerCase();
      if (email) {
        const gu = await db.get<{ id: string }>(
          `SELECT id FROM app_user WHERE lower(email) = ? LIMIT 1`,
          [email],
        );
        guardianUserId = gu ? String(gu.id) : null;
      }

      let relationshipUnchanged = false;
      if (guardianUserId) {
        const rel = await db.get<{ id: string; permissions_json: string }>(
          `SELECT id, ${permsCol(db)} AS permissions_json
           FROM guardian_student_relationship
           WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?
             AND (effective_to IS NULL OR effective_to > ?)`,
          [actor.schoolId, guardianUserId, existing.id, nowIso],
        );
        if (rel && samePerms(parseStringArray(rel.permissions_json), permissions)) {
          relationshipUnchanged = true;
        }
      }

      if (!relationshipUnchanged) {
        detail.relationshipReview = true;
        detail.guardianUserId = guardianUserId;
        if (outcome === 'noop') {
          outcome = 'relationship_review';
        } else {
          preview.relationshipReviews++;
        }
      }
    }

    classified.push({
      rowNumber: row.rowNumber,
      fields,
      outcome,
      detail,
      permissions,
    });
    tally(preview, outcome);
  }

  return { classified, preview };
}

function mapJob(
  row: Record<string, unknown>,
  extra?: { idempotentReplay?: boolean },
): ImportJobDto {
  return {
    importId: String(row.id),
    schoolId: String(row.school_id),
    status: String(row.status) as ImportJobStatus,
    checksumSha256: String(row.checksum_sha256),
    importerVersion: String(row.importer_version),
    sourceFilename: row.source_filename == null ? null : String(row.source_filename),
    preview: parseJsonField(row.preview_json) as PreviewCounts | null,
    commitResult: parseJsonField(row.commit_result_json) as CommitResultDto | null,
    errorCode: row.error_code == null ? null : String(row.error_code),
    errorMessage: row.error_message == null ? null : String(row.error_message),
    // P2-104: driver-neutral ISO 8601 (pg/PGlite return Date; String(Date) was server-local text).
    createdAt: isoTs(row.created_at),
    validatedAt: isoTsOrNull(row.validated_at),
    committedAt: isoTsOrNull(row.committed_at),
    version: Number(row.version),
    ...(extra?.idempotentReplay ? { idempotentReplay: true } : {}),
  };
}

async function loadJob(
  db: DbClient,
  actor: ActorContext,
  importId: string,
): Promise<Record<string, unknown>> {
  // NF-19: existing 404 IMPORT_NOT_FOUND, before the uuid column read (pg/PGlite 500).
  if (typeof importId !== 'string' || !UUID_TEXT_RE.test(importId)) {
    throw new ApiError(404, 'IMPORT_NOT_FOUND', 'Import job not found in school scope');
  }
  const row = await db.get<Record<string, unknown>>(
    `SELECT id, tenant_id, school_id, created_by_user_id, source_filename, checksum_sha256,
            importer_version, status, csv_text, preview_json, commit_result_json,
            error_code, error_message, created_at, validated_at, committed_at, version
     FROM import_job WHERE id = ?`,
    [importId],
  );
  if (!row || String(row.school_id) !== actor.schoolId) {
    throw new ApiError(404, 'IMPORT_NOT_FOUND', 'Import job not found in school scope');
  }
  if (String(row.tenant_id) !== actor.tenantId) {
    throw new ApiError(403, 'CROSS_TENANT_DENIED', 'Import belongs to another tenant');
  }
  return row;
}

async function ensureGuardianMembership(
  db: DbClient,
  actor: ActorContext,
  userId: string,
): Promise<void> {
  const col = rolesCol(db);
  const mem = await db.get<{ id: string }>(
    `SELECT id FROM membership WHERE school_id = ? AND user_id = ?`,
    [actor.schoolId, userId],
  );
  if (mem) return;
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, ${col})
     VALUES (?, ?, ?, ?, ?)`,
    [randomUUID(), actor.tenantId, actor.schoolId, userId, roleVal(db, ['guardian'])],
  );
}

async function ensureGuardianUser(
  db: DbClient,
  actor: ActorContext,
  fields: Record<string, string>,
): Promise<string> {
  const emailRaw = (fields.guardian_email || '').toLowerCase();
  const external = fields.guardian_external_id || '';
  const display =
    fields.guardian_display_name ||
    (emailRaw ? emailRaw.split('@')[0]! : null) ||
    (external ? `Guardian ${external}` : 'Synthetic Guardian');

  const email =
    emailRaw ||
    (external
      ? `${external.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}@synthetic.invalid`
      : `import-${randomBytes(8).toString('hex')}@synthetic.invalid`);

  const existing = await db.get<{ id: string }>(
    `SELECT id FROM app_user WHERE lower(email) = ? LIMIT 1`,
    [email.toLowerCase()],
  );
  if (existing) {
    await ensureGuardianMembership(db, actor, String(existing.id));
    return String(existing.id);
  }

  const userId = randomUUID();
  await db.run(
    `INSERT INTO app_user (id, display_name, email, phone_e164) VALUES (?, ?, ?, ?)`,
    [userId, display, email, fields.guardian_phone_e164 || null],
  );
  await ensureGuardianMembership(db, actor, userId);
  return userId;
}

async function createPendingInvitation(
  db: DbClient,
  actor: ActorContext,
  opts: {
    guardianUserId: string;
    studentId: string;
    permissions: string[];
    note: string;
  },
): Promise<string> {
  const open = await db.get<{ id: string }>(
    `SELECT id FROM guardian_invitation
     WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?
       AND state IN ('proposed','pending_guardian_approval','pending_school_approval')`,
    [actor.schoolId, opts.guardianUserId, opts.studentId],
  );
  const col = permsCol(db);
  if (open) {
    const lockSql =
      db.driver === 'sqljs'
        ? `SELECT id, state, version, expires_at FROM guardian_invitation WHERE id = ?`
        : `SELECT id, state, version, expires_at FROM guardian_invitation WHERE id = ? FOR UPDATE`;
    const before = await db.get<{ id: string; state: string; version: number; expires_at: unknown }>(
      lockSql,
      [open.id],
    );
    if (!before) {
      throw new ApiError(500, 'INTERNAL', 'Open invitation disappeared during import');
    }
    const upd = await db.run(
      `UPDATE guardian_invitation SET ${col} = ?, note = ?, version = version + 1 WHERE id = ?`,
      [permVal(db, opts.permissions), opts.note, open.id],
    );
    if (Number(upd.changes) !== 1) {
      throw new ApiError(500, 'INTERNAL', 'Invitation update did not apply');
    }
    const after = await db.get<{ id: string; state: string; version: number }>(
      `SELECT id, state, version FROM guardian_invitation WHERE id = ?`,
      [open.id],
    );
    if (!after) throw new ApiError(500, 'INTERNAL', 'Invitation updated but not readable');
    await insertSuccessAuditEvent(db, {
      tenantId: actor.tenantId,
      schoolId: actor.schoolId,
      actorId: actor.actorId,
      action: 'guardian_invitation.updated',
      entityType: 'guardian_invitation',
      entityId: String(after.id),
      reason: 'invitation_updated',
      stateVersion: Number(after.version),
      sessionId: null,
      beforeState: { state: String(before.state), version: Number(before.version) },
      afterState: {
        state: String(after.state),
        version: Number(after.version),
        actorRole: String(actor.roles[0] ?? ''),
      },
    });
    return String(after.id);
  }

  const id = randomUUID();
  const tokenHash = sha256(`inv_${randomBytes(24).toString('base64url')}`);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const ins = await db.run(
    `INSERT INTO guardian_invitation
      (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id,
       state, ${col}, note, accept_token_hash, expires_at, version)
     VALUES (?, ?, ?, NULL, ?, ?, ?, 'pending_school_approval', ?, ?, ?, ?, 1)`,
    [
      id,
      actor.tenantId,
      actor.schoolId,
      opts.guardianUserId,
      opts.studentId,
      actor.actorId,
      permVal(db, opts.permissions),
      opts.note,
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
  return id;
}

const UUID_TEXT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createImport(
  db: DbClient,
  actor: ActorContext,
  body: { csv: string; filename?: string | null },
): Promise<ImportJobDto> {
  const csv = typeof body.csv === 'string' ? body.csv : '';
  if (!csv.trim()) {
    throw new ApiError(400, 'IMPORT_CSV_EMPTY', 'CSV body is required');
  }

  const checksum = sha256(csv);
  const { headers, rows } = parseCsv(csv);
  const now = new Date().toISOString();

  try {
    assertSafeColumns(headers);
    for (const row of rows) {
      parsePermissions(normalizeRowFields(row.fields).permissions);
    }
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    const id = randomUUID();
    await db.run(
      `INSERT INTO import_job
        (id, tenant_id, school_id, created_by_user_id, source_filename, checksum_sha256,
         importer_version, status, csv_text, error_code, error_message, created_at, validated_at, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'rejected', ?, ?, ?, ?, ?, 1)`,
      [
        id,
        actor.tenantId,
        actor.schoolId,
        actor.actorId,
        body.filename ?? null,
        checksum,
        IMPORTER_VERSION,
        csv,
        e.code,
        e.message,
        now,
        now,
      ],
    );
    throw e;
  }

  const { classified, preview } = await classifyRows(db, actor, rows);
  const id = randomUUID();

  await db.transaction(async () => {
    await db.run(
      `INSERT INTO import_job
        (id, tenant_id, school_id, created_by_user_id, source_filename, checksum_sha256,
         importer_version, status, csv_text, preview_json, created_at, validated_at, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'validated', ?, ?, ?, ?, 1)`,
      [
        id,
        actor.tenantId,
        actor.schoolId,
        actor.actorId,
        body.filename ?? null,
        checksum,
        IMPORTER_VERSION,
        csv,
        jsonStore(preview),
        now,
        now,
      ],
    );

    for (const c of classified) {
      await db.run(
        `INSERT INTO import_row (id, import_job_id, row_number, raw_json, outcome, detail_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(),
          id,
          c.rowNumber,
          jsonStore(c.fields),
          c.outcome,
          jsonStore({ ...c.detail, permissions: c.permissions }),
        ],
      );
    }
  });

  return mapJob(await loadJob(db, actor, id));
}

export async function getImport(
  db: DbClient,
  actor: ActorContext,
  importId: string,
): Promise<ImportJobDto> {
  return mapJob(await loadJob(db, actor, importId));
}

export async function previewImport(
  db: DbClient,
  actor: ActorContext,
  importId: string,
): Promise<ImportJobDto> {
  const job = await loadJob(db, actor, importId);
  if (String(job.status) === 'rejected') {
    throw new ApiError(
      409,
      String(job.error_code ?? 'IMPORT_REJECTED'),
      String(job.error_message ?? 'Import was rejected'),
    );
  }
  if (!['validated', 'previewed', 'committed'].includes(String(job.status))) {
    throw new ApiError(409, 'IMPORT_NOT_READY', `Import status is ${job.status}`);
  }

  const { rows } = parseCsv(String(job.csv_text));
  const { classified, preview } = await classifyRows(db, actor, rows);
  const now = new Date().toISOString();
  const nextVersion = Number(job.version) + 1;
  const nextStatus = String(job.status) === 'committed' ? 'committed' : 'previewed';

  await db.transaction(async () => {
    await db.run(
      `UPDATE import_job SET status = ?, preview_json = ?, validated_at = ?, version = ?
       WHERE id = ? AND version = ?`,
      [nextStatus, jsonStore(preview), now, nextVersion, importId, Number(job.version)],
    );
    await db.run(`DELETE FROM import_row WHERE import_job_id = ?`, [importId]);
    for (const c of classified) {
      await db.run(
        `INSERT INTO import_row (id, import_job_id, row_number, raw_json, outcome, detail_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(),
          importId,
          c.rowNumber,
          jsonStore(c.fields),
          c.outcome,
          jsonStore({ ...c.detail, permissions: c.permissions }),
        ],
      );
    }
  });

  return mapJob(await loadJob(db, actor, importId));
}

export async function commitImport(
  db: DbClient,
  actor: ActorContext,
  importId: string,
): Promise<ImportJobDto> {
  const job = await loadJob(db, actor, importId);

  if (String(job.status) === 'rejected') {
    throw new ApiError(
      409,
      String(job.error_code ?? 'IMPORT_REJECTED'),
      String(job.error_message ?? 'Cannot commit rejected import'),
    );
  }

  if (String(job.status) === 'committed') {
    return mapJob(job, { idempotentReplay: true });
  }

  // Idempotent by (school, checksum): return the already-committed job.
  // Do NOT mark this job committed — unique index import_job_committed_checksum_uidx.
  const prior = await db.get<Record<string, unknown>>(
    `SELECT id FROM import_job
     WHERE school_id = ? AND checksum_sha256 = ? AND status = 'committed' AND id <> ?
     LIMIT 1`,
    [actor.schoolId, String(job.checksum_sha256), importId],
  );
  if (prior) {
    return mapJob(await loadJob(db, actor, String(prior.id)), { idempotentReplay: true });
  }

  if (!['validated', 'previewed'].includes(String(job.status))) {
    throw new ApiError(409, 'IMPORT_NOT_READY', `Import status is ${job.status}`);
  }

  const { rows } = parseCsv(String(job.csv_text));
  const { classified } = await classifyRows(db, actor, rows);
  const now = new Date().toISOString();

  const result: CommitResultDto = {
    studentCreates: 0,
    studentUpdates: 0,
    relationshipReviewsCreated: 0,
    noops: 0,
    conflicts: 0,
    invitationIds: [],
    checksumSha256: String(job.checksum_sha256),
    importerVersion: IMPORTER_VERSION,
    missingRowsAreNotDeletions: true,
  };

  await db.transaction(async () => {
    await db.run(`DELETE FROM import_row WHERE import_job_id = ?`, [importId]);

    for (const c of classified) {
      let invitationId: string | null = null;
      let outcome = c.outcome;
      const detail: Record<string, unknown> = { ...c.detail };

      if (c.outcome === 'conflict' || c.outcome === 'error' || c.outcome === 'skip') {
        if (c.outcome === 'conflict') result.conflicts++;
        await db.run(
          `INSERT INTO import_row (id, import_job_id, row_number, raw_json, outcome, detail_json)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [randomUUID(), importId, c.rowNumber, jsonStore(c.fields), outcome, jsonStore(detail)],
        );
        continue;
      }

      let studentId: string | null =
        typeof c.detail.studentId === 'string' ? c.detail.studentId : null;

      if (c.outcome === 'student_create' || c.detail.willCreateStudent) {
        studentId = randomUUID();
        await db.run(
          `INSERT INTO student
            (id, tenant_id, school_id, external_id, display_name, classroom_id, active, version)
           VALUES (?, ?, ?, ?, ?, ?, TRUE, 1)`,
          [
            studentId,
            actor.tenantId,
            actor.schoolId,
            c.fields.student_external_id,
            c.fields.student_display_name,
            c.fields.classroom_id || null,
          ],
        );
        result.studentCreates++;
        outcome = 'student_create';
        detail.studentId = studentId;
      } else if (c.outcome === 'student_update' && studentId) {
        const sets: string[] = [];
        const params: Array<string | null> = [];
        if (c.fields.student_display_name) {
          sets.push('display_name = ?');
          params.push(c.fields.student_display_name);
        }
        if (c.fields.classroom_id !== undefined && c.fields.classroom_id !== '') {
          sets.push('classroom_id = ?');
          params.push(c.fields.classroom_id);
        }
        if (sets.length) {
          sets.push('version = version + 1');
          params.push(studentId);
          await db.run(`UPDATE student SET ${sets.join(', ')} WHERE id = ?`, params);
          result.studentUpdates++;
        }
      }

      const wantsReview =
        Boolean(c.detail.relationshipReview) || c.outcome === 'relationship_review';

      if (wantsReview && studentId) {
        // Never auto-activate — pending school review only (SEC-013 pattern).
        const guardianUserId = await ensureGuardianUser(db, actor, c.fields);
        const rel = await db.get<{ id: string; permissions_json: string }>(
          `SELECT id, ${permsCol(db)} AS permissions_json
           FROM guardian_student_relationship
           WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?
             AND (effective_to IS NULL OR effective_to > ?)`,
          [actor.schoolId, guardianUserId, studentId, now],
        );
        const current = rel ? parseStringArray(rel.permissions_json) : null;
        if (rel && current && samePerms(current, c.permissions)) {
          detail.relationshipUnchanged = true;
          if (outcome === 'relationship_review') {
            outcome = 'noop';
            result.noops++;
          }
        } else {
          invitationId = await createPendingInvitation(db, actor, {
            guardianUserId,
            studentId,
            permissions: c.permissions,
            note: `P2-017 synthetic CSV import ${importId} row ${c.rowNumber}`,
          });
          result.relationshipReviewsCreated++;
          result.invitationIds.push(invitationId);
          detail.invitationId = invitationId;
          detail.code = 'RELATIONSHIP_PERMISSION_REVIEW_REQUIRED';
          if (outcome === 'noop') outcome = 'relationship_review';
        }
      } else if (outcome === 'noop') {
        result.noops++;
      }

      await db.run(
        `INSERT INTO import_row
          (id, import_job_id, row_number, raw_json, outcome, detail_json, invitation_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(),
          importId,
          c.rowNumber,
          jsonStore(c.fields),
          outcome,
          jsonStore(detail),
          invitationId,
        ],
      );
    }

    await db.run(
      `UPDATE import_job
       SET status = 'committed', commit_result_json = ?, preview_json = ?,
           committed_at = ?, version = version + 1
       WHERE id = ?`,
      [
        jsonStore(result),
        jsonStore({
          studentCreates: result.studentCreates,
          studentUpdates: result.studentUpdates,
          relationshipReviews: result.relationshipReviewsCreated,
          noops: result.noops,
          conflicts: result.conflicts,
          errors: 0,
          skips: 0,
          missingRowsAreNotDeletions: true,
        }),
        now,
        importId,
      ],
    );
  });

  return mapJob(await loadJob(db, actor, importId));
}
