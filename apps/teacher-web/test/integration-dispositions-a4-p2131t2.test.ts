/**
 * TASK-P2-131t2 a4/a4b — LIVE direct-API tests for the Teacher-visible parts of the approved
 * Q1/Q2/Q3 contract (main d3c97391; evidence/handoffs/TASK-P2-131a-architect.md §10.2, §11.4).
 *
 * REQUIRES a Backend build that contains the P2-131a4/a4b changes (school_admin record with
 * required reasonCode, optional reasonCode for classroom_staff, POST /v1/dismissals/:id/revert).
 * Backend 1902b424 / 211b90bc do NOT — against them this suite fails loudly (reasonCode is an
 * unknown key → 422, /revert → 404). It is reported NOT-RUN until Backend merges the a4 work.
 *
 * Throwaway API on a temp port + freshly seeded TCP pg only (same guard as the other live suites).
 * The teacher has no revert control; /revert is called here only as the direct-API rejection
 * check (teacher 403 ROLE_DENIED) and, as school_admin, to put a row into the reverted state the
 * Teacher UI must render as a plain `expected` row.
 */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  ApiClientError,
  dismissOtherMethod,
  getApiBaseUrl,
  listDismissals,
  markDismissalAbsent,
  type ActorAuth,
} from '../src/lib/api';
import { dispositionErrorMessage, recordedDisposition } from '../src/lib/classroomDisposition';
import { newIdempotencyKey } from '../src/lib/idempotency';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import { assertApiReachable } from '../src/lib/apiTargetGuard';
import type { DismissalDto } from '../src/lib/types';
import { resolveLiveApiBase } from './liveTestGuard';

const BASE = resolveLiveApiBase(process.env.NEXT_PUBLIC_API_BASE_URL);
assert.equal(getApiBaseUrl(), BASE, 'api client must use the guarded base');
const OAK: string = SYNTHETIC_IDS.schoolOak;
const USER_OAK_ADMIN = '33333333-3333-4333-8333-333333333304';
const E = SYNTHETIC_IDS.sessionOakEnhanced; // seeded session on SEED_SCHOOL_DATE (Alice none, Bob bus, Riley walker)

