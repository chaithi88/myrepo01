/**
 * TASK-P2-131t2 final — LIVE P2-131a6 / NF-33 (INV-TERMINAL-VISIT-NO-AUTH), Backend P2-131c3 (main d07af09b).
 * Drives the REAL teacher-web api client + refusal copy against a throwaway API (temp port, fresh TCP pg).
 *
 * Product routes only (same recipes as QA P2-131q nf33.ts; no SQL). Each terminal state gets its own fresh
 * Enhanced session (next unused school date) + one Jordan visit:
 *   cancelled        teacher mark-absent → rcc cancel (all_students_non_car)
 *   pickup_resolved  batch lock/stage → ack → ready → arrival → reserve → commit → driver verification →
 *                    handoff → physical → authorize-exit
 *   exited           the pickup_resolved visit + rcc exit
 * For each state the teacher-web api client + refusal copy is driven against the ten-route NF-33 list's
 * teacher-web surfaces: expect 409 INVALID_TRANSITION, plain "not verified / nothing recorded" copy, zero writes
 * on the dismissal. Routes teacher-web has no client for (delegation reserve/commit, guardian takeover) are listed
 * in the log as NOT-REACHED (reported as not-run, never skipped silently).
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  ApiClientError,
  authorizeHandoff,
  commitReservation,
  confirmGuardianArrival,
  confirmPhysicalHandoff,
  getApiBaseUrl,
  listDismissals,
  listVisits,
  recordDriverVerification,
  reserveVisitRelease,
  validateQrPresentation,
  type ActorAuth,
} from '../src/lib/api';
import { formatEnhancedDenial } from '../src/lib/enhanced-verification';
import { formatGuardianArrivalError } from '../src/lib/guardianArrival';
import { formatGuardianPickupRefusal, NOTHING_RECORDED, VISIT_NOT_ACTIVE_COPY } from '../src/lib/guardianPickup';
import { runEnhancedAuthorize, runEnhancedPhysical, type HandoffDeps } from '../src/lib/readyCardHandoff';
import { newIdempotencyKey } from '../src/lib/idempotency';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import { assertApiReachable } from '../src/lib/apiTargetGuard';
import type { DismissalDto } from '../src/lib/types';
import { resolveLiveApiBase } from './liveTestGuard';
import { nextUnusedSchoolDate } from './liveSchoolDate';

const BASE = resolveLiveApiBase(process.env.NEXT_PUBLIC_API_BASE_URL);
assert.equal(getApiBaseUrl(), BASE);

const OAK = SYNTHETIC_IDS.schoolOak;
const STUDENT = SYNTHETIC_IDS.studentJordan;
const GUARDIAN_AVERY = SYNTHETIC_IDS.userOakGuardianAvery;
const VEHICLE = SYNTHETIC_IDS.vehicleOak;
const NOT_RUN: string[] = [];
const COVERED: string[] = [];

async function auth(id: string): Promise<ActorAuth> {
  return { actorId: id, schoolId: OAK, accessToken: await mintDemoToken(id) };
}
let teacher: ActorAuth;
let verifier: ActorAuth;
let rcc: ActorAuth;

async function raw(method: string, path: string, a: ActorAuth, body?: unknown, idem?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${a.accessToken}`, 'x-school-id': a.schoolId, 'content-type': 'application/json', 'idempotency-key': idem ?? newIdempotencyKey('it-a6') },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function ok(method: string, path: string, a: ActorAuth, body?: unknown) {
  const r = await raw(method, path, a, body);
  assert.ok(r.status < 300, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

interface Ctx { sessionId: string; visitId: string; dismissalId: string; reservationId?: string; releaseCommitId?: string }
const ctxs: Partial<Record<'cancelled' | 'pickup_resolved' | 'exited', Ctx>> = {};

async function newVisit(label: string) {
  const s = await ok('POST', '/v1/sessions', rcc, { schoolId: OAK, schoolDate: await nextUnusedSchoolDate(rcc), mode: 'ENHANCED_SECURITY', policyRevision: 1 });
  await ok('POST', `/v1/sessions/${s.sessionId}/start`, rcc, { expectedVersion: s.version });
  const v = await ok('POST', '/v1/visits', rcc, { sessionId: s.sessionId, laneId: 'lane-1', vehicleId: VEHICLE, studentIds: [STUDENT], queueImmediately: true });
  void label;
  return { sessionId: s.sessionId as string, visitId: v.visitId as string };
}
const jordanIn = async (sessionId: string): Promise<DismissalDto> => {
  const d = (await listDismissals(rcc, sessionId)).dismissals.find((x) => x.studentId === STUDENT);
  assert.ok(d, 'Jordan dismissal');
  return d!;
};
const visitIn = async (sessionId: string, visitId: string) => {
  const v = (await listVisits(rcc, sessionId)).visits.find((x) => x.visitId === visitId) as { state: string; version: number } | undefined;
  assert.ok(v, 'visit');
  return v!;
};

async function setupCancelled(): Promise<Ctx> {
  const { sessionId, visitId } = await newVisit('cancel');
  const d = await jordanIn(sessionId);
  await ok('POST', `/v1/dismissals/${d.dismissalId}/mark-absent`, teacher, { expectedVersion: d.version });
  const v = await visitIn(sessionId, visitId);
  await ok('POST', `/v1/visits/${visitId}/cancel`, rcc, { expectedVersion: v.version, reasonCode: 'all_students_non_car' });
  assert.equal((await visitIn(sessionId, visitId)).state, 'cancelled');
  return { sessionId, visitId, dismissalId: d.dismissalId };
}

async function setupPickupResolved(): Promise<Ctx> {
  const { sessionId, visitId } = await newVisit('resolved');
  const b = await ok('POST', '/v1/batches', rcc, { sessionId, laneId: 'lane-1', visitIds: [visitId] });
  await ok('POST', `/v1/batches/${b.batchId}/lock`, rcc, { expectedVersion: 1, physicalOrderConfirmed: true });
  const st = await ok('POST', `/v1/batches/${b.batchId}/stage`, rcc, { expectedVersion: 2, studentIds: [STUDENT] });
  const dismissalId = st.dismissals[0].dismissalId as string;
  const dv = Number(st.dismissals[0].version);
  await ok('POST', `/v1/dismissals/${dismissalId}/acknowledge-staging`, teacher, { expectedVersion: dv });
  await ok('POST', `/v1/dismissals/${dismissalId}/ready`, teacher, { expectedVersion: dv + 1 });
  await ok('POST', `/v1/visits/${visitId}/guardian-arrival`, verifier, { studentId: STUDENT, guardianUserId: GUARDIAN_AVERY });
  const rsv = await ok('POST', `/v1/visits/${visitId}/students/${STUDENT}/reserve-release`, rcc, { sessionId, edgeEpoch: 1 });
  const cmt = await ok('POST', `/v1/release-reservations/${rsv.reservationId}/commit-consumption`, rcc, {});
  void cmt;
  const vis = await visitIn(sessionId, visitId);
  let ver = await raw('POST', `/v1/visits/${visitId}/driver-verifications`, verifier, { driverPersonId: '77777777-7777-4777-8777-777777777702', approvedMethod: 'staff_visual_id_check', expectedVersion: vis.version });
  if (ver.status >= 300) ver = await raw('POST', `/v1/visits/${visitId}/driver-verifications`, verifier, { driverPersonId: GUARDIAN_AVERY, approvedMethod: 'staff_visual_id_check', expectedVersion: (await visitIn(sessionId, visitId)).version });
  assert.ok(ver.status < 300, `driver-verification fixture: ${ver.status} ${JSON.stringify(ver.body)}`);
  const verificationId = String(ver.body.verificationId ?? ver.body.id ?? '');
  const d1 = await jordanIn(sessionId);
  const ho = await ok('POST', `/v1/dismissals/${dismissalId}/handoff`, rcc, { expectedVersion: d1.version, visitId, ...(verificationId ? { verificationId } : {}) });
  const d2 = await jordanIn(sessionId);
  await ok('POST', `/v1/dismissals/${dismissalId}/confirm-physical-handoff`, rcc, { expectedVersion: d2.version, releaseCommitId: ho.releaseCommitId });
  const batches = await ok('GET', `/v1/batches?sessionId=${sessionId}`, rcc);
  const batch = (batches.batches ?? []).find((x: { batchId: string }) => x.batchId === b.batchId);
  assert.ok(batch, 'batch listing');
  await ok('POST', `/v1/batches/${b.batchId}/authorize-exit`, rcc, { expectedVersion: batch.version, staffMovementConfirmation: true });
  assert.equal((await visitIn(sessionId, visitId)).state, 'pickup_resolved');
  return { sessionId, visitId, dismissalId, reservationId: rsv.reservationId, releaseCommitId: ho.releaseCommitId };
}

async function refused(p: Promise<unknown>, cell: string, ui: (e: ApiClientError) => string) {
  try { await p; } catch (e) {
    assert.ok(e instanceof ApiClientError, String(e));
    assert.equal(e.status, 409, `${cell}: ${e.status} ${e.code} ${e.message}`);
    assert.equal(e.code, 'INVALID_TRANSITION', `${cell}: ${e.code}`);
    const msg = ui(e);
    assert.match(msg, /^Not verified/, cell);
    assert.match(msg, /no longer active/, cell);
    assert.match(msg, /Nothing was recorded\.$/, cell);
    assert.doesNotMatch(msg, /INVALID_TRANSITION|Visit is /, cell);
    COVERED.push(cell);
    return;
  }
  assert.fail(`${cell}: expected 409 INVALID_TRANSITION, got success`);
}

async function matrix(state: string, c: Ctx) {
  const before = await jordanIn(c.sessionId);
  const key = () => newIdempotencyKey(`it-a6-${state}`);
  const enh = (e: ApiClientError) => formatEnhancedDenial(e.code, e.message);
  const gp = (e: ApiClientError) => formatGuardianPickupRefusal(e.status, e.code);
  await refused(validateQrPresentation(verifier, { opaqueToken: 'synthetic-bogus-token', visitId: c.visitId }, key()), `${state}: validateQrPresentation (was 200 WRONG_SCOPE)`, enh);
  await refused(reserveVisitRelease(rcc, c.visitId, STUDENT, { sessionId: c.sessionId, edgeEpoch: 1 }, key()), `${state}: reserveVisitRelease`, gp);
  if (c.reservationId) await refused(commitReservation(rcc, c.reservationId, key()), `${state}: commitReservation`, gp);
  else NOT_RUN.push(`${state}: commitReservation (no reservation was created on this visit)`);
  await refused(recordDriverVerification(verifier, c.visitId, { driverPersonId: GUARDIAN_AVERY, approvedMethod: 'staff_visual_id_check' }, key()), `${state}: recordDriverVerification`, enh);
  await refused(confirmGuardianArrival(verifier, c.visitId, { studentId: STUDENT, guardianUserId: GUARDIAN_AVERY }, key()), `${state}: confirmGuardianArrival`, (e) => formatGuardianArrivalError(e.code, e.message));
  await refused(authorizeHandoff(rcc, c.dismissalId, { expectedVersion: before.version, visitId: c.visitId }, key()), `${state}: authorizeHandoff`, gp);
  if (c.releaseCommitId) {
    await refused(confirmPhysicalHandoff(rcc, c.dismissalId, { expectedVersion: before.version, releaseCommitId: c.releaseCommitId }, key()), `${state}: confirmPhysicalHandoff`, gp);
  } else {
    // c4 (Architect a8): terminal-visit refusal precedes STUDENT_UNAVAILABLE / NOT_ASSOCIATED in every mode, so
    // confirm-physical on a cancelled visit must be 409 INVALID_TRANSITION with the fixed "no longer active" copy.
    try {
      await confirmPhysicalHandoff(rcc, c.dismissalId, { expectedVersion: before.version, releaseCommitId: '00000000-0000-4000-8000-000000000001' }, key());
      assert.fail(`${state}: confirmPhysicalHandoff must not succeed`);
    } catch (err) {
      assert.ok(err instanceof ApiClientError, String(err));
      console.log(`A6 PROBE ${state}: confirmPhysicalHandoff (no release commit on the row) -> ${err.status} ${err.code} ${err.message}`);
      assert.equal(err.status, 409, `${state}: confirmPhysicalHandoff ${err.status} ${err.code}`);
      assert.equal(err.code, 'INVALID_TRANSITION', `${state}: confirmPhysicalHandoff got ${err.status} ${err.code}`);
      const msg = formatGuardianPickupRefusal(err.status, err.code);
      assert.match(msg, /^Not verified/);
      assert.match(msg, /no longer active/);
      assert.match(msg, /Nothing was recorded\.$/);
      assert.doesNotMatch(msg, /INVALID_TRANSITION|Visit is /);
      COVERED.push(`${state}: confirmPhysicalHandoff (c4 precedence)`);
    }
    // Same route through the ready-card physical helper: never a success state.
    const hp: HandoffDeps = {
      authorize: (id, body, k) => authorizeHandoff(rcc, id, body, k),
      confirmPhysical: (id, body, k) => confirmPhysicalHandoff(rcc, id, body, k),
      newKey: (p) => newIdempotencyKey(p), savePending: () => {}, markResolved: () => {},
      isNetworkError: (x) => x instanceof ApiClientError && x.status === 0,
    };
    const ph = await runEnhancedPhysical(hp, { ...before, state: 'release_authorized', releaseCommitId: '00000000-0000-4000-8000-000000000001', visitId: c.visitId });
    assert.equal(ph.ok, false, `${state}: ready-card physical must not succeed`);
    if (!ph.ok) assert.equal(ph.message, `${VISIT_NOT_ACTIVE_COPY} ${NOTHING_RECORDED}`);
  }
  const deps: HandoffDeps = {
    authorize: (id, body, k) => authorizeHandoff(rcc, id, body, k),
    confirmPhysical: (id, body, k) => confirmPhysicalHandoff(rcc, id, body, k),
    newKey: (p) => newIdempotencyKey(p), savePending: () => {}, markResolved: () => {},
    isNetworkError: (e) => e instanceof ApiClientError && e.status === 0,
  };
  const a = await runEnhancedAuthorize(deps, { ...before, state: 'ready_for_pickup', visitId: c.visitId });
  assert.equal(a.ok, false, `${state}: ready-card authorize must not succeed`);
  if (!a.ok) assert.equal(a.message, `${VISIT_NOT_ACTIVE_COPY} ${NOTHING_RECORDED}`);
  const p = await runEnhancedPhysical(deps, { ...before, state: 'release_authorized', releaseCommitId: c.releaseCommitId ?? '00000000-0000-4000-8000-000000000001', visitId: c.visitId });
  assert.equal(p.ok, false, `${state}: ready-card physical must not succeed`);
  COVERED.push(`${state}: ready-card authorize + physical helpers`);
  const after = await jordanIn(c.sessionId);
  assert.equal(after.state, before.state, `${state}: dismissal state unchanged`);
  assert.equal(after.version, before.version, `${state}: dismissal version unchanged`);
  assert.equal(after.releaseCommitId ?? null, before.releaseCommitId ?? null, `${state}: release commit unchanged`);
}

before(async () => {
  await assertApiReachable(BASE);
  teacher = await auth(SYNTHETIC_IDS.userOakTeacher);
  verifier = await auth(SYNTHETIC_IDS.userOakVerifier);
  rcc = await auth(SYNTHETIC_IDS.userOakRcc);
});

describe('P2-131a6 live terminal-visit refusals (fresh Enhanced session per state)', () => {
  it('cancelled: every teacher-web NF-33 route → 409 INVALID_TRANSITION, plain "not verified / nothing recorded", zero writes', async () => {
    ctxs.cancelled = await setupCancelled();
    await matrix('cancelled', ctxs.cancelled);
  });
  it('pickup_resolved: same matrix (full product flow to authorize-exit)', async () => {
    ctxs.pickup_resolved = await setupPickupResolved();
    await matrix('pickup_resolved', ctxs.pickup_resolved);
  });
  it('exited: same matrix (pickup_resolved visit exited by rcc)', async () => {
    const c = ctxs.pickup_resolved ?? (ctxs.pickup_resolved = await setupPickupResolved());
    const v = await visitIn(c.sessionId, c.visitId);
    await ok('POST', `/v1/visits/${c.visitId}/exit`, rcc, { expectedVersion: v.version, physicalExitConfirmed: true });
    assert.equal((await visitIn(c.sessionId, c.visitId)).state, 'exited');
    await matrix('exited', c);
  });
  it('prints coverage', () => {
    NOT_RUN.push('reserveDelegationRelease / commitDelegationConsumption (all states): teacher-web calls them only via the QR+delegation panel; the seed delegation is date-bound to the seed school date (QA P2-131q notes the same) — not reached here', 'guardianTakeover: no teacher-web client');
    console.log(`A6 COVERED (${COVERED.length}):\n  ${COVERED.join('\n  ')}`);
    console.log(`A6 NOT-REACHED (${NOT_RUN.length}):\n  ${NOT_RUN.join('\n  ')}`);
  });
});
