/** P2-125s5 C11 canonical audit ids (helpers copied from p2-125s5-obs10). Original OBS-10 header: the per-student release advisory key is lower-cased (studentReleaseLockKey).
 * K (pg only, deterministic): an external pg session holds pg_advisory_xact_lock(hashtext(LOWER key)); a request carrying the
 *   UPPER-case student id must BLOCK until that session commits (same lock). Routes: party reserve (path id), delegation reserve (body id),
 *   guardian-arrival (body id). Positive control: lower-case request blocks too. At control 23f16cb2 the UPPER request does not block (gap).
 * R (all drivers): UPPER vs lower reserve races on the same student (+ commits): no 5xx/40P01, at most one committed release per round. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { DRIVER, ROOT, IDS, J, RCC, VER, OAK, note, openCtx, closeCtx, db, cm, post, check, finding, na, setMode, count, sleep, no5xx, newGuardian, H, SEED_SCHOOL_DATE } from '../p2-125s2/r2-lib.mts';
const SESS = IDS.sessionOakEnhanced;
// seed student ids are all digits (upper == lower): use a synthetic HEX student so the UPPER variant really differs
const X = 'abcdefab-cdef-4abc-8def-abcdefabcd05'; const XU = X.toUpperCase();
const lowerKey = `rg:p2-115b:student-release:${OAK}:${X}`;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
async function mkStudentX() { const j = await db().get(`SELECT classroom_id FROM student WHERE id=?`, [J]);
  await db().run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?,?,?,?,?,?)`, [X, IDS.tenant, OAK, 'SYN-S5-X', 'S5 Hex Synthetic', j.classroom_id]); }
async function visitX() { await db().run(`DELETE FROM release_reservation WHERE student_id=?`, [X]); await db().run(`DELETE FROM student_dismissal WHERE student_id=?`, [X]);
  const visit = randomUUID(), dis = randomUUID(), g = await newGuardian(X);
  await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, SESS]);
  await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, X]);
  await db().run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`, [dis, IDS.tenant, OAK, SESS, X, visit]);
  return { visit, dis, g }; }
async function fixture(kind: 'guardian' | 'delegate' | 'bare') { const v = await visitX(); let del: string | null = null;
  if (kind === 'guardian') { const r = await post(`/v1/visits/${v.visit}/guardian-arrival`, VER, { studentId: X, guardianUserId: v.g }); if (r.statusCode !== 200) throw new Error(`arrival ${cm(r)}`); }
  if (kind === 'delegate') { del = randomUUID(); const tok = `tok-${randomUUID()}`;
    await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'S5X','x',?,?,?,?,1,'active',1)`, [del, IDS.tenant, OAK, X, SEED_SCHOOL_DATE, iso(-3600_000), iso(86400_000), v.g]);
    await db().run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), del, H(tok)]);
    const r = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: v.visit }); if (r.statusCode !== 200 || js(r)?.valid !== true) throw new Error(`validate ${cm(r)}`); }
  return { ...v, del }; }
const resP = (v: string, stu: string) => post(`/v1/visits/${v}/students/${stu}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
const resD = (v: string, del: string, stu: string) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: stu, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const commitP = (rid: string) => post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {});
const js = (r: any) => { try { return r.json(); } catch { return {}; } };

const commitD = (del: string, rid: string) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid });
const UUID_ANY = /[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/g;
/** true if the text contains a UUID with at least one UPPER-case hex letter (all-digit seed ids are case-neutral) */
const hasUpperUuid = (t: string) => (t.match(UUID_ANY) ?? []).some((u) => /[A-F]/.test(u));
describe(`P2-125s5 C11 canonical audit ids [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); await mkStudentX(); });
  after(async () => { await closeCtx('s5-c11'); });
  it('C11: UPPER-case client ids (path/body) never land in audit_event; every reserve/commit audit uses canonical ids', async () => {
    const a0 = await count(`SELECT COUNT(*) AS c FROM audit_event`, []); const acts: string[] = [];
    // party route reserve with UPPER path student id, then neutral commit with UPPER reservation id
    const g = await fixture('guardian'); const r1 = await resP(g.visit, XU); acts.push(`resP UPPER ${cm(r1)}`);
    if (r1.statusCode < 300) { const rid = String(js(r1).reservationId); const c1 = await commitP(rid.toUpperCase()); acts.push(`commitP UPPER rid ${cm(c1)}`); }
    // delegation route: reserve lower, commit with UPPER reservation id in body and UPPER delegation path id
    const d = await fixture('delegate'); const r2 = await resD(d.visit, d.del!, X); acts.push(`resD lower ${cm(r2)}`);
    if (r2.statusCode < 300) { const rid = String(js(r2).reservationId); const c2 = await commitD(d.del!.toUpperCase(), rid.toUpperCase()); acts.push(`commitD UPPER del+rid ${cm(c2)}`);
      if (c2.statusCode >= 300) { const c3 = await commitD(d.del!, rid); acts.push(`commitD lower ${cm(c3)}`); } }
    const d2 = await fixture('delegate'); const r3 = await resD(d2.visit, d2.del!, XU); acts.push(`resD UPPER body ${cm(r3)}`);
    const d3 = await fixture('delegate'); const r4 = await post(`/v1/delegations/${d3.del!.toUpperCase()}/reserve-release`, RCC, { studentId: X, sessionId: SESS, visitId: d3.visit.toUpperCase(), authorizationRevision: 1, edgeEpoch: 1 }); acts.push(`resD UPPER path del + UPPER visit ${cm(r4)}`);
    const rows = await db().all(`SELECT action, entity_id, before_state, after_state FROM audit_event ORDER BY recorded_at`, []);
    const fresh = rows.slice(a0); const upper = fresh.filter((r: any) => hasUpperUuid(`${r.entity_id} ${r.before_state ?? ''} ${r.after_state ?? ''}`));
    const relByRoute = (r: any) => { try { return JSON.parse(String(r.after_state ?? '{}')).partyType ?? '?'; } catch { return '?'; } };
    const rel = fresh.filter((r: any) => /^release\./.test(String(r.action)));
    const relX = rel.filter((r: any) => String(r.after_state ?? '').includes(X));
    note(`C11 actions: ${acts.join(' | ')}; new audit rows=${fresh.length} release.*=${rel.length} [${rel.map((r: any) => `${r.action}/${relByRoute(r)}`).join(',')}]`);
    finding('C11', `no UPPER-case UUID in any new audit row (entity_id/before/after) (${upper.length})`, upper.length === 0, JSON.stringify(upper).slice(0, 600));
    finding('C11', `release.* audit rows carry the canonical lower-case student id (${relX.length}/${rel.length})`, rel.length > 0 && relX.length === rel.length, JSON.stringify(rel).slice(0, 600));
  });
});