const tokens = new Map<string, string>();
async function auth(id: string): Promise<ActorAuth> {
  if (!tokens.has(id)) tokens.set(id, await mintDemoToken(id));
  return { actorId: id, schoolId: OAK, accessToken: tokens.get(id)! };
}
async function raw(method: string, path: string, a: ActorAuth, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${a.accessToken}`, 'x-school-id': a.schoolId, 'content-type': 'application/json', 'idempotency-key': newIdempotencyKey('it131a4') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

let teacher: ActorAuth;
let rcc: ActorAuth;
let admin: ActorAuth;
const rowFor = async (studentId: string): Promise<DismissalDto> => {
  const r = (await listDismissals(teacher, E, undefined, 'room-101')).dismissals.find((d) => d.studentId === studentId);
  assert.ok(r, `row for ${studentId}`);
  return r!;
};
async function unchanged(before: DismissalDto, step: string) {
  const after = await rowFor(before.studentId);
  assert.equal(after.state, before.state, `${step}: state`);
  assert.equal(after.version, before.version, `${step}: version`);
  assert.equal(after.otherMethod ?? null, before.otherMethod ?? null, `${step}: otherMethod`);
}
async function refused(p: Promise<unknown>, status: number, code: string, step: string) {
  try { await p; } catch (e) {
    assert.ok(e instanceof ApiClientError, String(e));
    assert.equal(e.status, status, `${step}: ${e.status} ${e.code}`);
    assert.equal(e.code, code, `${step}: ${e.code}`);
    assert.match(dispositionErrorMessage(e), /^Not recorded/);
    return e;
  }
  assert.fail(`${step}: expected ${status} ${code}, got success`);
}

before(async () => {
  await assertApiReachable(BASE);
  teacher = await auth(SYNTHETIC_IDS.userOakTeacher);
  rcc = await auth(SYNTHETIC_IDS.userOakRcc);
  admin = await auth(USER_OAK_ADMIN);
});

describe('P2-131t2 a4 live (requires Backend P2-131a4/a4b; NOT-RUN until merged)', () => {
  it('Q3: Alice (no plan) bus with an optional reasonCode → 409 METHOD_MISMATCH; nothing recorded', async () => {
    const d = await rowFor(SYNTHETIC_IDS.studentAlice);
    const e = await refused(dismissOtherMethod(teacher, d, 'bus', newIdempotencyKey('a4-mm'), undefined, 'classroom_report'), 409, 'METHOD_MISMATCH', 'alice mismatch');
    assert.match(dispositionErrorMessage(e), /plan-change process/);
    await unchanged(d, 'alice mismatch');
  });

  it('teacher reasonCode is optional and closed: unknown code → 422 VALIDATION, nothing recorded; classroom reason accepted', async () => {
    const d = await rowFor(SYNTHETIC_IDS.studentBob);
    const bad = await raw('POST', `/v1/dismissals/${d.dismissalId}/dismiss-other-method`, teacher, { expectedVersion: d.version, method: 'bus', reasonCode: 'parent_called' });
    assert.equal(bad.status, 422, JSON.stringify(bad.body));
    assert.equal(bad.body.code, 'VALIDATION');
    const free = await raw('POST', `/v1/dismissals/${d.dismissalId}/dismiss-other-method`, teacher, { expectedVersion: d.version, method: 'bus', reason: 'free text' });
    assert.equal(free.status, 422);
    await unchanged(d, 'bad reason');
    const ok = await dismissOtherMethod(teacher, d, 'bus', newIdempotencyKey('a4-bus'), undefined, 'classroom_report');
    assert.equal(ok.state, 'dismissed_other_method');
    assert.equal(ok.otherMethod, 'bus');
    assert.equal(ok.releaseCommitId ?? null, null);
  });

  it('teacher without reasonCode still succeeds (Riley walker) — optional, not required', async () => {
    const d = await rowFor(SYNTHETIC_IDS.studentRiley);
    const ok = await dismissOtherMethod(teacher, d, 'walker', newIdempotencyKey('a4-walker'));
    assert.equal(ok.otherMethod, 'walker');
  });

  it('§10.2.2: teacher POST /revert → 403 ROLE_DENIED (expected); rcc_operator too; nothing changes', async () => {
    const d = await rowFor(SYNTHETIC_IDS.studentBob);
    for (const who of [teacher, rcc]) {
      const r = await raw('POST', `/v1/dismissals/${d.dismissalId}/revert`, who, { expectedVersion: d.version, reasonCode: 'recorded_in_error' });
      assert.equal(r.status, 403, JSON.stringify(r.body));
      assert.equal(r.body.code, 'ROLE_DENIED');
    }
    await unchanged(d, 'revert denied');
  });

  it('§10.2.3/§11.4: after a school_admin revert the Teacher reads a plain expected row (no tag, otherMethod null, visitId null) and may record again', async () => {
    const d = await rowFor(SYNTHETIC_IDS.studentBob);
    assert.equal(recordedDisposition(d), 'bus');
    const rv = await raw('POST', `/v1/dismissals/${d.dismissalId}/revert`, admin, { expectedVersion: d.version, reasonCode: 'plan_changed' });
    assert.equal(rv.status, 200, JSON.stringify(rv.body));
    const after = await rowFor(SYNTHETIC_IDS.studentBob);
    assert.equal(after.state, 'expected');
    assert.equal(after.otherMethod ?? null, null);
    assert.equal(after.visitId ?? null, null);
    assert.equal(recordedDisposition(after), null);
    assert.equal(after.releaseCommitId ?? null, null);
    const again = await markDismissalAbsent(teacher, after, newIdempotencyKey('a4-again'), undefined, 'school_record');
    assert.equal(again.state, 'absent');
  });

  it('school_admin record requires reasonCode (422 without); with a code → 200 (RCC-side flow; teacher-web has no control)', async () => {
    const d = await rowFor(SYNTHETIC_IDS.studentAlice);
    const no = await raw('POST', `/v1/dismissals/${d.dismissalId}/mark-absent`, admin, { expectedVersion: d.version });
    assert.equal(no.status, 422, JSON.stringify(no.body));
    await unchanged(d, 'admin no reason');
    const yes = await raw('POST', `/v1/dismissals/${d.dismissalId}/mark-absent`, admin, { expectedVersion: d.version, reasonCode: 'parent_contacted_school' });
    assert.equal(yes.status, 200, JSON.stringify(yes.body));
    assert.equal(yes.body.state, 'absent');
  });
});
