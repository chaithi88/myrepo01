/** P2-108s addition (A): Architect code-read note "invitation approve doesn't check accepted_at".
 * Independent probe (RG Security), synthetic/local only, no product code. Records what approve does on an invitation
 * that was never accepted, per initial state (pending_school_approval default / pending_guardian_approval / proposed),
 * and asserts only the safety invariants (no 5xx, <=1 relationship, token dead after decide, accept-then-approve control).
 * PROBE_DRIVER=sqljs|pglite|pg (pg = throwaway TCP 127.0.0.1:55883 via probe-db). */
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
const note = (s: string) => console.log(`PROBE[${DRIVER}] ${s}`);
const code = (r: any) => { try { return `${r.statusCode}/${r.json()?.code ?? 'ok'}`; } catch { return `${r.statusCode}/non-json`; } };
let raw: any, app: any; const ADMIN = IDS.userOakAdmin; const summary: Record<string, string> = {};
const cnt = async (sql: string, p: unknown[] = []) => Number((await raw.get(sql, p))?.c ?? 0);
async function guardian() {
  const id = randomUUID();
  await raw.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-108s guardian', ?)`, [id, `${id.slice(-12)}@synthetic.invalid`]);
  await raw.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
  return id;
}
const post = (url: string, actor: string, body: unknown) => app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object });
const get = (url: string, actor: string) => app.inject({ method: 'GET', url, headers: authHeaders(actor, IDS.schoolOak) });
async function create(state?: string) {
  const g = await guardian(); const body: any = { guardianUserId: g, studentId: IDS.studentAlice, note: 'P2-108s synthetic' };
  if (state) body.state = state;
  const r = await post('/v1/invitations', ADMIN, body); assert.equal(r.statusCode, 201, r.body);
  const j = r.json(); return { id: String(j.invitationId), token: String(j.acceptToken), g, createdState: String(j.state) };
}
async function st(inv: { id: string; g: string }) {
  const r = await raw.get(`SELECT state, version, accepted_at FROM guardian_invitation WHERE id = ?`, [inv.id]);
  const rels = await cnt(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id = ?`, [inv.g]);
  return { state: String(r.state), version: Number(r.version), accepted: r.accepted_at != null, rels };
}
const sees = async (g: string) => { const r = await get('/v1/relationships', g); return `${r.statusCode}/listsAlice=${r.body.includes(IDS.studentAlice)}`; };

describe(`P2-108s approve-without-accept (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => { raw = await openProbeDb(R, DRIVER, seedSyntheticFixture); app = await buildApp(raw); await app.ready(); });
  after(async () => { await app?.close(); await raw?.close(); await probeDrop(); note(`SUMMARY ${JSON.stringify(summary)}`); });

  for (const s0 of [undefined, 'pending_guardian_approval', 'proposed']) {
    const label = s0 ?? 'default(pending_school_approval)';
    it(`A ${label}: approve with NO accept -> record outcome; token dead afterwards; <=1 rel; no 5xx`, async () => {
      const inv = await create(s0); const pre = await st(inv); const seesBefore = await sees(inv.g);
      const ap = await post(`/v1/invitations/${inv.id}/approve`, ADMIN, { expectedVersion: pre.version }); const s1 = await st(inv);
      const seesAfter = await sees(inv.g);
      const acc = await post('/v1/invitations/accept', inv.g, { token: inv.token }); const s2 = await st(inv);
      note(`A ${label}: created state=${inv.createdState} accepted=${pre.accepted} guardianSees=${seesBefore}; approve(no accept) -> ${code(ap)} state=${s1.state} accepted=${s1.accepted} rels=${s1.rels} guardianSees=${seesAfter}; later accept with original token -> ${code(acc)} rels=${s2.rels} state=${s2.state}`);
      summary[`A-${label}`] = `approveNoAccept=${code(ap)} state=${s1.state} accepted=${s1.accepted} rels=${s1.rels} sees=${seesAfter} laterAccept=${code(acc)}`;
      assert.ok(ap.statusCode < 500 && acc.statusCode < 500); assert.ok(s2.rels <= 1);
      if (ap.statusCode === 200) { assert.equal(s1.rels, 1); assert.equal(acc.statusCode, 409); assert.equal(s2.rels, 1); assert.equal(s2.accepted, false); }
      else { assert.equal(s1.rels, 0); }
    });
  }
  it('B control: accept then approve -> 200, rel 1', async () => {
    const inv = await create(); const acc = await post('/v1/invitations/accept', inv.g, { token: inv.token }); const a = await st(inv);
    const ap = await post(`/v1/invitations/${inv.id}/approve`, ADMIN, { expectedVersion: a.version }); const b = await st(inv);
    note(`B accept -> ${code(acc)} state=${a.state} v=${a.version}; approve -> ${code(ap)} state=${b.state} rels=${b.rels}`);
    summary.B = `accept=${code(acc)} approve=${code(ap)} rels=${b.rels}`;
    assert.equal(code(acc), '200/ok'); assert.equal(code(ap), '200/ok'); assert.equal(b.rels, 1);
  });
  it('C deny with NO accept -> record; token dead afterwards', async () => {
    const inv = await create(); const dn = await post(`/v1/invitations/${inv.id}/deny`, ADMIN, { expectedVersion: 1 }); const acc = await post('/v1/invitations/accept', inv.g, { token: inv.token }); const s = await st(inv);
    note(`C deny(no accept) -> ${code(dn)}; later accept -> ${code(acc)} state=${s.state} rels=${s.rels}`); summary.C = `deny=${code(dn)} laterAccept=${code(acc)} rels=${s.rels}`;
    assert.equal(s.rels, 0); assert.equal(acc.statusCode, 409);
  });
});
