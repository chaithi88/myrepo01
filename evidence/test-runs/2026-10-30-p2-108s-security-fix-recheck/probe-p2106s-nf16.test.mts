/** P2-106s NF-16 anatomy (RG Security, resumed run Oct 30). Invitation approve is check-then-write:
 * guardianService.decideInvitation reads the invitation (SELECT), checks expiry/state/version, then in a transaction runs
 * `UPDATE guardian_invitation ... WHERE id = ? AND version = ?` WITHOUT checking RunResult.changes and INSERTs the
 * relationship anyway. This probe uses NO hooks (real concurrent HTTP injects only) and records:
 *  A  approve || deny (two admins, same expectedVersion): rounds where the invitation ends 'denied' but an active
 *     relationship exists, and what that relationship lets the guardian do (GET /v1/relationships, POST /v1/delegations).
 *  B  approve x3 (distinct keys): anatomy of the extra rows (distinct ids/effective_from, effective_to NULL => separate
 *     ACTIVE rows, not a reactivation), invitation version bumps, and what a later invite/list does with them.
 * Synthetic/local only, not product code. PROBE_DRIVER=sqljs|pglite|pg. */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2108s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const { buildApp } = await import(`${R}/src/app.ts`);
const { authHeaders } = await import(`${R}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const N2 = Number(process.env.PROBE_N2 ?? (DRIVER === 'pg' ? 24 : 6));
const N3 = Number(process.env.PROBE_N3 ?? (DRIVER === 'pg' ? 12 : 4));
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
let db: any, app: any; const ADMIN = IDS.userOakAdmin; const ADMIN2 = randomUUID();
const post = (url: string, actor: string, body: unknown, key = randomUUID()) => app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload: body as object });
const get = (url: string, actor: string) => app.inject({ method: 'GET', url, headers: authHeaders(actor, IDS.schoolOak) });
async function guardian() { const id = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-106s nf16 guardian', ?)`, [id, `${id.slice(-12)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]); return id; }
async function create() { const g = await guardian(); const r = await post('/v1/invitations', ADMIN, { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-106s nf16' }); assert.equal(r.statusCode, 201, r.body); return { id: String(r.json().invitationId), g }; }
const decide = (id: string, d: 'approve' | 'deny', actor: string) => post(`/v1/invitations/${id}/${d}`, actor, { expectedVersion: 1 });
const rels = (g: string) => db.all(`SELECT id, source, effective_from, effective_to, restriction_ref FROM guardian_student_relationship WHERE guardian_user_id = ? ORDER BY effective_from`, [g]);
const inv = (id: string) => db.get(`SELECT state, version, decided_by_user_id FROM guardian_invitation WHERE id = ?`, [id]);
function delBody() { const now = Date.now(); const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  return { studentId: IDS.studentAlice, schoolDate: d, windowStart: new Date(now - 3600_000).toISOString(), windowEnd: new Date(now + 3 * 3600_000).toISOString(), delegateName: 'P2-106s nf16 delegate', delegateContact: '+15555551066', consentAcknowledged: true }; }

describe(`P2-106s NF-16 anatomy (${DRIVER}) N2=${N2} N3=${N3}`, { concurrency: 1 }, () => {
  before(async () => { db = await openProbeDb(R, DRIVER, seedSyntheticFixture);
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-106s admin2', ?)`, [ADMIN2, `${ADMIN2.slice(-12)}@synthetic.invalid`]);
    await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, ADMIN2, JSON.stringify(['school_admin'])]);
    app = await buildApp(db); await app.ready(); });
  after(async () => { await app?.close(); await db?.close(); await probeDrop(); });

  it('T0 guard', async () => { if (DRIVER === 'pg') { const p = await db.get(`SELECT inet_server_port() AS p, current_database() AS d`); note(`T0 port=${p.p} db=${p.d}`); assert.notEqual(Number(p.p), 5432); assert.ok(!/rideguard_cloud/.test(p.d)); } });

  it(`A approve || deny, no hooks, ${N2} rounds: denied invitation with an active relationship`, async () => {
    const h: Record<string, number> = {}; let both200 = 0, deniedWithRel = 0, five = 0; let shown = 0;
    for (let i = 0; i < N2; i++) {
      const v = await create(); const rs = await Promise.all(i % 2 ? [decide(v.id, 'approve', ADMIN), decide(v.id, 'deny', ADMIN2)] : [decide(v.id, 'deny', ADMIN2), decide(v.id, 'approve', ADMIN)]);
      for (const r of rs) { h[code(r)] = (h[code(r)] ?? 0) + 1; if (r.statusCode >= 500) five++; }
      if (rs.every((r: any) => r.statusCode === 200)) both200++;
      const s = await inv(v.id); const rr = await rels(v.g);
      if (s.state === 'denied' && rr.length > 0) { deniedWithRel++;
        if (shown < 2) { shown++;
          const l = await get('/v1/relationships', v.g); const d = await post('/v1/delegations', v.g, delBody());
          const audit = await db.all(`SELECT action, outcome FROM audit_event WHERE entity_id = ? ORDER BY created_at`, [v.id]).catch(() => []);
          note(`A #${i} invitation state=${s.state} v=${s.version} decidedBy=${s.decided_by_user_id === ADMIN2 ? 'ADMIN2(deny)' : 'ADMIN(approve)'}; rels=${JSON.stringify(rr.map((x: any) => ({ eff_to: iso(x.effective_to), restr: x.restriction_ref, src: x.source })))}; approve body.state=${rs.find((r: any) => r.request?.url?.includes?.('approve'))?.json?.()?.state ?? '?'}; guardian GET /v1/relationships -> ${l.statusCode} listsAlice=${l.body.includes(IDS.studentAlice)}; guardian POST /v1/delegations(Alice) -> ${code(d)}; audit=${JSON.stringify(audit)}`); } }
    }
    note(`A rounds=${N2} histogram=${JSON.stringify(h)} 5xx=${five} both200=${both200} deniedInvitationWithActiveRelationship=${deniedWithRel}`);
    assert.equal(deniedWithRel, 0, `NF-16: ${deniedWithRel}/${N2} rounds ended 'denied' with an active guardian relationship`);
  });

  it(`B approve x3 (distinct keys), no hooks, ${N3} rounds: anatomy of extra relationship rows`, async () => {
    const h: Record<string, number> = {}; let five = 0, dupRounds = 0; const shapes: string[] = []; let followUp = '';
    for (let i = 0; i < N3; i++) {
      const v = await create(); const rs = await Promise.all([decide(v.id, 'approve', ADMIN), decide(v.id, 'approve', ADMIN2), decide(v.id, 'approve', ADMIN)]);
      for (const r of rs) { h[code(r)] = (h[code(r)] ?? 0) + 1; if (r.statusCode >= 500) five++; }
      const rr = await rels(v.g); const s = await inv(v.id);
      if (rr.length > 1) { dupRounds++;
        const ids = new Set(rr.map((x: any) => x.id)).size; const effs = new Set(rr.map((x: any) => iso(x.effective_from))).size; const active = rr.filter((x: any) => x.effective_to == null).length;
        shapes.push(`#${i} rows=${rr.length} distinctIds=${ids} distinctEffectiveFrom=${effs} activeRows(effective_to NULL)=${active} invitation v=${s.version} state=${s.state} 200s=${rs.filter((r: any) => r.statusCode === 200).length}`);
        if (!followUp) { const l = await get('/v1/relationships', v.g); const again = await post('/v1/invitations', ADMIN, { guardianUserId: v.g, studentId: IDS.studentAlice });
          const aliceEntries = (() => { try { const j = l.json(); const arr = Array.isArray(j) ? j : (j.items ?? j.relationships ?? []); return arr.filter((x: any) => JSON.stringify(x).includes(IDS.studentAlice)).length; } catch { return -1; } })();
          followUp = `guardian GET /v1/relationships -> ${l.statusCode} entriesForAlice=${aliceEntries}; new invitation for same guardian+student -> ${code(again)}`; } }
    }
    note(`B rounds=${N3} histogram=${JSON.stringify(h)} 5xx=${five} roundsWithExtraRows=${dupRounds}`); for (const x of shapes) note(`B ${x}`); if (followUp) note(`B follow-up ${followUp}`);
    note(`B reading: an UPDATE ... WHERE version=? that matched 0 rows still INSERTs; the unique key (school,guardian,student,effective_from) only blocks same-millisecond inserts (=> 23505 => 500); different-millisecond inserts become additional ACTIVE rows (no reactivation path exists: no product UPDATE of guardian_student_relationship).`);
    assert.equal(five, 0); assert.equal(dupRounds, 0);
  });
});
