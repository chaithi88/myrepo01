/**
 * TASK-P2-093 — Enhanced guardian pickup (no delegation), pickup_staff only.
 * Covers: role gating, distinct steps (no auto-chain), partyType only, each
 * refusal, holds blocking, P2-067 hold visibility + stale behaviour unchanged,
 * and Idempotency-Key on every mutation.
 */
import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ApiClientError,
  authorizeHandoff,
  commitReservation,
  confirmPhysicalHandoff,
  confirmGuardianArrival,
  reserveVisitRelease,
} from '../src/lib/api';
import {
  EMPTY_GUARDIAN_PICKUP,
  GUARDIAN_PICKUP_HELD,
  GUARDIAN_PICKUP_NOT_FOUND,
  GUARDIAN_PICKUP_REPLAY_NOTE,
  applyCommitResult,
  applyReserveResult,
  GUARDIAN_PICKUP_NO_DISMISSAL,
  GUARDIAN_PICKUP_REQUIRED_REFUSALS,
  GUARDIAN_PICKUP_ROLE_REQUIRED,
  GUARDIAN_PICKUP_STALE,
  GUARDIAN_PICKUP_STEPS,
  NOTHING_RECORDED,
  canUseGuardianPickup,
  formatGuardianPickupRefusal,
  guardianPickupBlock,
  guardianPickupVisible,
  guardianStepDone,
  guardianStepEnabled,
  partyDisplayFields,
  pickCommit,
  pickReservation,
  reservationExpired,
  type GuardianPickupProgress,
} from '../src/lib/guardianPickup';
import {
  GUARDIAN_ARRIVAL_SEE_OFFICE,
  formatGuardianArrivalError,
} from '../src/lib/guardianArrival';
import {
  PICKUP_HOLD_STALE_MESSAGE,
  canViewPickupHoldStatus,
  handoffBlockedByActiveHold,
  heldDismissalsForPickup,
  pickupHoldStatusMayBeStale,
  pickupHoldStatusView,
} from '../src/lib/pickupHoldVisibility';
import { canUseHoldRetainControls } from '../src/lib/holdRetainRoles';
import type { DismissalDto } from '../src/lib/types';

const SRC = join(__dirname, '..', 'src');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

function d(overrides: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: 'dis-1',
    sessionId: 'ses-1',
    schoolId: 'school-oak',
    studentId: 'stu-jordan',
    visitId: 'visit-1',
    state: 'ready_for_pickup',
    releaseCommitId: null,
    version: 1,
    ...overrides,
  };
}

const RES = { reservationId: 'res-1', partyType: 'guardian' as const, expiresAt: '2999-01-01T00:00:00.000Z' };
const COMMIT = { reservationId: 'res-1', releaseCommitId: 'rc-1', partyType: 'guardian' as const };
const P0: GuardianPickupProgress = { ...EMPTY_GUARDIAN_PICKUP, partyRecorded: 'none' };
const P_ARR: GuardianPickupProgress = { ...P0, partyRecorded: 'guardian' };
const P_RES: GuardianPickupProgress = { ...P_ARR, reservation: RES };
const P_COM: GuardianPickupProgress = { ...P_RES, commit: COMMIT };
const NOW = Date.parse('2026-10-25T20:00:00Z');
const ctx = (dis: DismissalDto | null, extra: Partial<{ blocked: string | null; busy: boolean }> = {}) => ({
  blocked: null,
  busy: false,
  nowMs: NOW,
  dismissal: dis,
  ...extra,
});
function enabledSteps(p: GuardianPickupProgress, dis: DismissalDto | null, extra = {}) {
  return GUARDIAN_PICKUP_STEPS.filter((s) => guardianStepEnabled(s, p, ctx(dis, extra)));
}

