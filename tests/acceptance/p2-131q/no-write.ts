/**
 * P2-131q no-write DB assertions (QA-owned). Compare table snapshots.
 * Used on refusal paths and INV-DISP-1 / INV-REVERT-1 probes.
 * Tests never UPDATE/DELETE product rows to "make close work".
 */
import type { Harness } from './harness.ts';

const TABLES = [
  'student_dismissal',
  'visit',
  'visit_student',
  'batch',
  'release_reservation',
  'visit_party',
  'driver_verification',
  'delegation',
  'exception_case',
  'signal_command',
  'pickup_plan',
] as const;

export type TableSnapshot = {
  at: string;
  counts: Record<string, number>;
  hashes: Record<string, string>;
};

async function count(h: Harness, table: string): Promise<number> {
  const row = await h.db.get<{ n: string | number }>(`SELECT count(*)::text AS n FROM ${table}`);
  return Number(row?.n ?? 0);
}

async function fingerprint(h: Harness, table: string): Promise<string> {
  // Deterministic text dump of all rows (column order is table order). JSON-ish via::text per row.
  const rows = await h.db.all<Record<string, unknown>>(`SELECT * FROM ${table}`);
  return JSON.stringify(rows);
}

export async function snapshotTables(h: Harness): Promise<TableSnapshot> {
  const counts: Record<string, number> = {};
  const hashes: Record<string, string> = {};
  for (const t of TABLES) {
    try {
      counts[t] = await count(h, t);
      hashes[t] = await fingerprint(h, t);
    } catch (e) {
      // Table may not exist on a given schema; record the error string so a later change is visible.
      counts[t] = -1;
      hashes[t] = `ERR:${(e as Error).message}`;
    }
  }
  return { at: new Date().toISOString(), counts, hashes };
}

export function assertNoWrites(before: TableSnapshot, after: TableSnapshot, allowed: string[] = []): void {
  const allow = new Set(allowed);
  const changed: string[] = [];
  for (const t of TABLES) {
    if (allow.has(t)) continue;
    if (before.counts[t] !== after.counts[t] || before.hashes[t] !== after.hashes[t]) changed.push(t);
  }
  if (changed.length) {
    throw new Error(`P2-131q no-write assertion failed; unexpected writes in: ${changed.join(', ')}`);
  }
}
