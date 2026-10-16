/** P2-061s independent security re-check probes (NEW-4/5/6). Synthetic/local only. Not product code.
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP Postgres via QA tcp-pg-harness; never 5432/rideguard_cloud).
 * Concurrency items (NEW-4/NEW-6) are real parallel HTTP requests; they are only meaningful on pg. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2079s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = (process.env.PROBE_DRIVER ?? 'sqljs') as string;
const ROUNDS = Number(process.env.PROBE_ROUNDS ?? 12);
const CONC = DRIVER === 'pg';
const U = (n: string) => `33333333-3333-4333-8333-3333336100${n}`;
const ADMIN = U('01'), PICKUP = U('02'), STAFF = U('03'), CREATOR = U('04'), PROP1 = U('05'), PROP2 = U('06'), OWNA = U('07'), OWNB = U('08'), REV1 = U('09'), REV2 = U('0a');
let db: any, app: any, seq = 0, exSession = '';
const inj = (m: string, url: string, a: string, body?: unknown) => app.inject({ method: m, url, headers: authHeaders(a, IDS.schoolOak, randomUUID()), payload: body as object });
const note = (s: string) => console.log(`PROBE[${DRIVER}] ` + s);
const cnt = async (sql: string, p: unknown[] = []) => Number((await db.get(sql, p))?.c ?? 0);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
async function user(id: string, roles: string[]) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'p2061s ' + id.slice(-2), `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)]);
}
async function session() {
  seq++; const d = new Date(Date.UTC(2027, 9, 1) + seq * 86400000).toISOString().slice(0, 10);
  const c = await inj('POST', '/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: d, mode: 'STANDARD', policyRevision: 1 });
  assert.equal(c.statusCode, 201, c.body); const id = c.json().sessionId;
  assert.equal((await inj('POST', `/v1/sessions/${id}/start`, ADMIN, { expectedVersion: 1 })).statusCode, 200); return id as string;
}
const ver = async (id: string) => Number((await db.get(`SELECT version FROM exception_case WHERE id = ?`, [id])).version);
async function newCase() {
  const r = await inj('POST', '/v1/exceptions', CREATOR, { sessionId: exSession, type: 'custody_restriction', severity: 'critical', reason: 'Synthetic P2-061s case.', ownerUserId: OWNA });
  assert.equal(r.statusCode, 201, r.body); return r.json().exceptionId as string;
}
async function propose(id: string, who = PROP1) {
  const r = await inj('POST', `/v1/exceptions/${id}/resolution-proposals`, who, { expectedVersion: await ver(id), proposedResolution: 'retain_missing_student' });
  assert.equal(r.statusCode, 201, r.body); return r.json().proposal.proposalId as string;
}
const state = async (id: string) => ({
  v: await ver(id),
  audits: await cnt(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [id]),
  outbox: await cnt(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ?`, [id]),
  props: await cnt(`SELECT COUNT(*) AS c FROM exception_resolution_proposal WHERE exception_id = ?`, [id]),
  appr: await cnt(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [id]),
  dupSv: await cnt(`SELECT COUNT(*) AS c FROM (SELECT state_version FROM audit_event WHERE entity_id = ? AND state_version IS NOT NULL GROUP BY state_version HAVING COUNT(*) > 1) d`, [id]),
  maxSv: Number((await db.get(`SELECT MAX(state_version) AS m FROM audit_event WHERE entity_id = ?`, [id]))?.m ?? 0),
  owner: String((await db.get(`SELECT owner_user_id FROM exception_case WHERE id = ?`, [id])).owner_user_id),
});
type Op = { name: string; kind: 'prop' | 'appr' | 'owner'; fire: (id: string, v: number, pid: string | null) => Promise<any> };
const P = (who: string): Op => ({ name: 'proposal', kind: 'prop', fire: (id, v) => inj('POST', `/v1/exceptions/${id}/resolution-proposals`, who, { expectedVersion: v, proposedResolution: 'retain_missing_student' }) });
const A = (who: string): Op => ({ name: 'approval', kind: 'appr', fire: (id, v, pid) => inj('POST', `/v1/exceptions/${id}/secondary-approvals`, who, { expectedVersion: v, proposalId: pid }) });
const O: Op = { name: 'owner', kind: 'owner', fire: (id, v) => inj('POST', `/v1/exceptions/${id}/owner`, ADMIN, { expectedVersion: v, ownerUserId: OWNB, reason: 'Synthetic P2-061s reassignment.' }) };

async function race(label: string, ops: Op[], needProposal: boolean) {
  const tally: Record<string, number> = {}; let fails = 0;
  for (let i = 1; i <= ROUNDS; i++) {
    const id = await newCase(); const pid = needProposal ? await propose(id) : null;
    const b = await state(id);
    const rs = await Promise.all(ops.map((o) => o.fire(id, b.v, pid)));
    const a = await state(id);
    const codes = rs.map(code); const ok = rs.map((r) => r.statusCode >= 200 && r.statusCode < 300);
    const wi = ok.indexOf(true); const w = wi >= 0 ? ops[wi] : null;
    const losers = codes.filter((_, j) => !ok[j]);
    const errs: string[] = [];
    if (ok.filter(Boolean).length !== 1) errs.push(`winners=${ok.filter(Boolean).length}`);
    if (!losers.every((c) => c === '409/STALE_VERSION')) errs.push(`losers=${losers.join(',')}`);
    if (rs.some((r) => r.statusCode >= 500)) errs.push('5xx');
    if (a.v !== b.v + 1) errs.push(`version ${b.v}->${a.v}`);
    if (a.dupSv !== 0) errs.push(`dupAuditSv=${a.dupSv}`);
    if (a.maxSv > b.v + 1) errs.push(`maxSv=${a.maxSv}`);
    if (a.props - b.props !== (w?.kind === 'prop' ? 1 : 0)) errs.push(`propsΔ=${a.props - b.props}`);
    if (a.appr - b.appr !== (w?.kind === 'appr' ? 1 : 0)) errs.push(`apprΔ=${a.appr - b.appr}`);
    if ((a.owner === OWNB) !== (w?.kind === 'owner')) errs.push(`owner=${a.owner.slice(-2)}`);
    if (a.outbox - b.outbox > 1) errs.push(`outboxΔ=${a.outbox - b.outbox}`);
    tally[codes.join('+')] = (tally[codes.join('+')] ?? 0) + 1;
    note(`${label} round ${i}: v=${b.v}->${a.v} codes=[${codes.join(', ')}] winner=${w?.name ?? 'none'} auditΔ=${a.audits - b.audits} outboxΔ=${a.outbox - b.outbox} propsΔ=${a.props - b.props} apprΔ=${a.appr - b.appr} dupSv=${a.dupSv} ${errs.length ? 'FAIL ' + errs.join(' ') : 'ok'}`);
    if (errs.length) fails++;
  }
  note(`${label} SUMMARY rounds=${ROUNDS} fails=${fails} tally=${JSON.stringify(tally)}`);
  assert.equal(fails, 0);
}

describe(`P2-061s (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    if (DRIVER === 'pg') { const g = await db.get(`SELECT current_database() AS d, inet_server_port() AS p`); note(`connected db=${g.d} port=${g.p}`); assert.notEqual(Number(g.p), 5432); assert.ok(!/rideguard_cloud/.test(g.d)); }
    await user(ADMIN, ['school_admin']); await user(PICKUP, ['pickup_staff']); await user(STAFF, ['classroom_staff']);
    for (const u of [CREATOR, PROP1, PROP2, OWNA, OWNB, REV1, REV2]) await user(u, ['exception_operator']);
    app = await buildApp(db); await app.ready(); exSession = await session();
  });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('NEW-4 proposal+owner', { skip: !CONC }, () => race('NEW-4 proposal+owner', [P(PROP2), O], true));
  it('NEW-4 approval+owner', { skip: !CONC }, () => race('NEW-4 approval+owner', [A(REV1), O], true));
  it('NEW-4 approval+approval', { skip: !CONC }, () => race('NEW-4 approval+approval', [A(REV1), A(REV2)], true));
  it('NEW-4 proposal+proposal', { skip: !CONC }, () => race('NEW-4 proposal+proposal', [P(PROP1), P(PROP2)], false));
  it('NEW-6 proposal+proposal+approval', { skip: !CONC }, () => race('NEW-6 proposal+proposal+approval', [P(PROP1), P(PROP2), A(REV1)], true));

  const values: [string, unknown][] = [['number', 12345], ['object', { id: STAFF }], ['array', [STAFF]], ['null', null], ['boolean', true]];
  async function dis(st: string) {
    const sid = await session(); const id = randomUUID();
    await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`, [id, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice, st]);
    return id;
  }
  const g = async () => [await cnt(`SELECT COUNT(*) AS c FROM audit_event`), await cnt(`SELECT COUNT(*) AS c FROM idempotency_record`), await cnt(`SELECT COUNT(*) AS c FROM outbox_event`)].join('/');
  const drow = async (id: string) => { const r = await db.get(`SELECT state, version FROM student_dismissal WHERE id = ?`, [id]); return `${r.state}@${Number(r.version)}`; };
  for (const [lbl, val] of values) it(`NEW-5 retain responsibleStaffId ${lbl}`, async () => {
    const id = await dis('held'); const b = await g();
    const r = await inj('POST', `/v1/dismissals/${id}/retain`, PICKUP, { expectedVersion: 1, reason: 'Synthetic', responsibleStaffId: val, safeDisposition: 'office' });
    const a = await g(); note(`NEW-5 retain responsibleStaffId=${lbl} -> ${code(r)} audit/idem/outbox ${b} -> ${a} row=${await drow(id)}`);
    assert.ok(r.statusCode < 500); assert.equal(code(r), val === null ? '400/RESPONSIBLE_STAFF_REQUIRED' /* null == omitted; observed, recorded */ : '422/RESPONSIBLE_STAFF_INVALID'); assert.equal(a, b); assert.equal(await drow(id), 'held@1');
  });
  for (const field of ['reason', 'safeDisposition'] as const) for (const [lbl, val] of values.filter((v) => v[0] !== 'null')) it(`NEW-5 retain ${field} ${lbl}`, async () => {
    const id = await dis('held'); const b = await g();
    const r = await inj('POST', `/v1/dismissals/${id}/retain`, PICKUP, { expectedVersion: 1, reason: 'Synthetic', responsibleStaffId: STAFF, safeDisposition: 'office', [field]: val });
    const a = await g(); note(`NEW-5 retain ${field}=${lbl} -> ${code(r)} writes ${b} -> ${a} row=${await drow(id)}`);
    assert.ok(r.statusCode < 500); assert.equal(r.statusCode, 422); assert.equal(a, b); assert.equal(await drow(id), 'held@1');
  });
  for (const field of ['reason', 'safeDisposition', 'responsibleStaffId'] as const) for (const [lbl, val] of values.filter((v) => v[0] !== 'null')) it(`NEW-5 hold ${field} ${lbl}`, async () => {
    const id = await dis('ready_for_pickup'); const b = await g();
    const r = await inj('POST', `/v1/dismissals/${id}/hold`, PICKUP, { expectedVersion: 1, [field]: val });
    const a = await g(); note(`NEW-5 hold ${field}=${lbl} -> ${code(r)} writes ${b} -> ${a} row=${await drow(id)}`);
    assert.ok(r.statusCode < 500, r.body);
    if (field === 'responsibleStaffId') { assert.equal(code(r), '422/RESPONSIBLE_STAFF_INVALID'); assert.equal(a, b); } // P2-061b parity
    if (field === 'reason') { assert.equal(code(r), '422/VALIDATION'); assert.equal(a, b); }
  });
});
