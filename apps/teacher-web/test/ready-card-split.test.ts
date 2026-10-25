/**
 * TASK-P2-093b: Enhanced ready-card split (authorize ≠ physical), Standard unchanged,
 * N1 CROSS_SCHOOL_DENIED copy, N2 physical-step recovery from server state after reload.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENHANCED_AUTHORIZED_NOTICE,
  ENHANCED_STEP_HELD,
  ENHANCED_STEP_STALE,
  enhancedReadyCardButtons,
  enhancedReadyCardStep,
  readyCardFlow,
  runEnhancedAuthorize,
  runEnhancedPhysical,
  runStandardReadyCardHandoff,
  type HandoffDeps,
  type PendingRecord,
} from '../src/lib/readyCardHandoff';
import {
  EMPTY_GUARDIAN_PICKUP,
  GUARDIAN_PICKUP_NOT_FOUND,
  GUARDIAN_PICKUP_NOT_MEMBER,
  GUARDIAN_PICKUP_STEPS,
  NOTHING_RECORDED,
  formatGuardianPickupRefusal,
  guardianPickupBlock,
  guardianStepDone,
  guardianStepEnabled,
  recoverGuardianStep,
  type GuardianPickupProgress,
} from '../src/lib/guardianPickup';
import type { DismissalDto } from '../src/lib/types';

const SRC = join(__dirname, '..', 'src');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

function d(o: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: 'dis-1',
    sessionId: 'ses-1',
    schoolId: 'school-oak',
    studentId: 'stu-1',
    visitId: 'visit-1',
    state: 'ready_for_pickup',
    releaseCommitId: null,
    version: 1,
    ...o,
  };
}

class FakeApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`${code} server detail that must not be echoed`);
  }
}

type Call = { fn: string; args: unknown[] };
function fakeDeps(opts: {
  authorize?: (id: string, body: any, key: string) => Promise<DismissalDto>;
  confirmPhysical?: (id: string, body: any, key: string) => Promise<DismissalDto>;
} = {}) {
  const calls: Call[] = [];
  const pending: PendingRecord[] = [];
  const resolved: Array<[string, string]> = [];
  let n = 0;
  const deps: HandoffDeps = {
    authorize: async (id, body, key) => {
      calls.push({ fn: 'authorize', args: [id, body, key] });
      return opts.authorize
        ? opts.authorize(id, body, key)
        : d({ dismissalId: id, state: 'release_authorized', releaseCommitId: 'rc-1', version: body.expectedVersion + 1 });
    },
    confirmPhysical: async (id, body, key) => {
      calls.push({ fn: 'confirmPhysical', args: [id, body, key] });
      return opts.confirmPhysical
        ? opts.confirmPhysical(id, body, key)
        : d({ dismissalId: id, state: 'handed_over', releaseCommitId: body.releaseCommitId, version: body.expectedVersion + 1 });
    },
    newKey: (prefix) => `${prefix}-k${++n}`,
    savePending: (m) => pending.push(m),
    markResolved: (k, s) => resolved.push([k, s]),
    isNetworkError: (e) => e instanceof FakeApiError && e.status === 0,
    now: () => '2026-10-25T19:00:00.000Z',
  };
  return { deps, calls, pending, resolved };
}

// ------------------------------------------------------------------ Enhanced split
describe('P2-093b Enhanced ready-card: two separate actions, no chaining', () => {
  it('Enhanced mode uses the two-step flow; Standard keeps the single confirm', () => {
    assert.equal(readyCardFlow('ENHANCED_SECURITY'), 'enhanced-two-step');
    assert.equal(readyCardFlow('STANDARD'), 'standard-single-confirm');
    assert.equal(readyCardFlow(null), 'standard-single-confirm');
  });

  it('Authorize release calls authorize ONLY, even though the server returns release_authorized', async () => {
    const f = fakeDeps();
    const out = await runEnhancedAuthorize(f.deps, d());
    assert.equal(out.ok, true);
    assert.deepEqual(f.calls.map((c) => c.fn), ['authorize']);
    assert.deepEqual(f.calls[0].args.slice(0, 2), ['dis-1', { expectedVersion: 1, visitId: 'visit-1' }]);
    assert.match(String(f.calls[0].args[2]), /^handoff-auth-/);
    if (out.ok) {
      assert.equal(out.dismissal.state, 'release_authorized');
      assert.equal(out.message, ENHANCED_AUTHORIZED_NOTICE);
      assert.match(out.message, /NOT collected/);
    }
  });

  it('Confirm physical handoff calls confirm-physical ONLY, with the server releaseCommitId', async () => {
    const f = fakeDeps();
    const out = await runEnhancedPhysical(f.deps, d({ state: 'release_authorized', releaseCommitId: 'rc-9', version: 2 }));
    assert.equal(out.ok, true);
    assert.deepEqual(f.calls.map((c) => c.fn), ['confirmPhysical']);
    assert.deepEqual(f.calls[0].args.slice(0, 2), ['dis-1', { expectedVersion: 2, releaseCommitId: 'rc-9' }]);
    assert.match(String(f.calls[0].args[2]), /^handoff-phys-/);
  });

  it('physical is disabled until the server accepts authorize; then only physical is enabled', async () => {
    const ctx = { online: true, dataStale: false, busy: false };
    const before = enhancedReadyCardButtons({ dismissal: d(), ...ctx });
    assert.deepEqual([before.step, before.authorizeEnabled, before.physicalEnabled], ['authorize', true, false]);
    const f = fakeDeps();
    const out = await runEnhancedAuthorize(f.deps, d());
    assert.ok(out.ok);
    const after = enhancedReadyCardButtons({ dismissal: out.ok ? out.dismissal : null, ...ctx });
    assert.deepEqual([after.step, after.authorizeEnabled, after.physicalEnabled], ['physical', false, true]);
    const done = enhancedReadyCardButtons({ dismissal: d({ state: 'handed_over', releaseCommitId: 'rc-1' }), ...ctx });
    assert.deepEqual([done.step, done.authorizeEnabled, done.physicalEnabled], ['done', false, false]);
  });

  it('release_authorized WITHOUT a server releaseCommitId does not enable physical', () => {
    const b = enhancedReadyCardButtons({ dismissal: d({ state: 'release_authorized' }), online: true, dataStale: false, busy: false });
    assert.equal(b.physicalEnabled, false);
    assert.equal(b.step, 'unavailable');
  });

  it('physical step refuses locally (nothing sent) when the server row is not release_authorized', async () => {
    const f = fakeDeps();
    const out = await runEnhancedPhysical(f.deps, d());
    assert.equal(out.ok, false);
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.pending, []);
    if (!out.ok) assert.match(out.message, /authorize first\. Nothing was sent\./);
  });

  it('authorize refuses locally (nothing sent) when already authorized', async () => {
    const f = fakeDeps();
    const out = await runEnhancedAuthorize(f.deps, d({ state: 'release_authorized', releaseCommitId: 'rc-1' }));
    assert.equal(out.ok, false);
    assert.deepEqual(f.calls, []);
  });

  it('a refused authorize leaves physical disabled (server state unchanged)', async () => {
    const f = fakeDeps({ authorize: async () => { throw new FakeApiError(403, 'AUTHORIZATION_INVALID'); } });
    const out = await runEnhancedAuthorize(f.deps, d());
    assert.equal(out.ok, false);
    assert.deepEqual(f.calls.map((c) => c.fn), ['authorize']);
    const b = enhancedReadyCardButtons({ dismissal: d(), online: true, dataStale: false, busy: false });
    assert.equal(b.physicalEnabled, false);
  });

  it('held, stale, offline or busy disable both buttons', () => {
    const auth = d({ state: 'release_authorized', releaseCommitId: 'rc-1' });
    for (const dis of [d(), auth]) {
      const held = enhancedReadyCardButtons({ dismissal: { ...dis, state: 'held' }, online: true, dataStale: false, busy: false });
      assert.deepEqual([held.authorizeEnabled, held.physicalEnabled, held.blocked], [false, false, ENHANCED_STEP_HELD]);
      for (const c of [{ online: false, dataStale: false }, { online: true, dataStale: true }]) {
        const b = enhancedReadyCardButtons({ dismissal: dis, ...c, busy: false });
        assert.deepEqual([b.authorizeEnabled, b.physicalEnabled, b.blocked], [false, false, ENHANCED_STEP_STALE]);
      }
      const busy = enhancedReadyCardButtons({ dismissal: dis, online: true, dataStale: false, busy: true });
      assert.deepEqual([busy.authorizeEnabled, busy.physicalEnabled], [false, false]);
    }
  });
});

describe('P2-093b Enhanced ready-card: refusals at each step say nothing was recorded', () => {
  const AUTH_REFUSALS: Array<[number, string]> = [
    [409, 'RELEASE_HOLD'],
    [403, 'AUTHORIZATION_INVALID'],
    [409, 'DRIVER_VERIFICATION_REQUIRED'],
    [409, 'VERSION_CONFLICT'],
    [403, 'ROLE_DENIED'],
    [403, 'CROSS_SCHOOL_DENIED'],
    [404, 'NOT_FOUND'],
  ];
  for (const [status, code] of AUTH_REFUSALS) {
    it(`authorize ${status} ${code} → clear refusal + "${NOTHING_RECORDED}", no physical call, no retry key`, async () => {
      const f = fakeDeps({ authorize: async () => { throw new FakeApiError(status, code); } });
      const out = await runEnhancedAuthorize(f.deps, d());
      assert.equal(out.ok, false);
      assert.deepEqual(f.calls.map((c) => c.fn), ['authorize']);
      if (!out.ok) {
        assert.ok(out.message.endsWith(NOTHING_RECORDED), out.message);
        assert.doesNotMatch(out.message, /server detail/);
        assert.equal(out.key, null);
        assert.equal(out.unknownOutcome, false);
      }
      assert.deepEqual(f.resolved.at(-1)?.[1], 'failed');
    });
  }
  const PHYS_REFUSALS: Array<[number, string]> = [
    [409, 'RELEASE_COMMIT_MISMATCH'],
    [409, 'INVALID_TRANSITION'],
    [409, 'VERSION_CONFLICT'],
    [404, 'NOT_FOUND'],
  ];
  for (const [status, code] of PHYS_REFUSALS) {
    it(`physical ${status} ${code} → clear refusal + "${NOTHING_RECORDED}", no authorize call`, async () => {
      const f = fakeDeps({ confirmPhysical: async () => { throw new FakeApiError(status, code); } });
      const out = await runEnhancedPhysical(f.deps, d({ state: 'release_authorized', releaseCommitId: 'rc-1' }));
      assert.equal(out.ok, false);
      assert.deepEqual(f.calls.map((c) => c.fn), ['confirmPhysical']);
      if (!out.ok) assert.ok(out.message.endsWith(NOTHING_RECORDED), out.message);
    });
  }
  it('404 copy is the generic "not found or unavailable for this school"', async () => {
    const f = fakeDeps({ authorize: async () => { throw new FakeApiError(404, 'DISMISSAL_NOT_FOUND'); } });
    const out = await runEnhancedAuthorize(f.deps, d());
    if (!out.ok) assert.equal(out.message, `${GUARDIAN_PICKUP_NOT_FOUND} ${NOTHING_RECORDED}`);
  });
  it('network error is an UNKNOWN outcome (never "nothing recorded"); retry reuses the same key', async () => {
    for (const step of ['authorize', 'physical'] as const) {
      const f = fakeDeps({
        authorize: async () => { throw new FakeApiError(0, 'NETWORK_ERROR'); },
        confirmPhysical: async () => { throw new FakeApiError(0, 'NETWORK_ERROR'); },
      });
      const row = step === 'authorize' ? d() : d({ state: 'release_authorized', releaseCommitId: 'rc-1' });
      const run = step === 'authorize' ? runEnhancedAuthorize : runEnhancedPhysical;
      const first = await run(f.deps, row);
      assert.equal(first.ok, false);
      if (first.ok) continue;
      assert.equal(first.unknownOutcome, true);
      assert.doesNotMatch(first.message, /Nothing was recorded/);
      assert.ok(first.key);
      await run(f.deps, row, first.key);
      assert.equal(f.calls[0].args[2], f.calls[1].args[2], 'same Idempotency-Key on retry');
    }
  });
});

describe('P2-093b page wiring (source pins)', () => {
  const page = read('app/pickup/page.tsx');
  const dialog = read('components/EnhancedReadyCardDialog.tsx');
  const lib = read('lib/readyCardHandoff.ts');
  it('Enhanced renders EnhancedReadyCardDialog; Standard renders the unchanged HandoffConfirmDialog', () => {
    assert.match(page, /readyCardFlow\(mode as OperatingMode\) === 'enhanced-two-step' \? \(\s*<EnhancedReadyCardDialog/);
    assert.match(page, /readyCardFlow\(mode as OperatingMode\) === 'standard-single-confirm' \? \(\s*<HandoffConfirmDialog/);
    assert.match(page, /onConfirm=\{\(\) => void commitHandoff\(confirmFor\)\}/);
  });
  it('each Enhanced button triggers exactly one step', () => {
    assert.match(page, /onAuthorize=\{\(\) => void runEnhancedStep\('authorize', confirmFor\.dismissalId\)\}/);
    assert.match(page, /onConfirmPhysical=\{\(\) => void runEnhancedStep\('physical', confirmFor\.dismissalId\)\}/);
    const body = page.slice(page.indexOf('async function runEnhancedStep'), page.indexOf('async function commitRetain'));
    assert.match(body, /step === 'authorize'\s*\? await runEnhancedAuthorize\(handoffDeps\(\), live, reuse\)\s*: await runEnhancedPhysical\(handoffDeps\(\), live, reuse\)/);
    assert.doesNotMatch(body, /runStandardReadyCardHandoff/);
  });
  it('Enhanced step functions never call the other endpoint', () => {
    const a = lib.slice(lib.indexOf('export async function runEnhancedAuthorize'), lib.indexOf('export async function runEnhancedPhysical'));
    const p = lib.slice(lib.indexOf('export async function runEnhancedPhysical'));
    assert.doesNotMatch(a, /confirmPhysical\(/);
    assert.doesNotMatch(p, /deps\.authorize\(/);
  });
  it('dialog: two buttons, physical disabled by server-derived gate, data-auto-chain="false"', () => {
    assert.match(dialog, /data-auto-chain="false"/);
    assert.match(dialog, /data-testid="enhanced-ready-authorize"[\s\S]*disabled=\{!b\.authorizeEnabled\}/);
    assert.match(dialog, /data-testid="enhanced-ready-physical"[\s\S]*disabled=\{!b\.physicalEnabled\}/);
    assert.match(dialog, /1\. Authorize release/);
    assert.match(dialog, /2\. Confirm physical handoff/);
  });
  it('Enhanced dialog reads the live board row (server state), not the row captured at open', () => {
    assert.match(page, /dismissal=\{dismissals\.find\(\(d\) => d\.dismissalId === confirmFor\.dismissalId\) \?\? null\}/);
  });
});

// ------------------------------------------------------------------ Standard unchanged
/**
 * Verbatim copy of the pre-P2-093b Standard chain from pickup/page.tsx `commitHandoff`
 * at 909bdee (lines 144-201), with only the API/storage calls routed through deps.
 */
