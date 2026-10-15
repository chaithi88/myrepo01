/** P2-061: NEW-6 root cause on throwaway pg — parallel proposal|proposal, capturing the raw driver error behind any 500. */
import { randomUUID } from 'node:crypto';
import { openProbeDb, probeDrop } from './probe-db.mts';
const R = process.env.PROBE_ROOT!;
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const db: any = await openProbeDb(R, 'pg', seedSyntheticFixture);
const errs: string[] = [];
const run = db.run.bind(db);
db.run = async (sql: string, p?: unknown[]) => { try { return await run(sql, p); } catch (e: any) { errs.push(`${e.code ?? '?'} ${e.constraint ?? ''} ${String(e.message).slice(0, 90)}`); throw e; } };
const ADMIN = randomUUID(), OPS = [randomUUID(), randomUUID(), randomUUID()];
for (const [id, r] of [[ADMIN, 'school_admin'], ...OPS.map((o) => [o, 'exception_operator'])] as [string, string][]) {
  await run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'P2-061', `${id.slice(-8)}@synthetic.invalid`]);
  await run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify([r])]);
}
const app = await buildApp(db); await app.ready();
const inj = (url: string, a: string, body: object) => app.inject({ method: 'POST', url, headers: authHeaders(a, IDS.schoolOak, randomUUID()), payload: body });
const s = await inj('/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: '2027-11-02', mode: 'STANDARD', policyRevision: 1 });
const sid = s.json().sessionId; await inj(`/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 });
const out: string[] = [];
for (let i = 0; i < 12; i++) {
  const c = await inj('/v1/exceptions', OPS[0], { sessionId: sid, type: 'custody_restriction', severity: 'critical', reason: 'Synthetic P2-061.', ownerUserId: OPS[1] });
  const id = c.json().exceptionId; const v = (await db.get('SELECT version FROM exception_case WHERE id = ?', [id])).version;
  const rs = await Promise.all([0, 1, 2].map(() => inj(`/v1/exceptions/${id}/resolution-proposals`, OPS[2], { expectedVersion: Number(v), proposedResolution: 'retain_missing_student' })));
  out.push(rs.map((r) => `${r.statusCode}/${r.json().code ?? 'ok'}`).join('|'));
}
const tally = (a: string[]) => [...new Set(a)].map((o) => `${o} x${a.filter((z) => z === o).length}`).join('; ');
console.log(`# NEW6 proposal|proposal|proposal x12: ${tally(out)}`);
console.log(`# NEW6 raw driver errors: ${errs.length ? tally(errs) : 'none'}`);
await app.close(); await db.close?.(); await probeDrop();
