/**
 * P2-131t3 c4 probe — Standard-mode cancelled visit: confirm-physical-handoff and handoff refusal codes.
 * Product routes only, fresh Standard session, throwaway API. Prints what the server returns (no weakening).
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import { ApiClientError, authorizeHandoff, confirmPhysicalHandoff, listDismissals, listVisits, markDismissalAbsent, type ActorAuth } from '../src/lib/api';
import { formatGuardianPickupRefusal } from '../src/lib/guardianPickup';
import { newIdempotencyKey } from '../src/lib/idempotency';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import { assertApiReachable } from '../src/lib/apiTargetGuard';
import { resolveLiveApiBase } from './liveTestGuard';
import { nextUnusedSchoolDate } from './liveSchoolDate';

const BASE = resolveLiveApiBase(process.env.NEXT_PUBLIC_API_BASE_URL);
const OAK = SYNTHETIC_IDS.schoolOak;
const J = SYNTHETIC_IDS.studentJordan;
async function auth(id: string): Promise<ActorAuth> { return { actorId: id, schoolId: OAK, accessToken: await mintDemoToken(id) }; }
async function raw(method: string, path: string, a: ActorAuth, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${a.accessToken}`, 'x-school-id': a.schoolId, 'content-type': 'application/json', 'idempotency-key': newIdempotencyKey('c4') }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null };
}
async function ok(method: string, path: string, a: ActorAuth, body?: unknown) { const r = await raw(method, path, a, body); assert.ok(r.status < 300, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; }
let teacher: ActorAuth; let rcc: ActorAuth;
before(async () => { await assertApiReachable(BASE); teacher = await auth(SYNTHETIC_IDS.userOakTeacher); rcc = await auth(SYNTHETIC_IDS.userOakRcc); });

async function probe(label: string, p: Promise<unknown>) {
  try { const r = await p; console.log(`C4 PROBE ${label}: SUCCESS ${JSON.stringify(r).slice(0, 120)}`); assert.fail(`${label}: must not succeed`); }
  catch (e) {
    if (!(e instanceof ApiClientError)) throw e;
    console.log(`C4 PROBE ${label}: ${e.status} ${e.code} "${e.message}" | UI: ${formatGuardianPickupRefusal(e.status, e.code)}`);
    return e;
  }
}

describe('c4 probe: Standard cancelled visit', () => {
  it('cancel after mark-absent, then handoff + confirm-physical on the cancelled visit', async () => {
    const s = await ok('POST', '/v1/sessions', rcc, { schoolId: OAK, schoolDate: await nextUnusedSchoolDate(rcc), mode: 'STANDARD', policyRevision: 1 });
    await ok('POST', `/v1/sessions/${s.sessionId}/start`, rcc, { expectedVersion: s.version });
    const v = await ok('POST', '/v1/visits', rcc, { sessionId: s.sessionId, laneId: 'lane-1', vehicleId: SYNTHETIC_IDS.vehicleOak, studentIds: [J], queueImmediately: true });
    const d0 = (await listDismissals(rcc, s.sessionId)).dismissals.find((x) => x.studentId === J)!;
    console.log(`C4 PROBE row before: state=${d0.state} visitId=${d0.visitId} releaseCommitId=${d0.releaseCommitId ?? null}`);
    await markDismissalAbsent(teacher, d0, newIdempotencyKey('c4-abs'));
    const vis = (await listVisits(rcc, s.sessionId)).visits.find((x) => x.visitId === v.visitId) as unknown as { version: number };
    await ok('POST', `/v1/visits/${v.visitId}/cancel`, rcc, { expectedVersion: vis.version, reasonCode: 'all_students_non_car' });
    const vst = (await listVisits(rcc, s.sessionId)).visits.find((x) => x.visitId === v.visitId) as unknown as { state: string };
    assert.equal(vst.state, 'cancelled');
    const d = (await listDismissals(rcc, s.sessionId)).dismissals.find((x) => x.studentId === J)!;
    console.log(`C4 PROBE row after cancel: state=${d.state} visitId=${d.visitId} releaseCommitId=${d.releaseCommitId ?? null}`);
    const h = await probe('standard cancelled: authorizeHandoff (absent)', authorizeHandoff(rcc, d.dismissalId, { expectedVersion: d.version, visitId: v.visitId }, newIdempotencyKey('c4-ho')));
    const p = await probe('standard cancelled: confirmPhysicalHandoff (no release commit)', confirmPhysicalHandoff(rcc, d.dismissalId, { expectedVersion: d.version, releaseCommitId: '00000000-0000-4000-8000-000000000001' }, newIdempotencyKey('c4-ph')));
    const after = (await listDismissals(rcc, s.sessionId)).dismissals.find((x) => x.studentId === J)!;
    assert.equal(after.state, d.state); assert.equal(after.version, d.version);
    // Report-only assertions: record the observed codes; the cell is expected to be INVALID_TRANSITION per Coordinator.
    console.log(`C4 RESULT standard cancelled handoff=${h!.status}/${h!.code} confirmPhysical=${p!.status}/${p!.code}`);
    assert.equal(p!.code, 'INVALID_TRANSITION', `Standard cancelled confirm-physical: server returned ${p!.status} ${p!.code}`);
  });
});