describe('P2-093 role gating (pickup_staff only, no role expansion)', () => {
  it('pickup_staff can use; enhanced_verifier / rcc_operator / classroom_staff alone cannot', () => {
    assert.equal(canUseGuardianPickup(['pickup_staff']), true);
    assert.equal(canUseGuardianPickup(['rcc_operator', 'pickup_staff']), true);
    assert.equal(canUseGuardianPickup(['enhanced_verifier']), false);
    assert.equal(canUseGuardianPickup(['rcc_operator']), false);
    assert.equal(canUseGuardianPickup(['classroom_staff']), false);
    assert.equal(canUseGuardianPickup([]), false);
  });
  it('visible only in ENHANCED_SECURITY for pickup_staff', () => {
    assert.equal(guardianPickupVisible({ roles: ['pickup_staff'], mode: 'ENHANCED_SECURITY' }), true);
    assert.equal(guardianPickupVisible({ roles: ['pickup_staff'], mode: 'STANDARD' as never }), false);
    assert.equal(guardianPickupVisible({ roles: ['pickup_staff'], mode: null }), false);
    assert.equal(guardianPickupVisible({ roles: ['enhanced_verifier'], mode: 'ENHANCED_SECURITY' }), false);
  });
  it('non pickup_staff is blocked from every step', () => {
    const blocked = guardianPickupBlock({ roles: ['enhanced_verifier'], online: true, dataStale: false, dismissal: d() });
    assert.equal(blocked, GUARDIAN_PICKUP_ROLE_REQUIRED);
    assert.deepEqual(enabledSteps(P_COM, d(), { blocked }), []);
  });
  it('role sets of other features are unchanged (Retain / hold visibility)', () => {
    assert.equal(canUseHoldRetainControls(['pickup_staff']), true);
    assert.equal(canUseHoldRetainControls(['rcc_operator']), true);
    assert.equal(canUseHoldRetainControls(['enhanced_verifier']), false);
    assert.equal(canViewPickupHoldStatus(['classroom_staff']), false);
  });
});

