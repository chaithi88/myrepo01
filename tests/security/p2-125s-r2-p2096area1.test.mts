/** P2-125s P2-124b: is the repaired p2096 area 1 case (RCC real-API, guardian Enhanced, DB-inserted driver_verification.person_ref = guardian id) a GENUINE guardian-bound case?
 * Mirror of the RCC fixture on the real server: guardian party (delegation NULL), committed release, handoff WITHOUT verificationId (as the RCC sends), with driver_verification rows inserted directly.
 * Only person_ref = the party's guardian user id may be accepted; placeholder / another guardian / a delegation id / empty must be refused with no state change. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, note, openCtx, closeCtx, db, cm, post, check, fixture, dver, dstate, setMode, newGuardian, snap, diff, setTag } from './r2-lib.mts';
setTag('P2096A1');
async function round(personRef: (f: any) => Promise<string>) {
  await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian');
  const rs = await post(`/v1/visits/${f.visit}/students/${J}/reserve-release`, RCC, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
  const c = await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
  const ref = await personRef(f);
  await db().run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', ?, 1)`, [randomUUID(), f.visit, IDS.userOakVerifier, ref]);
  const b = await snap(); const h = await post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: await dver(f.dis), visitId: f.visit }); const a = await snap();
  return { f, ref, h, wrote: diff(b, a), state: await dstate(f.dis), commitId: String(c.json().releaseCommitId) };
}
describe(`P2-125s p2096 area 1 genuine guardian-bound (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx); after(() => closeCtx('p2096a1'));
  it('person_ref = the party guardian id -> accepted (release_authorized, commit id carried)', async () => { const r = await round(async (f) => f.g); check('P2096A1', `guardian id accepted ${cm(r.h)} state=${r.state}`, r.h.statusCode === 200 && r.state === 'release_authorized' && String(r.h.json().releaseCommitId) === r.commitId, cm(r.h)); });
  for (const [name, ref] of [['placeholder (the pre-repair value)', async () => 'driver-p2096'], ['another guardian user id', async () => newGuardian()], ['a delegation id', async () => randomUUID()], ['empty string', async () => '']] as [string, (f: any) => Promise<string>][])
    it(`person_ref = ${name} -> refused, dismissal unchanged, nothing written by the refusal`, async () => {
      const r = await round(ref);
      check('P2096A1', `${name}: handoff refused 403 (${cm(r.h)}) state=${r.state} tablesWritten=[${r.wrote.join(',') || 'none'}]`, r.h.statusCode === 403 && r.state === 'ready_for_pickup' && r.wrote.length === 0, `${cm(r.h)} wrote=${r.wrote}`);
    });
});