async function legacyChain(deps: HandoffDeps, dismissal: DismissalDto, visitId: string): Promise<DismissalDto> {
  let current = dismissal;
  if (current.state === 'ready_for_pickup') {
    const keyAuth = deps.newKey('handoff-auth');
    deps.savePending({ requestId: keyAuth, route: 'handoff', dismissalId: current.dismissalId, startedAt: deps.now!(), status: 'pending' });
    try {
      current = await deps.authorize(current.dismissalId, { expectedVersion: current.version, visitId }, keyAuth);
      deps.markResolved(keyAuth, 'resolved');
    } catch (e) {
      deps.markResolved(keyAuth, 'failed');
      if (deps.isNetworkError(e)) throw new Error(`Unknown outcome — recover with Idempotency-Key ${keyAuth}`);
      throw e;
    }
  }
  if (current.state === 'release_authorized' && current.releaseCommitId) {
    const keyPhys = deps.newKey('handoff-phys');
    deps.savePending({ requestId: keyPhys, route: 'confirm-physical-handoff', dismissalId: current.dismissalId, startedAt: deps.now!(), status: 'pending' });
    try {
      current = await deps.confirmPhysical(current.dismissalId, { expectedVersion: current.version, releaseCommitId: current.releaseCommitId }, keyPhys);
      deps.markResolved(keyPhys, 'resolved');
    } catch (e) {
      deps.markResolved(keyPhys, 'failed');
      if (deps.isNetworkError(e)) throw new Error(`Unknown outcome — recover with Idempotency-Key ${keyPhys}`);
      throw e;
    }
  }
  return current;
}

