/**
 * TASK-P2-131t2 final — P2-131a6 / NF-33 (INV-TERMINAL-VISIT-NO-AUTH), Backend P2-131c3, main d07af09b.
 *
 * On a cancelled / exited / pickup_resolved visit the server now answers 409 INVALID_TRANSITION
 * (zero writes) on every authorization route — QR validate used to be 200 WRONG_SCOPE; authorize-
 * handoff and confirm-physical-handoff are 409 too. Teacher-web must fail closed with plain
 * "not verified / nothing recorded" wording and never show a success state.
 *
 * a7 (close precedence DISPOSITION_INCOMPLETE before ACKNOWLEDGEMENT_INCOMPLETE) does not touch
 * teacher-web: it has no session-close UI (asserted below).
 */
import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  ApiClientError,
  authorizeHandoff,
  commitReservation,
  confirmPhysicalHandoff,
  recordDriverVerification,
  reserveVisitRelease,
  validateQrPresentation,
} from '../src/lib/api';
import { formatEnhancedDenial, mapValidateReasonToConsequence, WRONG_SCOPE_COPY } from '../src/lib/enhanced-verification';
import { formatGuardianArrivalError } from '../src/lib/guardianArrival';
import { formatGuardianPickupRefusal, NOTHING_RECORDED, VISIT_NOT_ACTIVE_COPY } from '../src/lib/guardianPickup';
import {
  runEnhancedAuthorize,
  runEnhancedPhysical,
  runStandardReadyCardHandoff,
  isTerminalVisitRefusal,
  TERMINAL_VISIT_REFUSAL_MESSAGE,
  type HandoffDeps,
} from '../src/lib/readyCardHandoff';
import { runDriverVerificationStep } from '../src/lib/driverVerification';
import type { DismissalDto } from '../src/lib/types';

const AUTH = { actorId: 'a', schoolId: '22222222-2222-4222-8222-222222222201', accessToken: 'eyJ.synthetic.test' };
const STATES = ['cancelled', 'exited', 'pickup_resolved'] as const;
const dis = (o: Partial<DismissalDto> = {}): DismissalDto => ({
  dismissalId: 'dis-1', sessionId: 'ses-1', schoolId: 'school-oak', studentId: 'stu-1',
  visitId: 'visit-1', state: 'ready_for_pickup', releaseCommitId: null, version: 1, ...o,
});
const body409 = (state: string) => ({ code: 'INVALID_TRANSITION', message: `Visit is ${state}`, requestId: 'r-1' });
const SUCCESS_WORDS = /\b(authorized|authorised|released|handed over|collected|(?<!not )verified|valid\b)/i;

function assertPlainRefusal(msg: string, state?: string) {
  assert.match(msg, /^Not verified/);
  assert.match(msg, /no longer active/);
  assert.match(msg, /Nothing was recorded\.$/);
  assert.doesNotMatch(msg, SUCCESS_WORDS);
  assert.doesNotMatch(msg, /INVALID_TRANSITION/); // no raw code
  if (state) assert.doesNotMatch(msg, new RegExp(`Visit is ${state}`)); // server text never echoed
}
afterEach(() => mock.restoreAll());

