/**
 * TASK-P2-042g — driver-neutral test reads.
 * sql.js stores outbox payloads in `payload_json TEXT`; Postgres/PGlite in `payload JSONB`
 * (returned as an object). Column introspection uses PRAGMA on sql.js and
 * information_schema on Postgres/PGlite. Test-only; no product behavior.
 */
import type { DbClient } from '../../src/db/client.js';

function parsePayload(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') return JSON.parse(raw) as Record<string, unknown>;
  return (raw ?? {}) as Record<string, unknown>;
}

/** Parsed outbox payloads for one event type, oldest first (insertion order). */
export async function outboxPayloads(db: DbClient, eventType: string): Promise<Record<string, unknown>[]> {
  const col = db.driver === 'sqljs' ? 'payload_json' : 'payload';
  const rows = await db.all<{ payload: unknown }>(
    `SELECT ${col} AS payload FROM outbox_event WHERE event_type = ?`,
    [eventType],
  );
  return rows.map((r) => parsePayload(r.payload));
}

/** Column names of a table on either driver. */
export async function tableColumns(db: DbClient, table: string): Promise<string[]> {
  if (db.driver === 'sqljs') {
    const rows = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
    return rows.map((r) => r.name);
  }
  const rows = await db.all<{ name: string }>(
    `SELECT column_name AS name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = ?`,
    [table],
  );
  return rows.map((r) => r.name);
}

/** Which of the given table names exist, on either driver. */
export async function existingTables(db: DbClient, names: string[]): Promise<string[]> {
  if (names.length === 0) return [];
  const marks = names.map(() => '?').join(', ');
  const sql =
    db.driver === 'sqljs'
      ? `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${marks})`
      : `SELECT table_name AS name FROM information_schema.tables
         WHERE table_schema = current_schema() AND table_name IN (${marks})`;
  const rows = await db.all<{ name: string }>(sql, names);
  return rows.map((r) => r.name);
}
