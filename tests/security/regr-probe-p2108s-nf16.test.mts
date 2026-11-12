/** ADAPT P2-125s Q5 @ a2227ecb: B approve-x3 without accept → 0 winners (all INVITATION_NOT_ACCEPTED). Assertions otherwise unchanged. */
/** P2-108s NF-16 fix recheck (RG Security). Real concurrent HTTP injects, NO hooks. Asserts the P2-107 invariants:
 * per round exactly one winner (200), every loser 409 (never 5xx, never a second 200), invitation state and relationship rows
 * consistent (active <=> exactly 1 active relationship; denied/expired/pending => 0), never >1 active row for the pair.
 *  A approve || deny            (N2 rounds, order alternated)      B approve x3 distinct keys (N3 rounds)
 *  E approve || deny || approve (N3 rounds)                        F accept || deny (N2)   G accept || approve(v1) (N2)
 *  H accept || accept same token (N2)                              I approve || deny || lazy-expiring read across expiry (N2)
 * Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite|pg. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2125s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./regr-probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const N2 = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 6));
const N3 = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 4));
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let db: any, app: any; const ADMIN = IDS.userOakAdmin; const ADMIN2 = randomUUID(); const RCC = IDS.userOakRcc;
const post = (url: string, actor: string, body: unknown, key = randomUUID()) => app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload: body as object });
const get = (url: string, actor: string) => app.inject({ method: 'GET', url, headers: authHeaders(actor, IDS.schoolOak) });
async function guardian() { const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-108s nf16 guardian', ?)`, [id, `${id.slice(-12)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]); return id; }
async function create() { const g = await guardian(); const r = await post('/v1/invitations', ADMIN, { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-108s nf16' }); assert.equal(r.statusCode, 201, r.body); return { id: String(r.json().invitationId), g, token: String(r.json().acceptToken) }; }
const decide = (id: string, d: 'approve' | 'deny', actor: string, v = 1) => post(`/v1/invitations/${id}/${d}`, actor, { expectedVersion: v });
const accept = (v: { g: string; token: string }) => post('/v1/invitations/accept', v.g, { token: v.token });
const rels = (g: string) => db.all(`SELECT id, effective_to FROM guardian_student_relationship WHERE guardian_user_id = ?`, [g]);
const inv = (id: string) => db.get(`SELECT state, version, accepted_at FROM guardian_invitation WHERE id = ?`, [id]);
const totals: Record<string, string> = {};

/** Run one race scenario and judge every round against the invariants. winners: expected number of 200s (1). */
async function race(name: string, rounds: number, fire: (v: any, i: number) => Promise<any[]>, opts: { prep?: (v: any) => Promise<void>; winners?: number } = {}) {
  const h: Record<string, number> = {}; let five = 0, multi200 = 0, zero200 = 0, nonActiveWithRel = 0, activeWithout = 0, dupActive = 0; const bad: string[] = [];
  for (let i = 0; i < rounds; i++) {
    const v = await create(); if (opts.prep) await opts.prep(v);
    const rs = await fire(v, i);
    for (const r of rs) { h[code(r)] = (h[code(r)] ?? 0) + 1; if (r.statusCode >= 500) five++; }
    const n200 = rs.filter((r) => r.statusCode === 200).length; if (n200 > 1) multi200++; if (n200 === 0) zero200++;
    const s = await inv(v.id); const rr = await rels(v.g); const act = rr.filter((x: any) => x.effective_to == null).length;
    if (s.state !== 'active' && act > 0) nonActiveWithRel++;
    if (s.state === 'active' && act !== 1) activeWithout++;
    if (act > 1) dupActive++;
    const losersOk = rs.every((r) => r.statusCode === 200 || r.statusCode === 409);
    if (!losersOk || (opts.winners === -1 ? n200 > 1 : n200 !== (opts.winners ?? 1)) || (s.state !== 'active' && act > 0) || act > 1 || (s.state === 'active' && act !== 1)) bad.push(`#${i} ${rs.map(code).join(',')} state=${s.state} v=${s.version} activeRels=${act}`);
  }
  const line = `${name} rounds=${rounds} histogram=${JSON.stringify(h)} 5xx=${five} rounds>1x200=${multi200} rounds0x200=${zero200} nonActiveInviteWithActiveRel=${nonActiveWithRel} activeInviteWithout1Rel=${activeWithout} duplicateActiveRels=${dupActive} bad=${JSON.stringify(bad.slice(0, 6))}`;
  note(line); totals[name] = `5xx=${five} multi200=${multi200} nonActiveRel=${nonActiveWithRel} dup=${dupActive} bad=${bad.length}`;
  return { five, multi200, nonActiveWithRel, dupActive, bad, h };
}
function judge(x: Awaited<ReturnType<typeof race>>) {
  assert.equal(x.five, 0, '5xx'); assert.equal(x.multi200, 0, 'more than one 200'); assert.equal(x.nonActiveWithRel, 0, 'active relationship on a non-active invitation');
  assert.equal(x.dupActive, 0, 'duplicate active relationships'); assert.deepEqual(x.bad, []);
  assert.ok(Object.keys(x.h).every((k) => /^(200|409)\//.test(k)), `only 200/409 expected: ${JSON.stringify(x.h)}`);
}

describe(`P2-108s NF-16 fix recheck (${DRIVER}) N2=${N2} N3=${N3}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-108s admin2', ?)`, [ADMIN2, `${ADMIN2.slice(-12)}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ADMIN2, JSON.stringify(['school_admin'])]);
    app = await buildApp(db); await app.ready(); });
  after(async () => { note(`SUMMARY ${JSON.stringify(totals)}`); await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard', async () => { if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } });
  it(`A approve || deny x2, ${N2} rounds`, async () => judge(await race('A approve||deny', N2, (v, i) => Promise.all(i % 2 ? [decide(v.id, 'approve', ADMIN), decide(v.id, 'deny', ADMIN2)] : [decide(v.id, 'deny', ADMIN2), decide(v.id, 'approve', ADMIN)]))));
  it(`B approve x3 distinct keys, ${N3} rounds`, async () => judge(await race('B approve x3', N3, (v) => Promise.all([decide(v.id, 'approve', ADMIN), decide(v.id, 'approve', ADMIN2), decide(v.id, 'approve', ADMIN)]), { winners: 0 })));
  it(`E approve || deny || approve x3, ${N3} rounds`, async () => judge(await race('E approve||deny||approve', N3, (v) => Promise.all([decide(v.id, 'approve', ADMIN), decide(v.id, 'deny', ADMIN2), decide(v.id, 'approve', ADMIN2)]))));
  it(`F accept || deny x2, ${N2} rounds (X3 accept gate under real concurrency)`, async () => judge(await race('F accept||deny', N2, (v, i) => Promise.all(i % 2 ? [accept(v), decide(v.id, 'deny', ADMIN2)] : [decide(v.id, 'deny', ADMIN2), accept(v)]))));
  it(`G accept || approve(expectedVersion 1) x2, ${N2} rounds`, async () => judge(await race('G accept||approve', N2, (v, i) => Promise.all(i % 2 ? [accept(v), decide(v.id, 'approve', ADMIN)] : [decide(v.id, 'approve', ADMIN), accept(v)]))));
  it(`H accept || accept same token x2, ${N2} rounds`, async () => judge(await race('H accept||accept', N2, (v) => Promise.all([accept(v), accept(v)]))));
  it(`I approve || deny || lazy-expiring read fired across the expiry instant, ${N2} rounds`, async () => {
    // Here 0 winners is legal (expired first); a winner must have decided before expiry.
    const x = await race('I approve||deny||expire', N2, async (v, i) => {
      const E = Date.now() + 40; await db.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, [new Date(E).toISOString(), v.id]);
      const at = (ms: number, f: () => Promise<any>) => sleep(Math.max(0, E + ms - Date.now())).then(f); const j = -((i * 3) % 25) + 3;
      const rs = await Promise.all([at(j, () => decide(v.id, 'approve', ADMIN)), at(-j, () => decide(v.id, 'deny', ADMIN2)), at(0, () => get('/v1/relationships/pending', RCC))]);
      return rs.slice(0, 2);
    }, { winners: -1 });
    judge(x); // 0 winners legal here (expired first); at most 1 winner and state/relationship consistency still required
  });
});