describe('a6 fixed copy on 409 INVALID_TRANSITION', () => {
  for (const st of STATES) {
    it(`QR validate / reserve / commit / verification (${st}): formatEnhancedDenial`, () => {
      assertPlainRefusal(formatEnhancedDenial('INVALID_TRANSITION', `Visit is ${st}`), st);
    });
    it(`guardian pickup steps (${st}): formatGuardianPickupRefusal`, () => {
      const m = formatGuardianPickupRefusal(409, 'INVALID_TRANSITION');
      assertPlainRefusal(m, st);
      assert.equal(m, `${VISIT_NOT_ACTIVE_COPY} ${NOTHING_RECORDED}`);
    });
    it(`guardian arrival (${st})`, () => assertPlainRefusal(formatGuardianArrivalError('INVALID_TRANSITION', `Visit is ${st}`), st));
    it(`standard handoff page error (${st})`, () => {
      assert.equal(isTerminalVisitRefusal(new ApiClientError(409, body409(st))), true);
      assertPlainRefusal(TERMINAL_VISIT_REFUSAL_MESSAGE, st);
      const page = readFileSync(join(__dirname, '..', 'src', 'app', 'pickup', 'page.tsx'), 'utf8');
      const body = page.slice(page.indexOf('async function commitHandoff'), page.indexOf('async function runEnhancedStep'));
      assert.match(body, /isTerminalVisitRefusal\(e\)\s*\? TERMINAL_VISIT_REFUSAL_MESSAGE/);
    });
  }
  it('only 409 INVALID_TRANSITION is the terminal-visit refusal; other standard-handoff errors keep CODE: message', () => {
    assert.equal(isTerminalVisitRefusal(new ApiClientError(409, { code: 'VERSION_CONFLICT', message: 'stale' })), false);
    assert.equal(isTerminalVisitRefusal(new ApiClientError(422, { code: 'INVALID_TRANSITION', message: 'x' })), false);
    assert.equal(isTerminalVisitRefusal(new Error('boom')), false);
    assert.equal(isTerminalVisitRefusal(null), false);
  });
  it('legacy 200 WRONG_SCOPE (pre-a6 servers, unknown visit) still renders the neutral copy and "blocked"', () => {
    assert.equal(formatEnhancedDenial('WRONG_SCOPE', 'Visit not found in school scope'), WRONG_SCOPE_COPY);
    assert.equal(mapValidateReasonToConsequence('WRONG_SCOPE', false, false), 'blocked');
    assert.match(WRONG_SCOPE_COPY, /not verified, nothing recorded/);
  });
});

describe('STUDENT_UNAVAILABLE (cancelled visit, absent student) fails closed with plain copy', () => {
  it('copy', () => {
    const m = formatGuardianPickupRefusal(409, 'STUDENT_UNAVAILABLE');
    assert.match(m, /^Student unavailable.*Nothing was recorded\.$/);
    assert.doesNotMatch(m, SUCCESS_WORDS);
  });
});

describe('a6 routes throw (never succeed) on 409 INVALID_TRANSITION', () => {
  function mockFetch(status: number, body: unknown) {
    const calls: string[] = [];
    mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    });
    return calls;
  }
  const routes: Array<[string, () => Promise<unknown>]> = [
    ['validateQrPresentation', () => validateQrPresentation(AUTH, { opaqueToken: 't', visitId: 'v' }, 'k')],
    ['reserveVisitRelease', () => reserveVisitRelease(AUTH, 'v', 's', { sessionId: 'x', edgeEpoch: 1 }, 'k')],
    ['commitReservation', () => commitReservation(AUTH, 'r', 'k')],
    ['recordDriverVerification', () => recordDriverVerification(AUTH, 'v', { driverPersonId: 'p', approvedMethod: 'm' }, 'k')],
    ['authorizeHandoff', () => authorizeHandoff(AUTH, 'd', { expectedVersion: 1, visitId: 'v' }, 'k')],
    ['confirmPhysicalHandoff', () => confirmPhysicalHandoff(AUTH, 'd', { expectedVersion: 2, releaseCommitId: 'rc' }, 'k')],
  ];
  for (const [name, call] of routes) {
    for (const st of STATES) {
      it(`${name} × ${st}: ApiClientError 409 INVALID_TRANSITION, no result object`, async () => {
        mockFetch(409, body409(st));
        await assert.rejects(call(), (e: unknown) => {
          assert.ok(e instanceof ApiClientError);
          assert.equal(e.status, 409);
          assert.equal(e.code, 'INVALID_TRANSITION');
          assertPlainRefusal(formatEnhancedDenial(e.code, e.message), st);
          return true;
        });
      });
    }
  }
});

