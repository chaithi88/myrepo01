import type { Database } from 'sql.js';

/**
 * P2-042e: additive column upgrade for an EXISTING sql.js SQLite file.
 *
 * database/sqlite/schema.sqlite.sql declares every column inside CREATE TABLE IF NOT EXISTS, so a
 * file created before a migration keeps the old table shape when the schema is re-applied. SQLite
 * has no ADD COLUMN IF NOT EXISTS, so each column is checked with PRAGMA table_info and added only
 * when missing. Additive only: no DROP, no table rewrite, no UPDATE/DELETE of rows. Idempotent.
 *
 * Each entry mirrors a Postgres `ADD COLUMN IF NOT EXISTS` in database/migrations (nullable, or
 * NOT NULL with the same DEFAULT as the migration). SQLite types follow schema.sqlite.sql.
 * A test asserts every ADD COLUMN in database/migrations is listed here.
 */
export type SqliteAdditiveColumn = {
  migration: string;
  table: string;
  column: string;
  /** Column definition after the name, valid for SQLite ALTER TABLE ... ADD COLUMN. */
  definition: string;
};

export const SQLITE_ADDITIVE_COLUMNS: readonly SqliteAdditiveColumn[] = [
  // 0002 W1-006 observation metadata
  { migration: '0002', table: 'observation', column: 'plate_jurisdiction', definition: 'TEXT' },
  { migration: '0002', table: 'observation', column: 'simulation_mode', definition: 'INTEGER NOT NULL DEFAULT 1' },
  { migration: '0002', table: 'observation', column: 'loop_occupied', definition: 'INTEGER' },
  { migration: '0002', table: 'observation', column: 'visit_id', definition: 'TEXT REFERENCES vehicle_visit(id)' },
  { migration: '0002', table: 'observation', column: 'association_conflict', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { migration: '0002', table: 'observation', column: 'metadata_json', definition: 'TEXT' },
  // 0006 P2-014 invitation accept token
  { migration: '0006', table: 'guardian_invitation', column: 'accept_token_hash', definition: 'TEXT' },
  { migration: '0006', table: 'guardian_invitation', column: 'expires_at', definition: 'TEXT' },
  { migration: '0006', table: 'guardian_invitation', column: 'accepted_at', definition: 'TEXT' },
  // 0009 P2-029a pickup plan cancel reason
  { migration: '0009', table: 'pickup_plan_change_request', column: 'cancel_reason', definition: 'TEXT' },
  // 0011 P2-031b exceptions API
  { migration: '0011', table: 'membership', column: 'version', definition: 'INTEGER NOT NULL DEFAULT 1' },
  { migration: '0011', table: 'exception_case', column: 'reason', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'version', definition: 'INTEGER NOT NULL DEFAULT 1' },
  { migration: '0011', table: 'exception_case', column: 'student_id', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'dismissal_id', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'visit_id', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'lane_id', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'family_label', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'restriction_detail', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'evidence_summary', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'policy_summary', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'prior_actions_json', definition: "TEXT NOT NULL DEFAULT '[]'" },
  { migration: '0011', table: 'exception_case', column: 'allowed_resolutions_json', definition: "TEXT NOT NULL DEFAULT '[]'" },
  { migration: '0011', table: 'exception_case', column: 'evidence_refs_json', definition: "TEXT NOT NULL DEFAULT '[]'" },
  { migration: '0011', table: 'exception_case', column: 'secondary_reviewer_required', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { migration: '0011', table: 'exception_case', column: 'secondary_reviewer_user_id', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'resolution', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'resolved_at', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'opened_at', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'actor_id', definition: 'TEXT' },
  { migration: '0011', table: 'exception_case', column: 'actor_role', definition: 'TEXT' },
  { migration: '0011', table: 'audit_event', column: 'before_state', definition: 'TEXT' },
  { migration: '0011', table: 'audit_event', column: 'after_state', definition: 'TEXT' },
  { migration: '0011', table: 'audit_event', column: 'session_id', definition: 'TEXT' },
  // 0012 P2-039 idempotency response status
  { migration: '0012', table: 'idempotency_record', column: 'response_status', definition: 'INTEGER NOT NULL DEFAULT 0' },
  // 0013 P2-042 session close
  { migration: '0013', table: 'exception_case', column: 'delegation_id', definition: 'TEXT' },
  { migration: '0013', table: 'student_dismissal', column: 'held_responsible_staff_id', definition: 'TEXT' },
  // 0014 P2-042d B1 resolution proposal
  { migration: '0014', table: 'exception_secondary_approval', column: 'proposal_id', definition: 'TEXT' },
  { migration: '0014', table: 'exception_secondary_approval', column: 'proposal_revision', definition: 'INTEGER' },
  // 0015 P2-050b dismissal hold/retain detail
  { migration: '0015', table: 'student_dismissal', column: 'hold_disposition', definition: 'TEXT' },
  { migration: '0015', table: 'student_dismissal', column: 'hold_reason', definition: 'TEXT' },
  { migration: '0015', table: 'student_dismissal', column: 'retain_safe_disposition', definition: 'TEXT' },
  { migration: '0015', table: 'student_dismissal', column: 'retain_responsible_staff_id', definition: 'TEXT' },
  // 0017 P2-077 guardian arrival (visit_party actor_role / source)
  { migration: '0017', table: 'visit_party', column: 'actor_role', definition: 'TEXT' },
  { migration: '0017', table: 'visit_party', column: 'source', definition: 'TEXT' },
  // 0018 P2-088 release_reservation party (guardian path + recorded visit_party binding).
  // NOTE: an EXISTING pre-0018 sql.js file keeps delegation_id NOT NULL (SQLite cannot drop NOT NULL
  // without a table rebuild, which this additive helper never does), so guardian-path reserve fails
  // closed there (constraint error, nothing written) until the file is recreated. Fresh files use
  // schema.sqlite.sql (nullable + XOR CHECK).
  { migration: '0019', table: 'release_reservation', column: 'invalidated_release_commit_id', definition: 'TEXT' },
  { migration: '0019', table: 'release_reservation', column: 'invalidated_at', definition: 'TEXT' },
  { migration: '0018', table: 'release_reservation', column: 'guardian_user_id', definition: 'TEXT REFERENCES app_user(id)' },
  { migration: '0018', table: 'release_reservation', column: 'visit_party_id', definition: 'TEXT REFERENCES visit_party(id)' },
  // 0020 P2-131b other_method (fresh files also have table CHECKs in schema.sqlite.sql).
  { migration: '0020', table: 'student_dismissal', column: 'other_method', definition: 'TEXT' },
];

const IDENT = /^[a-z_][a-z0-9_]*$/;

function tableColumns(db: Database, table: string): Set<string> | null {
  if (!IDENT.test(table)) throw new Error(`invalid table identifier: ${table}`);
  const stmt = db.prepare(`PRAGMA table_info(${table})`);
  const names = new Set<string>();
  try {
    while (stmt.step()) names.add(String(stmt.getAsObject().name));
  } finally {
    stmt.free();
  }
  return names.size ? names : null;
}

/**
 * Add any missing additive column to tables that already exist. Tables that do not exist yet are
 * skipped (CREATE TABLE IF NOT EXISTS creates them with every column). Must run BEFORE the schema
 * file is applied so that indexes in schema.sqlite.sql that name an additive column
 * (e.g. guardian_invitation_accept_token_hash_uidx) find it on an old file.
 * Returns the columns it added, as "table.column".
 */
export function applySqliteAdditiveColumns(
  db: Database,
  columns: readonly SqliteAdditiveColumn[] = SQLITE_ADDITIVE_COLUMNS,
): string[] {
  const added: string[] = [];
  const cache = new Map<string, Set<string> | null>();
  for (const col of columns) {
    if (!IDENT.test(col.column)) throw new Error(`invalid column identifier: ${col.column}`);
    if (!cache.has(col.table)) cache.set(col.table, tableColumns(db, col.table));
    const existing = cache.get(col.table);
    if (!existing || existing.has(col.column)) continue;
    db.run(`ALTER TABLE ${col.table} ADD COLUMN ${col.column} ${col.definition}`);
    existing.add(col.column);
    added.push(`${col.table}.${col.column}`);
  }
  return added;
}
