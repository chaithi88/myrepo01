/**
 * TASK-P2-045 QA harness (QA-owned, tests/ only).
 *
 * Runs the real cloud-api app (buildApp, the same app src/index.ts serves) on a real
 * 127.0.0.1 HTTP port with a FRESH sql.js file DB (driver forced to sqljs; never the
 * 5432 demo Postgres). All assertions go over HTTP with signed-synthetic Bearer tokens.
 * The DB handle is used only for (a) inserting distinct QA synthetic identities,
 * (b) fixture rows that have no API route (visit exited / batch rows), documented per use,
 * and (c) read-only backend-state checks.
 *
 * userOakRcc is never modified. No seed --force / --reset. Synthetic data only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.ts';
import { IDS } from '../../../services/cloud-api/src/db/ids.ts';
import { buildApp } from '../../../services/cloud-api/src/app.ts';
import { mintSyntheticToken } from '../../../services/cloud-api/src/auth/syntheticToken.ts';

export { IDS };

/** Distinct QA identities (P2-045 prefix ...4045xx). Never seeded; inserted into the isolated DB only. */
export const QA = {
  adminA: '33333333-3333-4333-8333-333333404501', // school_admin (closer)
  adminB: '33333333-3333-4333-8333-333333404502', // school_admin (independent approver)
  proposer: '33333333-3333-4333-8333-333333404503', // exception_operator (proposer)
  reviewer: '33333333-3333-4333-8333-333333404504', // exception_operator (independent approver)
  creator: '33333333-3333-4333-8333-333333404505', // exception_operator (case creator)
  owner: '33333333-3333-4333-8333-333333404506', // exception_operator (case owner)
  rccOnly: '33333333-3333-4333-8333-333333404507', // rcc_operator only (NOT userOakRcc)
  pickupOnly: '33333333-3333-4333-8333-333333404508', // pickup_staff only
  heldStaff: '33333333-3333-4333-8333-333333404509', // pickup_staff named responsible for held students
  resolver: '33333333-3333-4333-8333-333333404510', // exception_operator used for resolve attempts
} as const;

export const QA_ROLES: Record<string, string[]> = {
  [QA.adminA]: ['school_admin'],
  [QA.adminB]: ['school_admin'],
  [QA.proposer]: ['exception_operator'],
  [QA.reviewer]: ['exception_operator'],
  [QA.creator]: ['exception_operator'],
  [QA.owner]: ['exception_operator'],
  [QA.rccOnly]: ['rcc_operator'],
  [QA.pickupOnly]: ['pickup_staff'],
  [QA.heldStaff]: ['pickup_staff'],
  [QA.resolver]: ['exception_operator'],
};

export interface Harness {
  db: DbClient;
  baseUrl: string;
  dbPath: string;
  close: () => Promise<void>;
}

export async function insertQaUser(db: DbClient, id: string, roles: string[], name?: string) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    id,
    name ?? `P2-045 QA ${roles.join('+')} ${id.slice(-4)}`,
    `qa${id.slice(-6)}@synthetic.invalid`,
  ]);
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
  );
}

export async function startHarness(opts: { port: number; dbPath: string }): Promise<Harness> {
  fs.mkdirSync(path.dirname(opts.dbPath), { recursive: true });
  if (fs.existsSync(opts.dbPath)) fs.rmSync(opts.dbPath); // fresh file (QA-owned path, never the demo DB)
  const db = await openCloudDb({ driver: 'sqljs', filePath: opts.dbPath, seed: seedSyntheticFixture });
  for (const [id, roles] of Object.entries(QA_ROLES)) await insertQaUser(db, id, roles);
  const app = await buildApp(db);
  await app.listen({ port: opts.port, host: '127.0.0.1' });
  return {
    db,
    dbPath: opts.dbPath,
    baseUrl: `http://127.0.0.1:${opts.port}`,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}

export interface ApiResult {
  status: number;
  body: any;
  code: string | undefined;
}

export function makeCaller(baseUrl: string) {
  return async function call(
    method: string,
    urlPath: string,
    actorId: string,
    body?: unknown,
    opts: { schoolId?: string; idem?: string } = {},
  ): Promise<ApiResult> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${mintSyntheticToken(actorId)}`,
      'x-school-id': opts.schoolId ?? IDS.schoolOak,
      'idempotency-key': opts.idem ?? randomUUID(),
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, body: json, code: json?.code };
  };
}

export async function count(db: DbClient, sql: string, params: unknown[] = []): Promise<number> {
  const row = await db.get<{ c: number }>(sql, params as never);
  return Number(row?.c ?? 0);
}

/** Append a row to a JSONL results log for the evidence SUMMARY (actual vs expected). */
export function record(file: string, row: Record<string, unknown>) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n');
}
