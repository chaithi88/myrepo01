/** P2-115s OBS-13 spy detail: list EVERY SQL statement issued while POST /v1/delegations/:id/commit-consumption handles a malformed
 * reservationId (empty / not-uuid), to show which reads precede the 422 (auth/membership vs domain/idempotency). Synthetic/local only.
 * v2: first run (logs *.v1-*.log) asserted ZERO idempotency_record reads too and failed: the generic idempotency replay LOOKUP (read-only,
 * keyed actor+route+key) runs before validation. Strict assert kept on DOMAIN tables; idempotency reads are listed + counted, writes asserted 0. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT!;
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs'; let db: any, app: any;
describe(`P2-115s OBS-13 spy (${DRIVER})`, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });
  it('statements before the 422', async () => {
    const del = String((await db.get(`SELECT id FROM delegation LIMIT 1`)).id);
    const orig = { get: db.get.bind(db), all: db.all.bind(db), run: db.run.bind(db) }; let log: string[] = [];
    for (const m of ['get', 'all', 'run'] as const) db[m] = (sql: string, p?: any[]) => { log.push(`${m}: ${sql.replace(/\s+/g, ' ').slice(0, 110)}`); return (orig as any)[m](sql, p); };
    const res: string[] = [];
    try { for (const v of ['', 'not-a-uuid']) { log = []; const key = randomUUID(); const r = await app.inject({ method: 'POST', url: `/v1/delegations/${del}/commit-consumption`, headers: authHeaders(IDS.userOakRcc, IDS.schoolOak, key), payload: { reservationId: v } });
      const lines = [...log]; Object.assign(db, orig); const idem = Number((await db.get(`SELECT COUNT(*) AS n FROM idempotency_record WHERE key = ?`, [key])).n);
      for (const m of ['get', 'all', 'run'] as const) db[m] = (sql: string, p?: any[]) => { log.push(`${m}: ${sql.replace(/\s+/g, ' ').slice(0, 110)}`); return (orig as any)[m](sql, p); };
      res.push(`'${v}': ${r.statusCode}/${r.json().code} idemRows=${idem} statements=${lines.length} idemReads=${lines.filter((l) => /idempotency_record/.test(l) && /^get|^all/.test(l)).length} idemWrites=${lines.filter((l) => /idempotency_record/.test(l) && /^run/.test(l)).length}`); lines.forEach((l, i) => res.push(`   ${i + 1}. ${l}`));
      console.log(`PROBE[${DRIVER}] MSPY partial ::\n${res.join('\n')}`); assert.equal(r.statusCode, 422); assert.equal(lines.filter((l) => /idempotency_record/.test(l) && /^run/.test(l)).length, 0); assert.equal(idem, 0); assert.equal(lines.filter((l) => /release_reservation|delegation|visit_party|student_dismissal|vehicle_visit|qr_presentation|advisory/i.test(l)).length, 0, lines.join('\n')); } }
    finally { Object.assign(db, orig); }
    console.log(`PROBE[${DRIVER}] MSPY ::\n${res.join('\n')}`);
  });
});