describe('a6 flows fail closed (no success state, no chain)', () => {
  const err = (st: string) => new ApiClientError(409, body409(st));
  function deps(authorizeErr?: unknown, physicalErr?: unknown) {
    const calls: string[] = [];
    const resolved: Array<[string, string]> = [];
    const d: HandoffDeps = {
      authorize: async () => { calls.push('authorize'); if (authorizeErr) throw authorizeErr; return dis({ state: 'release_authorized', releaseCommitId: 'rc' }); },
      confirmPhysical: async () => { calls.push('physical'); if (physicalErr) throw physicalErr; return dis({ state: 'handed_over' }); },
      newKey: (p) => `${p}-k`,
      savePending: () => {},
      markResolved: (k, s) => resolved.push([k, s]),
      isNetworkError: (e) => e instanceof ApiClientError && e.status === 0,
    };
    return { d, calls, resolved };
  }
  for (const st of STATES) {
    it(`Enhanced authorize on ${st} visit: refused, plain copy, definite answer (key released), 1 call`, async () => {
      const f = deps(err(st));
      const out = await runEnhancedAuthorize(f.d, dis());
      assert.equal(out.ok, false);
      if (!out.ok) {
        assert.equal(out.message, `${VISIT_NOT_ACTIVE_COPY} ${NOTHING_RECORDED}`);
        assert.equal(out.key, null);
        assert.equal(out.unknownOutcome, false);
      }
      assert.deepEqual(f.calls, ['authorize']);
      assert.deepEqual(f.resolved, [['handoff-auth-k', 'failed']]);
    });
    it(`Enhanced physical on ${st} visit: refused, plain copy, never reports handed over`, async () => {
      const f = deps(undefined, err(st));
      const out = await runEnhancedPhysical(f.d, dis({ state: 'release_authorized', releaseCommitId: 'rc', version: 2 }));
      assert.equal(out.ok, false);
      if (!out.ok) {
        assertPlainRefusal(out.message, st);
        assert.equal(out.unknownOutcome, false);
      }
      assert.deepEqual(f.calls, ['physical']);
    });
    it(`Standard single-confirm on ${st} visit: authorize throws (no physical call, no success)`, async () => {
      const f = deps(err(st));
      await assert.rejects(runStandardReadyCardHandoff(f.d, dis(), 'visit-1'), ApiClientError);
      assert.deepEqual(f.calls, ['authorize']);
      assert.deepEqual(f.resolved, [['handoff-auth-k', 'failed']]);
    });
    it(`Standard single-confirm physical step on ${st} visit: throws`, async () => {
      const f = deps(undefined, err(st));
      await assert.rejects(runStandardReadyCardHandoff(f.d, dis({ state: 'release_authorized', releaseCommitId: 'rc', version: 2 }), 'visit-1'), ApiClientError);
      assert.deepEqual(f.calls, ['physical']);
    });
    it(`driver verification on ${st} visit: not verified, error copy, refused`, async () => {
      const seen: { verified: boolean[]; errors: Array<string | null>; busy: Array<string | null> } = { verified: [], errors: [], busy: [] };
      const out = await runDriverVerificationStep(
        { valid: true, delegationId: 'deleg-1', authorizationRevision: 3 } as never,
        async () => { throw err(st); },
        { setBusy: (b) => seen.busy.push(b), setError: (e) => seen.errors.push(e), setDriverVerified: (v) => seen.verified.push(v) },
      );
      assert.equal(out, 'refused');
      assert.ok(!seen.verified.includes(true));
      assert.equal(seen.busy.at(-1), null);
      assertPlainRefusal(String(seen.errors.at(-1)), st);
    });
  }
});

describe('a7 close precedence does not reach teacher-web', () => {
  const walk = (d: string, out: string[] = []): string[] => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.(ts|tsx)$/.test(n)) out.push(p);
    }
    return out;
  };
  it('no session-close call or close-code handling in src', () => {
    for (const f of walk(join(__dirname, '..', 'src'))) {
      const t = readFileSync(f, 'utf8');
      assert.doesNotMatch(t, /\/sessions\/[^`'"]*\/close|DISPOSITION_INCOMPLETE|ACKNOWLEDGEMENT_INCOMPLETE|HELD_STAFF_REQUIRED/, f);
    }
  });
});