describe('P2-093 distinct steps (no auto-chaining)', () => {
  it('nothing is enabled before arrival is recorded', () => {
    assert.deepEqual(enabledSteps(P0, d()), []);
  });
  it('arrival enables reserve only', () => {
    assert.deepEqual(enabledSteps(P_ARR, d()), ['reserve']);
  });
  it('reserve enables commit only (reservation ≠ consumption)', () => {
    assert.deepEqual(enabledSteps(P_RES, d()), ['commit']);
  });
  it('commit enables authorize only (commit ≠ release)', () => {
    assert.deepEqual(enabledSteps(P_COM, d()), ['authorize']);
  });
  it('authorized with matching commit enables physical only', () => {
    const dis = d({ state: 'release_authorized', releaseCommitId: 'rc-1', version: 2 });
    assert.deepEqual(enabledSteps(P_COM, dis), ['physical']);
  });
  it('physical is NOT enabled when the authorized commit differs from ours', () => {
    const dis = d({ state: 'release_authorized', releaseCommitId: 'rc-OTHER', version: 2 });
    assert.deepEqual(enabledSteps(P_COM, dis), []);
  });
  it('handed_over: everything done, nothing enabled', () => {
    const dis = d({ state: 'handed_over', releaseCommitId: 'rc-1', version: 3 });
    assert.deepEqual(enabledSteps(P_COM, dis), []);
    for (const s of GUARDIAN_PICKUP_STEPS) assert.equal(guardianStepDone(s, P_COM, dis), true, s);
  });
  it('busy disables every step (one request at a time)', () => {
    assert.deepEqual(enabledSteps(P_ARR, d(), { busy: true }), []);
  });
  it('expired reservation: commit disabled, reserve re-enabled', () => {
    const expired = { ...P_ARR, reservation: { ...RES, expiresAt: '2026-10-25T19:00:00Z' } };
    assert.equal(reservationExpired(expired.reservation, NOW), true);
    assert.deepEqual(enabledSteps(expired, d()), ['reserve']);
  });
  it('component: each handler calls exactly one mutation and no step calls another', () => {
    const src = read('components/GuardianPickupPanel.tsx');
    const handler = (name: string) => {
      const start = src.indexOf(`const ${name} = () =>`);
      assert.ok(start > 0, name);
      const end = src.indexOf('\n    });', start);
      return src.slice(start, end);
    };
    const mutations = ['reserveVisitRelease(', 'commitReservation(', 'authorizeHandoff(', 'confirmPhysicalHandoff('];
    const expect: Record<string, string> = {
      onReserve: 'reserveVisitRelease(',
      onCommit: 'commitReservation(',
      onAuthorize: 'authorizeHandoff(',
      onPhysical: 'confirmPhysicalHandoff(',
    };
    for (const [h, m] of Object.entries(expect)) {
      const body = handler(h);
      for (const x of mutations) {
        assert.equal(body.includes(x), x === m, `${h} ${x}`);
      }
      assert.doesNotMatch(body, /on(Reserve|Commit|Authorize|Physical)\(/, `${h} chains another step`);
    }
    assert.doesNotMatch(src, /confirmGuardianArrival/, 'arrival stays in GuardianArrivalPanel');
  });
  it('arrival panel callback only notifies — it does not reserve/commit/handoff', () => {
    const src = read('components/GuardianArrivalPanel.tsx');
    assert.doesNotMatch(src, /reserveVisitRelease|commitReservation|authorizeHandoff|confirmPhysicalHandoff/);
    const page = read('app/pickup/page.tsx');
    assert.match(page, /onGuardianArrivalRecorded=\{\(\) => setGuardianArrivalNonce\(\(n\) => n \+ 1\)\}/);
  });
});

describe('P2-093 partyType only (D7)', () => {
  const rawReserve = {
    reservationId: 'res-1',
    partyType: 'guardian',
    delegationId: null,
    studentId: 'stu-jordan',
    visitId: 'visit-1',
    sessionId: 'ses-1',
    edgeEpoch: 1,
    expiresAt: '2999-01-01T00:00:00.000Z',
    releaseCommitId: null,
    replay: false,
    guardianUserId: 'leak-guardian-id',
    displayName: 'Leak Name',
    restrictionDetail: 'secret',
  };
  it('pickReservation keeps only reservationId, partyType, expiresAt', () => {
    assert.deepEqual(Object.keys(pickReservation(rawReserve)).sort(), ['expiresAt', 'partyType', 'reservationId']);
  });
  it('pickCommit keeps only reservationId, releaseCommitId, partyType', () => {
    const c = pickCommit({ ...rawReserve, releaseCommitId: 'rc-1', delegationState: null });
    assert.deepEqual(Object.keys(c).sort(), ['partyType', 'releaseCommitId', 'reservationId']);
  });
  it('rendered party fields are exactly { partyType }', () => {
    assert.deepEqual(partyDisplayFields(pickReservation(rawReserve)), { partyType: 'guardian' });
    assert.deepEqual(partyDisplayFields(null), {});
  });
  it('rejects responses without a valid partyType', () => {
    assert.throws(() => pickReservation({ reservationId: 'r', partyType: 'parent' }));
    assert.throws(() => pickCommit({ reservationId: 'r', partyType: 'guardian' }));
  });
  it('panel never reads guardians[] / names from the guardians list', () => {
    const src = read('components/GuardianPickupPanel.tsx');
    // Student label via studentDisplay is allowed; guardian names/ids are not.
    assert.doesNotMatch(src, /\.guardians\b|guardianUserId|g\.displayName/);
    assert.match(src, /setProgress\(\(p\) => \(\{ \.\.\.p, partyRecorded: res\.partyRecorded \?\? 'none' \}\)\)/);
  });
});

describe('P2-093 refusals (plain, nothing recorded)', () => {
  for (const { status, code } of GUARDIAN_PICKUP_REQUIRED_REFUSALS) {
    it(`${status} ${code} says nothing was recorded`, () => {
      const msg = formatGuardianPickupRefusal(status, code);
      assert.ok(msg.endsWith(NOTHING_RECORDED), msg);
      assert.doesNotMatch(msg, /Refused \(/, 'has specific copy');
    });
  }
  it('specific plain copy per required refusal', () => {
    assert.match(formatGuardianPickupRefusal(409, 'VISIT_MISMATCH'), /^Visit mismatch/);
    assert.match(formatGuardianPickupRefusal(409, 'ALREADY_CONSUMED'), /^Already consumed/);
    assert.match(formatGuardianPickupRefusal(409, 'PICKUP_RESTRICTED'), /^Pickup restricted — see the school office/);
    assert.match(formatGuardianPickupRefusal(403, 'AUTHORIZATION_INVALID'), /^Authorization invalid/);
    assert.match(formatGuardianPickupRefusal(409, 'DELEGATION_MISMATCH'), /^Delegation mismatch/);
    assert.match(formatGuardianPickupRefusal(409, 'NOT_ASSOCIATED'), /^Student is not associated with this visit/);
  });
  it('any 404 (another school / unknown resource) → generic not found or unavailable, no detail', () => {
    for (const code of ['NOT_FOUND', 'RESERVATION_UNKNOWN', 'DISMISSAL_NOT_FOUND', 'VISIT_NOT_FOUND']) {
      const msg = formatGuardianPickupRefusal(404, code);
      assert.equal(msg, `${GUARDIAN_PICKUP_NOT_FOUND} ${NOTHING_RECORDED}`, code);
      assert.doesNotMatch(msg, /Session|Visit not|Oak|Pine|school scope/);
    }
  });
  it('arrival PICKUP_RESTRICTED (where the server emits it) also says nothing recorded, no detail', () => {
    const msg = formatGuardianArrivalError('PICKUP_RESTRICTED', 'restrictionDetail: synthetic-restricted-visibility');
    assert.ok(msg.startsWith(GUARDIAN_ARRIVAL_SEE_OFFICE));
    assert.match(msg, /Nothing was recorded\./);
    assert.doesNotMatch(msg, /synthetic-restricted|restrictionDetail/);
  });
  it('unknown 4xx code still says nothing recorded', () => {
    assert.equal(formatGuardianPickupRefusal(409, 'NEW_CODE'), `Refused (NEW_CODE). ${NOTHING_RECORDED}`);
  });
  it('network error / 5xx never claims nothing was recorded', () => {
    assert.doesNotMatch(formatGuardianPickupRefusal(0, 'NETWORK_ERROR'), /Nothing was recorded/);
    assert.match(formatGuardianPickupRefusal(0, 'NETWORK_ERROR'), /same Idempotency-Key/);
    assert.doesNotMatch(formatGuardianPickupRefusal(503, 'UNAVAILABLE'), /Nothing was recorded/);
  });
  it('panel keeps the step key on unknown outcome and drops it on a 4xx answer', () => {
    const src = read('components/GuardianPickupPanel.tsx');
    assert.match(src, /keys\.current\[step\] \?\?= newIdempotencyKey/);
    assert.match(src, /if \(status >= 400 && status < 500\) delete keys\.current\[step\]/);
  });
});

describe('P2-093 idempotent replay = same success (no double-advance, not an error)', () => {
  const rawRes = { reservationId: 'res-1', partyType: 'guardian', expiresAt: RES.expiresAt, replay: false };
  const rawCom = { reservationId: 'res-1', releaseCommitId: 'rc-1', partyType: 'guardian', replay: false };
  it('reserve replay with the same reservation returns the identical progress object', () => {
    const first = applyReserveResult(P_ARR, rawRes);
    assert.equal(first.replay, false);
    assert.deepEqual(first.progress.reservation, RES);
    const again = applyReserveResult(first.progress, { ...rawRes, replay: true });
    assert.equal(again.replay, true);
    assert.equal(again.progress, first.progress, 'unchanged — no double-advance');
    assert.deepEqual(enabledSteps(again.progress, d()), ['commit']);
  });
  it('commit replay with the same commit returns identical progress; next step stays authorize', () => {
    const first = applyCommitResult(P_RES, rawCom);
    const again = applyCommitResult(first.progress, { ...rawCom, replay: true });
    assert.equal(again.replay, true);
    assert.equal(again.progress, first.progress);
    assert.deepEqual(enabledSteps(again.progress, d()), ['authorize']);
  });
  it('replay is shown as a success notice, not an error', () => {
    assert.doesNotMatch(GUARDIAN_PICKUP_REPLAY_NOTE, /Nothing was recorded\.|error|refused/i);
    const src = read('components/GuardianPickupPanel.tsx');
    assert.match(src, /setNotice\(\s*`Reserved[^`]*\$\{replay \? ` \$\{GUARDIAN_PICKUP_REPLAY_NOTE\}` : ''\}`/);
    assert.match(src, /setNotice\(\s*`Committed[^`]*\$\{replay \? ` \$\{GUARDIAN_PICKUP_REPLAY_NOTE\}` : ''\}`/);
    assert.doesNotMatch(src, /setError\([^)]*replay/);
  });
  it('a replayed response never carries a guardian id into progress', () => {
    const again = applyReserveResult(EMPTY_GUARDIAN_PICKUP, { ...rawRes, replay: true, guardianUserId: 'leak' });
    assert.doesNotMatch(JSON.stringify(again.progress), /leak/);
  });
});

describe('P2-093 holds block the flow', () => {
  it('held dismissal blocks every step even with a commit in hand', () => {
    const held = d({ state: 'held' });
    const blocked = guardianPickupBlock({ roles: ['pickup_staff'], online: true, dataStale: false, dismissal: held });
    assert.equal(blocked, GUARDIAN_PICKUP_HELD);
    assert.deepEqual(enabledSteps(P_COM, held, { blocked }), []);
    assert.deepEqual(enabledSteps(P_ARR, held, { blocked }), []);
  });
  it('held blocks even without the board-level block (state guard)', () => {
    assert.deepEqual(enabledSteps(P_ARR, d({ state: 'held' })), []);
    assert.deepEqual(enabledSteps(P_COM, d({ state: 'held' })), []);
  });
  it('hold check takes priority over stale', () => {
    const blocked = guardianPickupBlock({ roles: ['pickup_staff'], online: false, dataStale: true, dismissal: d({ state: 'held' }) });
    assert.equal(blocked, GUARDIAN_PICKUP_HELD);
  });
  it('no dismissal → blocked', () => {
    assert.equal(
      guardianPickupBlock({ roles: ['pickup_staff'], online: true, dataStale: false, dismissal: null }),
      GUARDIAN_PICKUP_NO_DISMISSAL,
    );
  });
  it('stale or offline board blocks every step', () => {
    for (const s of [{ online: false, dataStale: false }, { online: true, dataStale: true }]) {
      const blocked = guardianPickupBlock({ roles: ['pickup_staff'], ...s, dismissal: d() });
      assert.equal(blocked, GUARDIAN_PICKUP_STALE);
      assert.deepEqual(enabledSteps(P_ARR, d(), { blocked }), []);
    }
  });
});

describe('P2-093 regression: P2-067 Hold visibility + stale banner, Retain unchanged', () => {
  it('hold helpers unchanged', () => {
    assert.equal(handoffBlockedByActiveHold(d({ state: 'held' })), true);
    assert.equal(handoffBlockedByActiveHold(d()), false);
    assert.equal(pickupHoldStatusView(d({ state: 'held' })).kind, 'held');
    assert.equal(heldDismissalsForPickup([d(), d({ dismissalId: 'h', state: 'held' })]).length, 1);
    assert.equal(pickupHoldStatusMayBeStale({ dataStale: true, online: true }), true);
    assert.equal(pickupHoldStatusMayBeStale({ dataStale: false, online: false }), true);
    assert.equal(pickupHoldStatusMayBeStale({ dataStale: false, online: true }), false);
    assert.equal(PICKUP_HOLD_STALE_MESSAGE, 'Hold status may be out of date — live board is stale or disconnected.');
  });
  it('pickup page still renders the read-only hold list with freshness and excludes held from ready', () => {
    const page = read('app/pickup/page.tsx');
    assert.match(page, /<PickupHoldStatusList held=\{heldList\} dataStale=\{dataStale\} online=\{online\} \/>/);
    assert.match(page, /const heldList = heldDismissalsForPickup\(dismissals\)/);
    assert.match(page, /onRetain=\{allowHoldRetain \? \(\) => setRetainFor\(d\) : undefined\}/);
  });
  it('guardian panel renders only in Enhanced mode and receives board freshness', () => {
    const page = read('app/pickup/page.tsx');
    assert.match(page, /mode === 'ENHANCED_SECURITY' && actor && enhancedVisitId \? \(\s*<GuardianPickupPanel/);
    assert.match(page, /dataStale=\{dataStale\}\s*dismissals=\{dismissals\}/);
  });
  it('guardian panel has no Retain / hold mutation controls', () => {
    const src = read('components/GuardianPickupPanel.tsx');
    assert.doesNotMatch(src, /retainDismissal|holdDismissal|clearHold|onRetain/);
  });
});

describe('P2-093 Idempotency-Key on every mutation', () => {
  afterEach(() => mock.restoreAll());
  const auth = { actorId: 'u', schoolId: 'school-oak', accessToken: 'signed.jwt.token' };
  function capture() {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ reservationId: 'r', partyType: 'guardian', releaseCommitId: 'rc' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    return calls;
  }
  const hdr = (init: RequestInit | undefined, k: string) => {
    const h = (init?.headers ?? {}) as Record<string, string>;
    return h[k] ?? h[k.toLowerCase()];
  };
  it('reserveVisitRelease: path, key, body has no party field', async () => {
    const calls = capture();
    await reserveVisitRelease(auth, 'visit-1', 'stu-1', { sessionId: 'ses-1', edgeEpoch: 1 }, 'k-res');
    assert.match(calls[0]!.url, /\/v1\/visits\/visit-1\/students\/stu-1\/reserve-release$/);
    assert.equal(calls[0]!.init?.method, 'POST');
    assert.equal(hdr(calls[0]!.init, 'idempotency-key'), 'k-res');
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), { sessionId: 'ses-1', edgeEpoch: 1 });
    assert.equal(hdr(calls[0]!.init, 'authorization'), 'Bearer signed.jwt.token');
  });
  it('commitReservation: path, key, empty body', async () => {
    const calls = capture();
    await commitReservation(auth, 'res-1', 'k-com');
    assert.match(calls[0]!.url, /\/v1\/release-reservations\/res-1\/commit-consumption$/);
    assert.equal(hdr(calls[0]!.init, 'idempotency-key'), 'k-com');
    assert.deepEqual(JSON.parse(String(calls[0]!.init?.body)), {});
  });
  it('guardian arrival panel now sends an Idempotency-Key', async () => {
    const calls = capture();
    await confirmGuardianArrival(auth, 'visit-1', { studentId: 's', guardianUserId: 'g' }, 'k-arr');
    assert.equal(hdr(calls[0]!.init, 'idempotency-key'), 'k-arr');
    assert.match(read('components/GuardianArrivalPanel.tsx'), /newIdempotencyKey\('guardian-arrival'\)/);
  });
  it('X-School-Id + Idempotency-Key + signed Bearer on all five mutations', async () => {
    const calls = capture();
    await confirmGuardianArrival(auth, 'v', { studentId: 's', guardianUserId: 'g' }, 'k1');
    await reserveVisitRelease(auth, 'v', 's', { sessionId: 'ses', edgeEpoch: 1 }, 'k2');
    await commitReservation(auth, 'r', 'k3');
    await authorizeHandoff(auth, 'dis', { expectedVersion: 1, visitId: 'v' }, 'k4');
    await confirmPhysicalHandoff(auth, 'dis', { expectedVersion: 2, releaseCommitId: 'rc' }, 'k5');
    assert.equal(calls.length, 5);
    calls.forEach((c, i) => {
      assert.equal(c.init?.method, 'POST');
      assert.equal(hdr(c.init, 'x-school-id'), 'school-oak', c.url);
      assert.equal(hdr(c.init, 'idempotency-key'), `k${i + 1}`, c.url);
      assert.equal(hdr(c.init, 'authorization'), 'Bearer signed.jwt.token', c.url);
    });
    assert.match(calls[3]!.url, /\/v1\/dismissals\/dis\/handoff$/);
    assert.match(calls[4]!.url, /\/v1\/dismissals\/dis\/confirm-physical-handoff$/);
  });
  it('panel always supplies a key to every step (no keyless mutation path)', () => {
    const src = read('components/GuardianPickupPanel.tsx');
    for (const step of ['reserve', 'commit', 'authorize', 'physical']) {
      assert.match(src, new RegExp(`run\\('${step}', async \\(key\\) =>`), step);
    }
    assert.equal((src.match(/,\s*key,?\s*\)/g) ?? []).length, 4);
  });
  it('refusal surfaces as ApiClientError with status + code', async () => {
    mock.method(globalThis, 'fetch', async () =>
      new Response(JSON.stringify({ code: 'ALREADY_CONSUMED', message: 'x' }), { status: 409 }),
    );
    await assert.rejects(commitReservation(auth, 'res-1', 'k'), (e: unknown) => {
      assert.ok(e instanceof ApiClientError);
      assert.equal(e.status, 409);
      assert.equal(e.code, 'ALREADY_CONSUMED');
      return true;
    });
  });
});