describe('P2-093b Standard mode is unchanged', () => {
  it('HandoffConfirmDialog is byte-identical to 909bdee (sha256 pin)', () => {
    const sha = createHash('sha256').update(read('components/HandoffConfirmDialog.tsx')).digest('hex');
    assert.equal(sha, 'fc5b5fb09cc518f617af348062a9c0bcfc7e9d0b248c051da28d71e52bbe5237');
  });
  it('one Standard confirm still runs authorize THEN physical in the same action', async () => {
    const f = fakeDeps();
    const out = await runStandardReadyCardHandoff(f.deps, d(), 'visit-1');
    assert.deepEqual(f.calls.map((c) => c.fn), ['authorize', 'confirmPhysical']);
    assert.equal(out.state, 'handed_over');
  });

  const scenarios: Array<{ name: string; row: DismissalDto; auth?: any; phys?: any }> = [
    { name: 'ready → handed_over', row: d() },
    { name: 'already release_authorized → physical only', row: d({ state: 'release_authorized', releaseCommitId: 'rc-7', version: 4 }) },
    { name: 'authorize 409 refusal', row: d(), auth: async () => { throw new FakeApiError(409, 'RELEASE_HOLD'); } },
    { name: 'authorize network error', row: d(), auth: async () => { throw new FakeApiError(0, 'NETWORK_ERROR'); } },
    { name: 'physical 409 refusal', row: d(), phys: async () => { throw new FakeApiError(409, 'RELEASE_COMMIT_MISMATCH'); } },
    { name: 'physical network error', row: d(), phys: async () => { throw new FakeApiError(0, 'NETWORK_ERROR'); } },
    { name: 'authorize returns no releaseCommitId → stops', row: d(), auth: async (id: string) => d({ dismissalId: id, state: 'release_authorized', version: 2 }) },
    { name: 'other state → no calls', row: d({ state: 'staging_requested' }) },
  ];
  for (const s of scenarios) {
    it(`identical trace to the 909bdee chain: ${s.name}`, async () => {
      const run = async (fn: typeof legacyChain) => {
        const f = fakeDeps({ authorize: s.auth, confirmPhysical: s.phys });
        let result: unknown;
        let error: string | null = null;
        try {
          result = await fn(f.deps, s.row, 'visit-1');
        } catch (e) {
          error = e instanceof FakeApiError ? `api:${e.status}:${e.code}` : (e as Error).message;
        }
        return { calls: f.calls, pending: f.pending, resolved: f.resolved, result, error };
      };
      assert.deepEqual(await run(runStandardReadyCardHandoff), await run(legacyChain));
    });
  }
  it('Standard commitHandoff keeps its guards, error formatting and the single dialog path', () => {
    const page = read('app/pickup/page.tsx');
    const body = page.slice(page.indexOf('async function commitHandoff'), page.indexOf('async function runEnhancedStep'));
    assert.match(body, /if \(!actor \|\| !online \|\| !dismissal\.visitId\) return;/);
    assert.match(body, /'Held — authorize release blocked \(server\)'/);
    assert.match(body, /runStandardReadyCardHandoff\(handoffDeps\(\), dismissal, visitId\)/);
    assert.match(body, /`\$\{e\.code\}: \$\{e\.message\}`/);
    assert.match(body, /setConfirmFor\(null\)/);
  });
});

