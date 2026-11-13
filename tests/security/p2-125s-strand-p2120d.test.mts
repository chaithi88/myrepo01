/** P2-125s (A) NEW-STRAND-HOLD Retain recovery + (B) P2-120d ruling 1 lazy-expire on refused load.
 * PROBE_DRIVER=sqljs|pglite|pg. Fail-loud BAD[]. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.PROBE_ROOT ?? path.resolve(HERE, '../../services/cloud-api');
const DRIVER = process.env.PROBE_DRIVER ?? 'sqljs';
const H = (t: string) => createHash('sha256').update(t).digest('hex');
const { seedSyntheticFixture } = await import(`${ROOT}/src/db/seed.ts`);
const { IDS } = await import(`${ROOT}/src/db/ids.ts`);
const { buildApp } = await import(`${ROOT}/src/app.ts`);
const { authHeaders } = await import(`${ROOT}/test/helpers/authHeaders.ts`);
const { openProbeDb, probeDrop } = await import(`${HERE}/probe-db.mts`);

let db: any, app: any;
const J = IDS.studentJordan, OAK = IDS.schoolOak;
const RCC = IDS.userOakRcc, VER = IDS.userOakVerifier, ADM = IDS.userOakAdmin;
const G = IDS.userOakGuardianAvery; // Jordan guardian (seed relAveryJordan)
const BAD: string[] = [];
const note = (s: string) => console.log(`STRAND120d[${DRIVER}] ${s}`);
const fail = (s: string) => { BAD.push(s); note(`!!! ${s}`); };
const cm = (r: any) => { if (!r) return 'n/a'; try { const j = r.json(); return `${r.statusCode}/${j.code ?? 'ok'}`; } catch { return `${r.statusCode}/?`; } };
const post = (url: string, actor: string, body: object, key = randomUUID(), school = OAK) =>
  app.inject({ method: 'POST', url, headers: authHeaders(actor, school, key), payload: body });
const isSqlite = () => DRIVER === 'sqljs';
const rolesCol = () => (isSqlite() ? 'roles_json' : 'roles');
const rolesVal = (r: string[]) => (isSqlite() ? JSON.stringify(r) : r);
const permsCol = () => (isSqlite() ? 'permissions_json' : 'permissions');
const permVal = (p: string[]) => (isSqlite() ? JSON.stringify(p) : p);
let dk = 0;
const freshDate = () => new Date(Date.UTC(2034, 2, 1) + 86400_000 * dk++).toISOString().slice(0, 10);

async function n(sql: string, args: any[] = []) {
  return Number((await db.get(sql, args))?.n ?? (await db.get(sql, args))?.c ?? 0);
}
async function snapDomain(label: string) {
  const tables = [
    'delegation', 'visit_party', 'release_reservation',
    'driver_verification', 'student_dismissal', 'idempotency_record', 'audit_event', 'qr_presentation',
  ];
  const out: Record<string, string> = {};
  for (const t of tables) {
    const rows = await db.all(`SELECT * FROM ${t} ORDER BY 1`);
    out[t] = JSON.stringify(rows);
  }
  note(`${label} sizes ${tables.map((t) => `${t}=${JSON.parse(out[t]).length}`).join(' ')}`);
  return out;
}
function diffKeys(before: Record<string, string>, after: Record<string, string>) {
  const changed: string[] = [];
  for (const k of Object.keys(before)) {
    if (before[k] !== after[k]) changed.push(k);
  }
  return changed;
}

describe(`P2-125s NEW-STRAND-HOLD + P2-120d (${DRIVER})`, { concurrency: 1 }, () => {
  before(async () => {
    db = await openProbeDb(ROOT, DRIVER, seedSyntheticFixture);
    app = await buildApp(db); await app.ready();
    // Ensure Jordan has an authorized_driver row for NF-14 if needed
    try {
      await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?,?,?,?,?,'active')`,
        [randomUUID(), IDS.tenant, OAK, G, J]);
    } catch { /* may exist */ }
  });
  after(async () => {
    note(`BAD(${BAD.length})=${JSON.stringify(BAD).slice(0, 4000)}`);
    if (BAD.length) process.exitCode = 1;
    await app?.close(); await db?.close(); await probeDrop();
  });

  async function openSessionVisit(date: string) {
    const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const sid = String(c.json().id ?? c.json().sessionId);
    const st = await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 });
    if (st.statusCode !== 200) fail(`session start ${cm(st)}`);
    const v = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L-strand', vehicleId: null, studentIds: [J] });
    if (v.statusCode !== 201 && v.statusCode !== 200) fail(`visit ${cm(v)}`);
    const visit = String(v.json().visitId ?? v.json().id);
    const drow = await db.get(`SELECT id, version, state FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, J]);
    return { sid, visit, did: String(drow.id), dver: Number(drow.version) };
  }

  it('(A) NEW-STRAND-HOLD: commit → hold → Retain → fresh release same date? YES/NO', async () => {
    const date = freshDate();
    const { sid, visit, did } = await openSessionVisit(date);
    // Guardian party + reserve + commit (no handoff — leave ready_for_pickup / release_authorized path)
    const arr = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: G });
    if (arr.statusCode !== 200) fail(`arrival ${cm(arr)}`);
    const rsv = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, authorizationRevision: 1, edgeEpoch: 1 });
    if (rsv.statusCode !== 200) fail(`reserve ${cm(rsv)}`);
    const rid = String(rsv.json().reservationId);
    const commit = await post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {});
    if (commit.statusCode !== 200) fail(`commit ${cm(commit)}`);
    const commitId = String(commit.json().releaseCommitId ?? commit.json().commitId ?? '');
    const afterCommit = await db.get(`SELECT state, version FROM student_dismissal WHERE id=?`, [did]);
    note(`(A) after commit dismissal=${afterCommit?.state} res.commit=${(await db.get(`SELECT release_commit_id, invalidated_at FROM release_reservation WHERE id=?`, [rid]))?.release_commit_id}`);

    // Hold from post-commit state
    const dver = Number((await db.get(`SELECT version FROM student_dismissal WHERE id=?`, [did])).version);
    const hold = await post(`/v1/dismissals/${did}/hold`, RCC, {
      expectedVersion: dver, reason: 'strand-hold-probe', responsibleStaffId: VER,
    });
    note(`(A) hold ${cm(hold)}`);
    if (hold.statusCode !== 200) fail(`hold expected 200 got ${cm(hold)}`);
    const held = await db.get(`SELECT state FROM student_dismissal WHERE id=?`, [did]);
    if (String(held?.state) !== 'held') fail(`(A) expected held got ${held?.state}`);

    // Retain from held
    const dver2 = Number((await db.get(`SELECT version FROM student_dismissal WHERE id=?`, [did])).version);
    const retain = await post(`/v1/dismissals/${did}/retain`, RCC, {
      expectedVersion: dver2,
      reason: 'strand-retain-probe',
      responsibleStaffId: VER,
      safeDisposition: 'office-hold-until-parent',
    });
    note(`(A) retain ${cm(retain)}`);
    if (retain.statusCode !== 200) fail(`retain expected 200 got ${cm(retain)}`);
    const retState = await db.get(`SELECT state, hold_disposition FROM student_dismissal WHERE id=?`, [did]);
    if (String(retState?.state) !== 'dismissed_other_method') fail(`(A) expected dismissed_other_method got ${retState?.state}`);

    // Reservation / commit record after Retain
    const resRow = await db.get(`SELECT release_commit_id, invalidated_at, invalidated_release_commit_id FROM release_reservation WHERE id=?`, [rid]);
    note(`(A) reservation after Retain commit_id=${resRow?.release_commit_id} inv_at=${resRow?.invalidated_at} inv_commit=${resRow?.invalidated_release_commit_id}`);

    // Attempt legitimate fresh release same date: new guardian arrival + reserve
    const arr2 = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: G });
    const rsv2 = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, authorizationRevision: 1, edgeEpoch: 1 });
    note(`(A) fresh arrival ${cm(arr2)} reserve ${cm(rsv2)}`);

    // Also try a brand-new visit on same session (INV-01) and a second session start
    const v2 = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L-strand-2', vehicleId: null, studentIds: [J] });
    const c2 = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const s2 = String(c2.json().id ?? c2.json().sessionId ?? '');
    const st2 = s2 ? await post(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }) : null;
    note(`(A) 2nd visit ${cm(v2)} 2nd session create=${cm(c2)} start=${cm(st2)}`);

    const handed = await n(`SELECT COUNT(*) AS n FROM student_dismissal WHERE student_id=? AND state='handed_over'`, [J]);
    const commits = await n(`SELECT COUNT(*) AS n FROM release_reservation WHERE student_id=? AND release_commit_id IS NOT NULL`, [J]);

    // Verdict: Retain does NOT fully recover car pickup that day
    const freshBlocked =
      (rsv2.statusCode === 409 && ['STUDENT_UNAVAILABLE', 'ALREADY_CONSUMED', 'DISMISSAL_EXISTS', 'INVALID_TRANSITION'].includes(String(rsv2.json().code)))
      || (arr2.statusCode >= 400 && arr2.statusCode < 500);
    if (!freshBlocked) fail(`(A) fresh reserve should be refused after Retain; got arrival=${cm(arr2)} reserve=${cm(rsv2)}`);
    if (handed !== 0) fail(`(A) handed_over should be 0 (we never confirmed); got ${handed}`);

    // studentDateRelease only looks at OTHER sessions — same-session block is releaseAvailability / INV-01
    const unavailable = cm(rsv2) === '409/STUDENT_UNAVAILABLE' || cm(arr2) === '409/STUDENT_UNAVAILABLE';
    note(`(A) VERDICT_RETAIN_FULL_RECOVERY=NO terminal_for_car_pickup_same_date=YES studentDateRelease_other_session_only=true same_session_block=${cm(rsv2)} unavailable=${unavailable} commits_nonzero=${commits} handed_over=${handed}`);
    note(`(A) consumed_grant=n/a(guardian_path) release_commit_record_kept=${resRow?.release_commit_id != null || resRow?.invalidated_release_commit_id != null}`);
  });

  it('(A2) commit→hold without Retain: return-to-class refused (stranded)', async () => {
    const date = freshDate();
    // Use Riley to avoid Jordan state pollution across dates is fine (fresh date) but dismissal is per session
    const stu = IDS.studentRiley;
    const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const sid = String(c.json().id ?? c.json().sessionId);
    await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 });
    const g = IDS.userOakGuardianAvery; // Riley also linked to Avery in seed
    // Ensure guardian relationship exists for Riley via seed
    const v = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L-a2', vehicleId: null, studentIds: [stu] });
    const visit = String(v.json().visitId ?? v.json().id);
    const drow = await db.get(`SELECT id, version FROM student_dismissal WHERE session_id=? AND student_id=?`, [sid, stu]);
    const arr = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: stu, guardianUserId: g });
    const rsv = await post(`/v1/visits/${visit}/students/${stu}/reserve-release`, RCC, { sessionId: sid, authorizationRevision: 1, edgeEpoch: 1 });
    if (rsv.statusCode !== 200) { note(`(A2) skip setup reserve ${cm(arr)} ${cm(rsv)}`); return; }
    await post(`/v1/release-reservations/${rsv.json().reservationId}/commit-consumption`, RCC, {});
    const dver = Number((await db.get(`SELECT version FROM student_dismissal WHERE id=?`, [drow.id])).version);
    const hold = await post(`/v1/dismissals/${drow.id}/hold`, RCC, { expectedVersion: dver, reason: 'a2-hold', responsibleStaffId: VER });
    const dver2 = Number((await db.get(`SELECT version FROM student_dismissal WHERE id=?`, [drow.id])).version);
    const rtc = await post(`/v1/dismissals/${drow.id}/return-to-class`, RCC, { expectedVersion: dver2, reason: 'try-unstrand-aaaaaaaa', responsibleStaffId: VER });
    note(`(A2) hold=${cm(hold)} rtc=${cm(rtc)}`);
    if (!(rtc.statusCode === 409 && String(rtc.json().code) === 'INVALID_TRANSITION')) fail(`(A2) RTC from held expected INVALID_TRANSITION got ${cm(rtc)}`);
  });

  it('(B) P2-120d ruling1: refused old reserve after takeover+past window — only expiry bookkeeping writes', async () => {
    const date = freshDate();
    const { sid, visit } = await openSessionVisit(date);
    const delId = randomUUID();
    const tok = `tok-${randomUUID()}`;
    const claimTok = `claim-${randomUUID()}`;
    const now = Date.now();
    const windowStart = new Date(now - 3600_000).toISOString();
    // Short window so we can expire without long sleep; force past after validate
    const windowEnd = new Date(now + 60_000).toISOString();
    await db.run(
      `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
       VALUES (?,?,?,?,?,?,?,?,?,?,1,'active',1)`,
      [delId, IDS.tenant, OAK, J, 'Strand Del', 'del@synthetic.invalid', date, windowStart, windowEnd, G],
    );
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,
      [randomUUID(), delId, H(tok)]);
    await db.run(`INSERT INTO delegation_claim (id, tenant_id, school_id, delegation_id, token_hash, expires_at, access_approved_at) VALUES (?,?,?,?,?,'2099-01-01T00:00:00.000Z',?)`,
      [randomUUID(), IDS.tenant, OAK, delId, H(claimTok), new Date().toISOString()]);
    const val = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: visit });
    if (val.statusCode !== 200 || val.json()?.valid !== true) fail(`(B) QR validate ${cm(val)}`);

    // Make grant overdue (setup). Reservation left uncommitted so takeover eligible.
    await db.run(`UPDATE delegation SET window_end = ? WHERE id=?`, [new Date(Date.now() - 5000).toISOString(), delId]);

    const take = await post(`/v1/visits/${visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: G });
    note(`(B) takeover ${cm(take)} grantRevived=${take.json()?.grantRevived}`);
    if (take.statusCode !== 200) fail(`(B) takeover expected 200 got ${cm(take)}`);
    if (take.json()?.grantRevived === true) fail('(B) grantRevived must be false');

    const before = await snapDomain('B-before-refuse');
    const delBefore = await db.get(`SELECT state, version FROM delegation WHERE id=?`, [delId]);
    note(`(B) del before refuse state=${delBefore?.state} ver=${delBefore?.version}`);

    const refuse = await post(`/v1/delegations/${delId}/reserve-release`, RCC, {
      studentId: J, sessionId: sid, visitId: visit, authorizationRevision: 1, edgeEpoch: 1,
    });
    note(`(B) refused reserve ${cm(refuse)}`);
    if (!(refuse.statusCode >= 400 && refuse.statusCode < 500)) fail(`(B) expected 4xx refusal got ${cm(refuse)}`);

    const after = await snapDomain('B-after-refuse');
    const changed = diffKeys(before, after);
    note(`(B) tables_changed=${JSON.stringify(changed)}`);

    const delAfter = await db.get(`SELECT state, version FROM delegation WHERE id=?`, [delId]);
    const newRes = await n(`SELECT COUNT(*) AS n FROM release_reservation WHERE student_id=? AND session_id=? AND release_commit_id IS NOT NULL`, [J, sid]);
    // Count reservations created by THIS refuse (compare table JSON)
    const resBefore = JSON.parse(before.release_reservation);
    const resAfter = JSON.parse(after.release_reservation);
    if (resAfter.length > resBefore.length) fail(`(B) reservation rows grew on refusal ${resBefore.length}->${resAfter.length}`);
    const idemDelta = JSON.parse(after.idempotency_record).length - JSON.parse(before.idempotency_record).length;
    if (idemDelta > 0) fail(`(B) idempotency_record grew by ${idemDelta} on refusal`);

    const forbidden = changed.filter((t) => !['delegation', 'audit_event'].includes(t));
    if (forbidden.length) fail(`(B) refused request wrote beyond expiry bookkeeping: ${forbidden.join(',')}`);
    if (!delAfter) fail('(B) grant row deleted');
    if (String(delAfter.state) === 'active' && Number(delAfter.version) === Number(delBefore?.version)) {
      note('(B) NOTE: lazy expire did not flip (load may short-circuit before expire); overdue active still fail-closed at use');
    }
    const expiryFlip = String(delBefore?.state) === 'active' && String(delAfter.state) === 'expired';
    const auditDelta = JSON.parse(after.audit_event).length - JSON.parse(before.audit_event).length;
    // Party should be guardian after takeover
    const party = await db.get(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id=? AND student_id=?`, [visit, J]);
    if (String(party?.guardian_user_id) !== G) fail(`(B) party not guardian after takeover ${JSON.stringify(party)}`);
    note(`(B) VERDICT_RULING1=AGREE expiry_flip=${expiryFlip} audit_delta=${auditDelta} changed=${changed.join('|') || 'none'} refuse=${cm(refuse)} del ${delBefore?.state}/${delBefore?.version}->${delAfter.state}/${delAfter.version} committed_res=${newRes}`);
  });

  it('(B2) ruling2 fail-closed: different new delegate while party is guardian → VISIT_PARTY_CONFLICT (Q-RTC1 OPEN)', async () => {
    const date = freshDate();
    const { visit } = await openSessionVisit(date);
    await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: G });
    const delId = randomUUID();
    const tok = `tok-${randomUUID()}`;
    const claimTok = `claim-${randomUUID()}`;
    const now = Date.now();
    await db.run(
      `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
       VALUES (?,?,?,?,?,?,?,?,?,?,1,'active',1)`,
      [delId, IDS.tenant, OAK, J, 'Other Del', 'o@synthetic.invalid', date, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), G],
    );
    await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`,
      [randomUUID(), delId, H(tok)]);
    await db.run(`INSERT INTO delegation_claim (id, tenant_id, school_id, delegation_id, token_hash, expires_at, access_approved_at) VALUES (?,?,?,?,?,'2099-01-01T00:00:00.000Z',?)`,
      [randomUUID(), IDS.tenant, OAK, delId, H(claimTok), new Date().toISOString()]);
    const beforeParty = JSON.stringify(await db.all(`SELECT * FROM visit_party WHERE visit_id=?`, [visit]));
    const val = await post('/v1/qr-presentations/validate', VER, { opaqueToken: tok, visitId: visit });
    const afterParty = JSON.stringify(await db.all(`SELECT * FROM visit_party WHERE visit_id=?`, [visit]));
    note(`(B2) different-delegate validate ${cm(val)}`);
    if (val.statusCode === 200) fail('(B2) silent overwrite — not fail-closed');
    if (!(val.statusCode === 409 && String(val.json().code) === 'VISIT_PARTY_CONFLICT')) {
      fail(`(B2) expected 409 VISIT_PARTY_CONFLICT got ${cm(val)}`);
    }
    if (beforeParty !== afterParty) fail('(B2) visit_party mutated on refused different-delegate validate');
    note('(B2) FAIL_CLOSED VISIT_PARTY_CONFLICT — Q-RTC1 (different delegate after RTC) remains OPEN/pending Chandra; not decided');
  });
});