// ------------------------------------------------------------------ N1
describe('P2-093b N1: CROSS_SCHOOL_DENIED copy', () => {
  it('403 CROSS_SCHOOL_DENIED says the user is not a member of the selected school (X-School-Id)', () => {
    const s = formatGuardianPickupRefusal(403, 'CROSS_SCHOOL_DENIED');
    assert.equal(s, `${GUARDIAN_PICKUP_NOT_MEMBER} ${NOTHING_RECORDED}`);
    assert.match(s, /not a member of the selected school \(X-School-Id\)/);
    assert.doesNotMatch(s, /belongs to another school/);
  });
  it("another school's records stay an opaque 404 'not found or unavailable for this school'", () => {
    for (const code of ['VISIT_NOT_FOUND', 'DISMISSAL_NOT_FOUND', 'RESERVATION_NOT_FOUND', 'NOT_FOUND']) {
      assert.equal(formatGuardianPickupRefusal(404, code), 'Not found or unavailable for this school. Nothing was recorded.');
    }
  });
});

// ------------------------------------------------------------------ N2
describe('P2-093b N2: physical-handoff step recovered from server state after reload', () => {
  // Fresh mount: no local reservation/commit. P2-093e: the panel's GET (listVisitStudentGuardians)
  // reports the recorded party; N2 recovery applies only when that party is a guardian.
  const RELOADED: GuardianPickupProgress = { ...EMPTY_GUARDIAN_PICKUP, partyRecorded: 'guardian' };
  const ctx = (dismissal: DismissalDto | null, extra: Partial<{ blocked: string | null }> = {}) => ({
    blocked: null,
    dismissal,
    busy: false,
    nowMs: Date.parse('2026-10-25T19:00:00Z'),
    visitId: 'visit-1',
    ...extra,
  });
  const enabled = (p: GuardianPickupProgress, dis: DismissalDto | null, extra = {}) =>
    GUARDIAN_PICKUP_STEPS.filter((s) => guardianStepEnabled(s, p, ctx(dis, extra)));

  it('release_authorized + releaseCommitId on this visit → physical is next (no local commit needed)', () => {
    const dis = d({ state: 'release_authorized', releaseCommitId: 'rc-1', version: 3 });
    assert.equal(recoverGuardianStep(dis, 'visit-1', null, 'guardian'), 'physical');
    assert.deepEqual(enabled(RELOADED, dis), ['physical']);
    for (const s of ['reserve', 'commit', 'authorize'] as const) assert.equal(guardianStepDone(s, RELOADED, dis), true);
    assert.equal(guardianStepDone('physical', RELOADED, dis), false);
  });
  it('handed_over → done; nothing enabled', () => {
    const dis = d({ state: 'handed_over', releaseCommitId: 'rc-1' });
    assert.equal(recoverGuardianStep(dis, 'visit-1', null, 'guardian'), 'done');
    assert.deepEqual(enabled(RELOADED, dis), []);
    assert.equal(guardianStepDone('physical', RELOADED, dis), true);
  });
  it('never assumes a step from local state alone', () => {
    const localCommit = { reservationId: 'res-1', releaseCommitId: 'rc-1', partyType: 'guardian' as const };
    const p: GuardianPickupProgress = { partyRecorded: 'guardian', reservation: null, commit: localCommit };
    // Server still ready_for_pickup: local commit does not make physical available.
    assert.equal(recoverGuardianStep(d(), 'visit-1', localCommit, 'guardian'), null);
    assert.equal(enabled(p, d()).includes('physical'), false);
    assert.equal(guardianStepDone('authorize', p, d()), false);
  });
  it('mismatches never enable physical: other visit, missing releaseCommitId, different local commit', () => {
    assert.equal(recoverGuardianStep(d({ state: 'release_authorized', releaseCommitId: 'rc-1', visitId: 'visit-OTHER' }), 'visit-1', null, 'guardian'), null);
    assert.equal(recoverGuardianStep(d({ state: 'release_authorized' }), 'visit-1', null, 'guardian'), null);
    const other = { reservationId: 'res-2', releaseCommitId: 'rc-OTHER', partyType: 'guardian' as const };
    assert.equal(recoverGuardianStep(d({ state: 'release_authorized', releaseCommitId: 'rc-1' }), 'visit-1', other, 'guardian'), null);
    assert.equal(recoverGuardianStep(null, 'visit-1', null, 'guardian'), null);
  });
  it('recovered physical step is still blocked by stale / held boards', () => {
    const dis = d({ state: 'release_authorized', releaseCommitId: 'rc-1' });
    const stale = guardianPickupBlock({ roles: ['pickup_staff'], online: true, dataStale: true, dismissal: dis });
    assert.deepEqual(enabled(RELOADED, dis, { blocked: stale }), []);
    const heldRow = { ...dis, state: 'held' };
    const held = guardianPickupBlock({ roles: ['pickup_staff'], online: true, dataStale: false, dismissal: heldRow });
    assert.deepEqual(enabled(RELOADED, heldRow, { blocked: held }), []);
  });
  it('the Enhanced ready-card also recovers physical after reload (server state only)', () => {
    assert.equal(enhancedReadyCardStep(d({ state: 'release_authorized', releaseCommitId: 'rc-1' })), 'physical');
  });
  it('panel passes visitId and shows a recovered notice (source pin)', () => {
    const panel = read('components/GuardianPickupPanel.tsx');
    // P2-093e: done/enabled/recovered now come from the pure guardianPanelView model (same ctx).
    assert.match(panel, /guardianPanelView\(progress, \{ blocked, dismissal, busy, nowMs, visitId \}\)/);
    assert.match(panel, /const recovered = view\.kind === 'steps' && view\.recovered;/);
    assert.match(panel, /data-testid="guardian-pickup-recovered"/);
  });
});
