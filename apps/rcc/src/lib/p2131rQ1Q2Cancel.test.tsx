/**
 * P2-131r round 3 (contract P2-131a3 / a4 / a4b at main d3c97391; Q1–Q3 approved 2026-12-03 7:47 PM
 * CT, as reported by RG Coordinator): school_admin record with a closed reasonCode, school_admin
 * revert, rcc_operator visit cancel and batch discard, RECONCILIATION_INCOMPLETE details. Bound to
 * packages/contracts fixtures. Synthetic data only; mocks are labelled; live routes are probed in
 * realapi/p2131rq12pending.realapi.test.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CloudApiClient, CloudApiError } from '../api/client.js';
import type { BatchDto, DismissalDto, SessionDto, VisitDto } from '../api/types.js';
import { SessionClosePanel } from '../components/SessionClosePanel.js';
import {
  DISPOSITION_REASON_CODES,
  RECORD_EFFECT_NOTE,
  REVERT_EFFECT_NOTE,
  REVERT_REASON_CODES,
  planRecordDisposition,
  planRevertDisposition,
  revertControlVisible,
} from './dispositionActions.js';
import {
  BATCH_DISCARD_EFFECT_NOTE,
  VISIT_CANCEL_EFFECT_NOTE,
  VISIT_CANCEL_REASON_CODES,
  planBatchDiscard,
  planVisitCancel,
  snapshotCancelBlockers,
  suggestCancelReason,
} from './visitCancel.js';
import {
  REVERT_BLOCKER_CODES,
  VISIT_CANCEL_BLOCKER_CODES,
  BLOCKER_WORDS,
  RECON_BLOCKING_WORDS,
  blockersFromError,
  reconDetailsFromError,
} from './reconBlockers.js';
import { classifyReconError, explainReconError, nextReconAttempt } from './reconciliation.js';
import { canRevertDispositionInRcc, DISPOSITION_RECORD_ROLES } from './dispositions.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FIX = `${resolve(process.cwd(), '../../packages/contracts/fixtures/responses')}/`;
const fixture = <T,>(name: string): T => JSON.parse(readFileSync(`${FIX}${name}`, 'utf8')) as T;
const OPENAPI = readFileSync(resolve(process.cwd(), '../../packages/contracts/openapi/openapi.yaml'), 'utf8');

/** Enum values of a named schema in the contract (simple `enum: [..]` or list form). */
function contractEnum(schema: string): string[] {
  const at = OPENAPI.indexOf(`\n    ${schema}:\n`);
  if (at < 0) throw new Error(`schema ${schema} missing`);
  const rest = OPENAPI.slice(at + schema.length + 7);
  const next = rest.search(/\n    [A-Za-z0-9]+:\n/);
  const body = next < 0 ? rest : rest.slice(0, next);
  const inline = body.match(/enum:\s*\[([^\]]+)\]/);
  if (inline) return inline[1]!.split(',').map((x) => x.trim());
  const list = body.match(/enum:\n((?:\s+- .+\n?)+)/);
  if (!list) throw new Error(`no enum in ${schema}`);
  return list[1]!.split('\n').map((l) => l.replace(/^\s*- /, '').trim()).filter(Boolean);
}

const SID = 'bbbb2222-2222-4222-8222-222222222231';
const SCHOOL = '22222222-2222-4222-8222-222222222201';
const ALL_ROLES = ['school_admin', 'rcc_operator', 'pickup_staff', 'classroom_staff', 'exception_operator', 'enhanced_verifier', 'guardian'];
const OAK_RCC = ['rcc_operator', 'pickup_staff'];
const ADMIN = ['school_admin'];
const S31 = '44444444-4444-4444-8444-444444444431';
const S32 = '44444444-4444-4444-8444-444444444432';
const V1 = '66666666-6666-4666-8666-666666666631';
const V2 = '66666666-6666-4666-8666-666666666632';
const B1 = '77777777-7777-4777-8777-777777777731';

function session(status = 'active'): SessionDto {
  return { sessionId: SID, schoolId: SCHOOL, schoolDate: '2028-01-10', mode: 'STANDARD', status, version: 3 };
}
function visit(id: string, state: string, extra: Partial<VisitDto> = {}): VisitDto {
  return { visitId: id, sessionId: SID, schoolId: SCHOOL, laneId: 'lane-1', vehicleId: null, familyId: null, state, version: 3, studentIds: [], ...extra };
}
function batch(id: string, state: string, visitIds: string[]): BatchDto {
  return { batchId: id, sessionId: SID, schoolId: SCHOOL, laneId: 'lane-1', state, version: 2, visitIds };
}
function row(id: string, state: string, extra: Partial<DismissalDto> = {}): DismissalDto {
  return { dismissalId: id, sessionId: SID, schoolId: SCHOOL, studentId: S31, visitId: null, state, releaseCommitId: null, version: 2, ...extra };
}
const err = (status: number, body: Record<string, unknown>) => new CloudApiError(status, body as never, 'mock');

function mount(node: React.ReactNode) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let root: Root;
  act(() => {
    root = createRoot(host);
    root.render(node);
  });
  return {
    host,
    q: (testId: string) => host.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

const IMPLIES_RELEASE = /\b(released|collected|picked up|cleared hold|holds? cleared|authori[sz]ed|grants? (pickup )?authority)\b/i;
function assertNoReleaseImplication(text: string) {
  const cleaned = text
    .replace(/not (a )?vehicle pickup release/gi, '')
    .replace(/not collected/gi, '')
    .replace(/not released/gi, '');
  expect(cleaned).not.toMatch(IMPLIES_RELEASE);
}

afterEach(() => vi.restoreAllMocks());

describe('contract enums are bound exactly (d3c97391)', () => {
  it('reason / blocker / blocking codes match the OpenAPI enums', () => {
    expect([...DISPOSITION_REASON_CODES]).toEqual(contractEnum('DispositionReasonCode'));
    expect([...REVERT_REASON_CODES]).toEqual(contractEnum('DispositionRevertReasonCode'));
    expect([...VISIT_CANCEL_REASON_CODES]).toEqual(contractEnum('VisitCancelReasonCode'));
    expect([...VISIT_CANCEL_BLOCKER_CODES]).toEqual(contractEnum('VisitCancelBlockerCode'));
    expect([...REVERT_BLOCKER_CODES]).toEqual(contractEnum('DismissalRevertBlockerCode'));
    for (const c of [...VISIT_CANCEL_BLOCKER_CODES, ...REVERT_BLOCKER_CODES]) expect(BLOCKER_WORDS[c]).toBeTruthy();
    for (const c of Object.keys(RECON_BLOCKING_WORDS)) expect(RECON_BLOCKING_WORDS[c]).toBeTruthy();
    expect(DISPOSITION_RECORD_ROLES).toEqual(['classroom_staff', 'school_admin']);
  });
});

describe('Q1 record from RCC (school_admin only)', () => {
  const expected = row('d1', 'expected', { version: 1 });

  it('builds exactly the contract bodies (fixtures) with a required closed reasonCode', () => {
    const abs = planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: expected, kind: 'absent', reasonCode: 'school_record' });
    expect(abs.send && abs.body).toEqual(fixture('mark-absent-request.reason-code.valid.json'));
    const bus = planRecordDisposition({ roles: ADMIN, sessionStatus: 'reopened', row: expected, kind: 'bus', reasonCode: 'parent_contacted_school' });
    expect(bus.send && bus.route).toBe('dismiss-other-method');
    expect(bus.send && bus.body).toEqual(fixture('dismiss-other-method-request.reason-code.valid.json'));
    const walker = planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('d1', 'staging_requested', { version: 1 }), kind: 'walker', reasonCode: 'other_documented' });
    expect(walker.send && walker.body).toEqual({ expectedVersion: 1, method: 'walker', reasonCode: 'other_documented' });
  });

  it('no reason, an unknown reason, or free text is VALIDATION; no request', () => {
    for (const reasonCode of [null, '', 'parent_called', 'Synthetic free text']) {
      const p = planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: expected, kind: 'absent', reasonCode });
      expect(p.send).toBe(false);
      expect(p.code).toBe('VALIDATION');
    }
  });

  it('every non-school_admin role (incl. rcc_operator, userOakRcc) is ROLE_DENIED client-side', () => {
    for (const roles of [...ALL_ROLES.filter((r) => r !== 'school_admin').map((r) => [r]), OAK_RCC]) {
      const p = planRecordDisposition({ roles, sessionStatus: 'active', row: expected, kind: 'absent', reasonCode: 'school_record' });
      expect(p.code).toBe('ROLE_DENIED');
    }
  });

  it('held -> INVALID_TRANSITION (retain is the only exit); car-visit bus/walker -> METHOD_MISMATCH; closed/draft sessions refused', () => {
    expect(planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('d', 'held'), kind: 'absent', reasonCode: 'school_record' }).code).toBe('INVALID_TRANSITION');
    expect(planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('d', 'handed_over'), kind: 'absent', reasonCode: 'school_record' }).code).toBe('INVALID_TRANSITION');
    expect(planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('d', 'expected', { visitId: V1 }), kind: 'bus', reasonCode: 'school_record' }).code).toBe('METHOD_MISMATCH');
    // Absent on a visit-bound row is allowed by the contract (ruling 2 keeps visitId).
    expect(planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('d', 'expected', { visitId: V1 }), kind: 'absent', reasonCode: 'school_record' }).send).toBe(true);
    expect(planRecordDisposition({ roles: ADMIN, sessionStatus: 'closed', row: expected, kind: 'absent', reasonCode: 'school_record' }).code).toBe('SESSION_CLOSED');
    expect(planRecordDisposition({ roles: ADMIN, sessionStatus: 'ready', row: expected, kind: 'absent', reasonCode: 'school_record' }).code).toBe('SESSION_NOT_ACTIVE');
    expect(planRecordDisposition({ roles: ADMIN, sessionStatus: 'active', row: expected, kind: 'absent', reasonCode: 'school_record', offline: true }).code).toBe('OFFLINE');
  });

  it('client sends POST to the contract routes with the reasonCode and an Idempotency-Key (labelled mock fetch)', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ ...fixture<object>('dismissal-row.reverted-expected.response.json') }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const client = new CloudApiClient({ baseUrl: 'http://mock.invalid', actorId: 'actor-mock', schoolId: SCHOOL, accessToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJtb2NrIn0.c3ludGhldGljLW1vY2s' });
    await client.markDismissalAbsent('d1', { expectedVersion: 1, reasonCode: 'school_record' }, 'k-abs');
    await client.dismissOtherMethod('d1', { expectedVersion: 1, method: 'bus', reasonCode: 'classroom_report' }, 'k-bus');
    await client.revertDismissal('d1', { expectedVersion: 2, reasonCode: 'plan_changed' }, 'k-rev');
    await client.cancelVisit(V1, { expectedVersion: 3, reasonCode: 'false_detection' }, 'k-can');
    await client.discardBatch(B1, { expectedVersion: 2 }, 'k-dis');
    const paths = calls.map((c) => [c.init.method, new URL(c.url).pathname]);
    expect(paths).toEqual([
      ['POST', '/v1/dismissals/d1/mark-absent'],
      ['POST', '/v1/dismissals/d1/dismiss-other-method'],
      ['POST', '/v1/dismissals/d1/revert'],
      ['POST', `/v1/visits/${V1}/cancel`],
      ['POST', `/v1/batches/${B1}/discard`],
    ]);
    const keys = calls.map((c) => new Headers(c.init.headers).get('Idempotency-Key'));
    expect(keys).toEqual(['k-abs', 'k-bus', 'k-rev', 'k-can', 'k-dis']);
    expect(JSON.parse(String(calls[2]!.init.body))).toEqual(fixture('revert-request.plan-changed.valid.json'));
    expect(JSON.parse(String(calls[4]!.init.body))).toEqual({ expectedVersion: 2 });
    vi.unstubAllGlobals();
  });
});

describe('Q2 revert (school_admin only)', () => {
  const visits = [visit(V1, 'cancelled'), visit(V2, 'queued')];

  it('body matches the contract fixtures; reason required and closed', () => {
    const p = planRevertDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('d', 'absent'), visits, reasonCode: 'recorded_in_error' });
    expect(p.send && p.body).toEqual(fixture('revert-request.valid.json'));
    for (const reasonCode of [null, 'parent_arrived', 'typo']) {
      expect(planRevertDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('d', 'absent'), visits, reasonCode }).code).toBe('VALIDATION');
    }
  });

  it('sources: absent, bus, walker only (not held, retained, handed_over, expected)', () => {
    const ok = [row('a', 'absent'), row('b', 'dismissed_other_method', { otherMethod: 'bus' }), row('w', 'dismissed_other_method', { otherMethod: 'walker' })];
    for (const r of ok) expect(revertControlVisible({ roles: ADMIN, sessionStatus: 'reopened', row: r, visits })).toBe(true);
    const no = [row('h', 'held'), row('r', 'dismissed_other_method', { otherMethod: null }), row('x', 'handed_over'), row('e', 'expected')];
    for (const r of no) {
      expect(revertControlVisible({ roles: ADMIN, sessionStatus: 'active', row: r, visits })).toBe(false);
      expect(planRevertDisposition({ roles: ADMIN, sessionStatus: 'active', row: r, visits, reasonCode: 'recorded_in_error' }).code).toBe('INVALID_TRANSITION');
    }
  });

  it('role, session and visible release / binding preconditions hide the control', () => {
    for (const r of ALL_ROLES.filter((x) => x !== 'school_admin')) expect(canRevertDispositionInRcc([r])).toBe(false);
    const abs = row('a', 'absent');
    expect(revertControlVisible({ roles: OAK_RCC, sessionStatus: 'active', row: abs, visits })).toBe(false);
    expect(planRevertDisposition({ roles: ADMIN, sessionStatus: 'closed', row: abs, visits, reasonCode: 'recorded_in_error' }).code).toBe('SESSION_CLOSED');
    expect(planRevertDisposition({ roles: ADMIN, sessionStatus: 'draft', row: abs, visits, reasonCode: 'recorded_in_error' }).code).toBe('SESSION_NOT_ACTIVE');
    const live = planRevertDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('a', 'absent', { visitId: V2 }), visits, reasonCode: 'recorded_in_error' });
    expect(live.code).toBe('INVALID_STATE');
    expect(live.message).toMatch(/visit_binding_live/);
    // A visit missing from the snapshot counts as live (contract: missing visit is live).
    expect(revertControlVisible({ roles: ADMIN, sessionStatus: 'active', row: row('a', 'absent', { visitId: 'gone' }), visits })).toBe(false);
    // Bound to a cancelled visit: allowed (server clears visitId).
    expect(revertControlVisible({ roles: ADMIN, sessionStatus: 'active', row: row('a', 'absent', { visitId: V1 }), visits })).toBe(true);
    const committed = planRevertDisposition({ roles: ADMIN, sessionStatus: 'active', row: row('a', 'absent', { releaseCommitId: 'c1' }), visits, reasonCode: 'recorded_in_error' });
    expect(committed.message).toMatch(/release_committed/);
  });

  it('server INVALID_STATE blockers render in plain words; off-schema blockers are ignored', () => {
    for (const name of ['revert-blocked.error.json', 'revert-blocked.visit-binding-live.error.json']) {
      const body = fixture<Record<string, unknown>>(name);
      const e = err(409, body);
      expect(blockersFromError(e.code, e.details, REVERT_BLOCKER_CODES)).not.toBeNull();
      const text = explainReconError(e, 'dismissal-revert');
      expect(text).toMatch(/^INVALID_STATE: The disposition cannot be reverted\. \(/);
      expect(text).toContain('Blocked by:');
      expect(classifyReconError(e)).toBe('refusal');
    }
    const t = explainReconError(err(409, fixture('revert-blocked.error.json')), 'dismissal-revert');
    expect(t).toContain('release_committed: a release commit exists');
    expect(t).toContain('release_reservation_exists: a release reservation exists');
    expect(explainReconError(err(409, fixture('revert-blocked.visit-binding-live.error.json')), 'dismissal-revert')).toContain('visit_binding_live: the student is still bound to a live visit');
    for (const name of ['revert-blocked.unknown-code.invalid.json', 'revert-blocked.display-name.invalid.json']) {
      const e = err(409, fixture(name));
      expect(blockersFromError(e.code, e.details, REVERT_BLOCKER_CODES)).toBeNull();
      expect(explainReconError(e, 'dismissal-revert')).not.toContain('Blocked by:');
      expect(explainReconError(e, 'dismissal-revert')).not.toContain('SyntheticStudent');
    }
  });
});

describe('visit cancel (rcc_operator only)', () => {
  const batches = [batch(B1, 'locked', [V1])];

  it('all_students_non_car / false_detection bodies match the fixtures', () => {
    const v = visit(V1, 'queued', { studentIds: [S31] });
    const p = planVisitCancel({ roles: OAK_RCC, sessionStatus: 'active', visit: v, batches, dismissals: [row('d', 'absent', { visitId: V1 })], reasonCode: 'all_students_non_car' });
    expect(p.send && p.body).toEqual(fixture('visit-cancel-request.valid.json'));
    const fd = visit(V1, 'detected', { version: 2, studentIds: [S31], disassociated: true });
    const q = planVisitCancel({ roles: OAK_RCC, sessionStatus: 'reopened', visit: fd, batches: [], dismissals: [row('d', 'expected', { visitId: V1 })], reasonCode: 'false_detection' });
    expect(q.send && q.body).toEqual(fixture('visit-cancel-request.false-detection.valid.json'));
    expect(suggestCancelReason(fd, [row('d', 'expected', { visitId: V1 })])).toBe('false_detection');
  });

  it('pre-lists snapshot blockers in contract order; held always blocks', () => {
    const v = visit(V1, 'loading', { studentIds: [S31, S32] });
    const ds = [row('d1', 'held', { studentId: S31, visitId: V1 }), row('d2', 'ready_for_pickup', { studentId: S32, visitId: V1 })];
    expect(snapshotCancelBlockers(v, ds, 'all_students_non_car')).toEqual([
      { code: 'student_held', studentId: S31 },
      { code: 'staging_in_progress', studentId: S32 },
      { code: 'student_not_non_car', studentId: S31 },
      { code: 'student_not_non_car', studentId: S32 },
    ]);
    expect(snapshotCancelBlockers(visit(V1, 'detected', { studentIds: [S31] }), [row('d1', 'absent', { visitId: V1 })], 'false_detection')).toEqual([
      { code: 'student_not_expected', studentId: S31 },
      { code: 'not_disassociated' },
    ]);
    const p = planVisitCancel({ roles: OAK_RCC, sessionStatus: 'active', visit: v, batches, dismissals: ds, reasonCode: 'all_students_non_car' });
    expect(p.code).toBe('INVALID_STATE');
    // Q-VC1 fail closed: a resolved visit whose students are all still expected has no cancel reason.
    expect(suggestCancelReason(visit(V1, 'queued', { studentIds: [S31] }), [row('d', 'expected', { visitId: V1 })])).toBeNull();
  });

  it('pickup_resolved -> exit instead; a held batch blocks with batch_held (P2-131a5); non-rcc roles ROLE_DENIED', () => {
    expect(planVisitCancel({ roles: OAK_RCC, sessionStatus: 'active', visit: visit(V1, 'pickup_resolved'), batches, dismissals: [], reasonCode: 'all_students_non_car' }).code).toBe('INVALID_TRANSITION');
    expect(planVisitCancel({ roles: OAK_RCC, sessionStatus: 'active', visit: visit(V1, 'cancelled'), batches, dismissals: [], reasonCode: 'all_students_non_car' }).code).toBe('INVALID_TRANSITION');
    const heldBatch = planVisitCancel({ roles: OAK_RCC, sessionStatus: 'active', visit: visit(V1, 'loading'), batches: [batch(B1, 'held', [V1])], dismissals: [row('d', 'absent', { visitId: V1 })], reasonCode: 'all_students_non_car' });
    expect(heldBatch.send).toBe(false);
    expect(heldBatch.code).toBe('INVALID_STATE');
    expect(!heldBatch.send && heldBatch.blockers).toEqual([{ code: 'batch_held' }]);
    expect(suggestCancelReason(visit(V1, 'loading', { studentIds: [S31] }), [row('d', 'absent', { visitId: V1 })], [batch(B1, 'held', [V1])])).toBeNull();
    for (const r of ALL_ROLES.filter((x) => x !== 'rcc_operator')) {
      expect(planVisitCancel({ roles: [r], sessionStatus: 'active', visit: visit(V1, 'queued'), batches, dismissals: [], reasonCode: 'all_students_non_car' }).code).toBe('ROLE_DENIED');
    }
    expect(planVisitCancel({ roles: OAK_RCC, sessionStatus: 'active', visit: visit(V1, 'queued'), batches, dismissals: [], reasonCode: 'abandoned' }).code).toBe('VALIDATION');
  });

  it('server blockers (fixtures) render in plain words; invalid bodies ignored', () => {
    const text = explainReconError(err(409, fixture('visit-cancel-blocked.error.json')), 'visit-cancel');
    expect(text).toMatch(/^INVALID_STATE: The visit cannot be cancelled\./);
    expect(text).toContain('student_held:');
    expect(text).toContain('release_reservation_live:');
    expect(text).toContain('staging_in_progress:');
    expect(explainReconError(err(409, fixture('visit-cancel-blocked.not-disassociated.error.json')), 'visit-cancel')).toContain('not_disassociated: the visit has no recorded disassociation');
    expect(explainReconError(err(409, fixture('visit-cancel-blocked.student-not-expected.error.json')), 'visit-cancel')).toContain('student_not_expected:');
    for (const n of ['visit-cancel-blocked.unknown-code.invalid.json', 'visit-cancel-blocked.display-name.invalid.json', 'visit-cancel-blocked.empty.invalid.json']) {
      const e = err(409, fixture(n));
      expect(blockersFromError(e.code, e.details, VISIT_CANCEL_BLOCKER_CODES)).toBeNull();
      expect(explainReconError(e, 'visit-cancel')).not.toContain('Blocked by:');
    }
  });
});

describe('batch discard (rcc_operator only)', () => {
  it('body matches the fixture; only when every member is cancelled', () => {
    const ok = planBatchDiscard({ roles: OAK_RCC, sessionStatus: 'active', batch: batch(B1, 'loading', [V1]), visits: [visit(V1, 'cancelled')] });
    expect(ok.send && ok.body).toEqual(fixture('batch-discard-request.valid.json'));
    expect(planBatchDiscard({ roles: OAK_RCC, sessionStatus: 'active', batch: batch(B1, 'forming', []), visits: [] }).send).toBe(true);
    expect(planBatchDiscard({ roles: OAK_RCC, sessionStatus: 'active', batch: batch(B1, 'loading', [V1]), visits: [visit(V1, 'loading')] }).code).toBe('RECONCILIATION_INCOMPLETE');
    for (const s of ['exit_authorized', 'clearing', 'closed']) {
      expect(planBatchDiscard({ roles: OAK_RCC, sessionStatus: 'active', batch: batch(B1, s, []), visits: [] }).code).toBe('INVALID_TRANSITION');
    }
    // P2-131a5: held is not a discard source (409 INVALID_TRANSITION); same code as every other non-source state.
    const held = planBatchDiscard({ roles: OAK_RCC, sessionStatus: 'active', batch: batch(B1, 'held', []), visits: [] });
    expect(held.code).toBe('INVALID_TRANSITION');
    expect(held.message).toMatch(/held/);
    expect(planBatchDiscard({ roles: ADMIN, sessionStatus: 'active', batch: batch(B1, 'forming', []), visits: [] }).code).toBe('ROLE_DENIED');
  });
});

describe('RECONCILIATION_INCOMPLETE details', () => {
  it('parses the valid fixtures and rejects every invalid one; legacy body has none', () => {
    for (const n of ['reconciliation-incomplete.details.error.json', 'batch-discard-reconciliation-incomplete.error.json']) {
      const b = fixture<{ code: string; details: unknown }>(n);
      expect(reconDetailsFromError(b.code, b.details)).not.toBeNull();
    }
    const legacy = fixture<{ code: string; details?: unknown }>('reconciliation-incomplete.legacy.error.json');
    expect(reconDetailsFromError(legacy.code, legacy.details)).toBeNull();
    for (const n of ['closed-batch', 'free-text-reason', 'plate', 'student-ids', 'terminal-visit']) {
      const b = fixture<{ code: string; details: unknown }>(`reconciliation-incomplete.${n}.invalid.json`);
      expect(reconDetailsFromError(b.code, b.details)).toBeNull();
    }
    const text = explainReconError(err(409, fixture('batch-discard-reconciliation-incomplete.error.json')), 'batch-discard');
    expect(text).toMatch(/^RECONCILIATION_INCOMPLETE: /);
    expect(text).toContain('cancel_or_complete_required');
    expect(classifyReconError(err(409, fixture('batch-discard-reconciliation-incomplete.error.json')))).toBe('refusal');
  });

  it('SessionClosePanel lists remaining visits and batches in plain words (one close button)', () => {
    const b = fixture<{ code: string; details: unknown }>('reconciliation-incomplete.details.error.json');
    const details = reconDetailsFromError(b.code, b.details);
    const ui = mount(createElement(SessionClosePanel, { roles: ADMIN, session: session(), recon: { visits: [], batches: [], dismissals: [] }, reconDetails: details }));
    expect(ui.q('recon-incomplete-details')?.textContent).toMatch(/^RECONCILIATION_INCOMPLETE: 3 item/);
    expect(ui.q('recon-incomplete-visit-66666666-6666-4666-8666-666666666631')?.dataset.blockingCode).toBe('cancel_or_complete_required');
    expect(ui.q('recon-incomplete-visit-66666666-6666-4666-8666-666666666632')?.dataset.blockingCode).toBe('exit_required');
    expect(ui.host.querySelectorAll('[data-testid="close-session"]').length).toBe(1);
    ui.unmount();
  });
});

describe('classification split kept', () => {
  it('STALE_VERSION / VERSION_CONFLICT conflict; new-route refusals are refusals; ROLE_DENIED denied', () => {
    expect(classifyReconError(err(409, { code: 'STALE_VERSION', message: 'x' }))).toBe('conflict');
    expect(classifyReconError(err(409, { code: 'VERSION_CONFLICT', message: 'x' }))).toBe('conflict');
    for (const code of ['INVALID_TRANSITION', 'INVALID_STATE', 'RECONCILIATION_INCOMPLETE', 'METHOD_MISMATCH', 'SESSION_CLOSED', 'SESSION_NOT_ACTIVE', 'IDEMPOTENCY_KEY_REUSE']) {
      expect(classifyReconError(err(409, { code, message: 'x' }))).toBe('refusal');
    }
    expect(classifyReconError(err(422, { code: 'VALIDATION', message: 'x' }))).toBe('refusal');
    expect(classifyReconError(err(403, { code: 'ROLE_DENIED', message: 'x' }))).toBe('denied');
    expect(explainReconError(err(409, { code: 'STALE_VERSION', message: 'moved' }), 'visit-cancel')).toMatch(/Refresh before trying again\.$/);
    const a = nextReconAttempt(null, 'dismissal-revert', 'd', { expectedVersion: 2, reasonCode: 'plan_changed' }, () => 'k1');
    expect(nextReconAttempt(a, 'dismissal-revert', 'd', { expectedVersion: 2, reasonCode: 'plan_changed' }, () => 'k2').key).toBe('k1');
    expect(nextReconAttempt(a, 'dismissal-revert', 'd', { expectedVersion: 2, reasonCode: 'recorded_in_error' }, () => 'k3').key).toBe('k3');
  });
});

describe('SessionClosePanel controls per role', () => {
  const visits = [visit(V1, 'queued', { studentIds: [S31] }), visit(V2, 'cancelled', { studentIds: [S32] })];
  const batches = [batch(B1, 'locked', [V2])];
  const dismissals = [
    row('d-e1', 'expected', { studentId: S31, version: 1 }),
    row('d-a2', 'absent', { studentId: S31, visitId: V1 }),
    row('d-b3', 'dismissed_other_method', { studentId: S32, otherMethod: 'bus' }),
    row('d-h4', 'held', { studentId: S32 }),
    row('d-r5', 'dismissed_other_method', { studentId: S32, otherMethod: null }),
  ];
  const recon = { visits, batches, dismissals };

  it('school_admin: record (reason first) and revert on eligible rows; no ops controls; wording implies no release', () => {
    const onRecordDisposition = vi.fn();
    const onRevertDisposition = vi.fn();
    const ui = mount(createElement(SessionClosePanel, { roles: ADMIN, session: session(), recon, onRecordDisposition, onRevertDisposition }));
    const abs = ui.q('record-absent-d-e1') as HTMLButtonElement;
    expect(abs.disabled).toBe(true);
    const sel = ui.q('record-reason-d-e1') as HTMLSelectElement;
    act(() => {
      sel.value = 'classroom_report';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(abs.disabled).toBe(false);
    act(() => abs.click());
    expect(onRecordDisposition).toHaveBeenCalledWith({ dismissalId: 'd-e1', route: 'mark-absent', body: { expectedVersion: 1, reasonCode: 'classroom_report' } });
    // Revert visible on bus row; blocked (live visit) on absent bound to queued V1; none on held / retained.
    expect(ui.q('revert-d-b3')).toBeTruthy();
    expect(ui.q('revert-d-a2')).toBeNull();
    expect(ui.q('revert-block-d-a2')?.textContent).toMatch(/visit_binding_live/);
    expect(ui.q('revert-d-h4')).toBeNull();
    expect(ui.q('revert-block-d-h4')).toBeNull();
    expect(ui.q('revert-d-r5')).toBeNull();
    expect(ui.q('record-controls-d-h4')).toBeNull();
    const rs = ui.q('revert-reason-d-b3') as HTMLSelectElement;
    act(() => {
      rs.value = 'plan_changed';
      rs.dispatchEvent(new Event('change', { bubbles: true }));
    });
    act(() => (ui.q('revert-d-b3') as HTMLButtonElement).click());
    expect(onRevertDisposition).toHaveBeenCalledWith({ dismissalId: 'd-b3', body: { expectedVersion: 2, reasonCode: 'plan_changed' } });
    expect(ui.q(`visit-cancel-${V1}`)).toBeNull();
    expect(ui.q(`batch-discard-${B1}`)).toBeNull();
    expect(ui.host.querySelectorAll('[data-testid="close-session"]').length).toBe(1);
    assertNoReleaseImplication(ui.q('recon-record-note')?.textContent ?? '');
    assertNoReleaseImplication(ui.q('recon-revert-note')?.textContent ?? '');
    for (const n of [RECORD_EFFECT_NOTE, REVERT_EFFECT_NOTE, VISIT_CANCEL_EFFECT_NOTE, BATCH_DISCARD_EFFECT_NOTE]) assertNoReleaseImplication(n);
    ui.unmount();
  });

  it('userOakRcc roles: cancel + discard, no record / revert; close stays disabled', () => {
    const onCancelVisit = vi.fn();
    const onDiscardBatch = vi.fn();
    const ui = mount(createElement(SessionClosePanel, { roles: OAK_RCC, session: session(), recon, onCancelVisit, onDiscardBatch }));
    expect(ui.host.querySelector('[data-testid^="record-"]')).toBeNull();
    expect(ui.host.querySelector('[data-testid^="revert-"]')).toBeNull();
    // V1 bound students: d-a2 (absent via visitId) and S31 via studentIds (d-e1 expected) -> not non-car.
    expect((ui.q(`visit-cancel-${V1}`) as HTMLButtonElement).disabled).toBe(true);
    expect(ui.q(`visit-cancel-block-${V1}`)?.textContent).toMatch(/VALIDATION|student_not_non_car/);
    const dis = ui.q(`batch-discard-${B1}`) as HTMLButtonElement;
    expect(dis.disabled).toBe(false);
    act(() => dis.click());
    expect(onDiscardBatch).toHaveBeenCalledWith({ batchId: B1, body: { expectedVersion: 2 } });
    expect((ui.q('close-session') as HTMLButtonElement).disabled).toBe(true);
    ui.unmount();
  });

  it('a non-car visit can be cancelled by rcc_operator with the suggested reason', () => {
    const onCancelVisit = vi.fn();
    const v = visit(V1, 'detected', { studentIds: [S31] });
    const ui = mount(createElement(SessionClosePanel, { roles: OAK_RCC, session: session(), recon: { visits: [v], batches: [], dismissals: [row('d', 'absent', { visitId: V1 })] }, onCancelVisit }));
    const b = ui.q(`visit-cancel-${V1}`) as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    act(() => b.click());
    expect(onCancelVisit).toHaveBeenCalledWith({ visitId: V1, body: { expectedVersion: 3, reasonCode: 'all_students_non_car' } });
    ui.unmount();
  });
});

// ---- contract at d07af09b: P2-131a5 held batch, P2-131a6 NF-33, P2-131a7 close precedence ----
import { CLOSE_PRECEDENCE, firstCloseBlocker, orderedCloseBlockers, summarizeReconciliation } from './reconciliation.js';
import { planSessionClose } from './sessionClose.js';

describe('P2-131a5 held batch / P2-131a6 blockers (fixtures at d07af09b)', () => {
  it('batch_held (batch-level, no studentId) and student_held render in plain words', () => {
    for (const [n, expectCodes] of [
      ['visit-cancel-blocked.batch-held.error.json', ['batch_held']],
      ['visit-cancel-blocked.batch-held-and-student-held.error.json', ['student_held', 'batch_held']],
    ] as const) {
      const e = err(409, fixture(n));
      expect(blockersFromError(e.code, e.details, VISIT_CANCEL_BLOCKER_CODES)?.map((b) => b.code)).toEqual(expectCodes);
      const text = explainReconError(e, 'visit-cancel');
      expect(text).toContain('batch_held: the visit is in a held batch');
      expect(classifyReconError(e)).toBe('refusal');
    }
  });

  it('visit_party_on_cancelled_visit renders in plain words on revert', () => {
    const e = err(409, fixture('revert-blocked.visit-party-on-cancelled-visit.error.json'));
    expect(blockersFromError(e.code, e.details, REVERT_BLOCKER_CODES)?.map((b) => b.code)).toEqual(['visit_party_on_cancelled_visit']);
    expect(explainReconError(e, 'dismissal-revert')).toContain('visit_party_on_cancelled_visit: a visit party record');
  });

  it('held-batch RECONCILIATION_INCOMPLETE details parse; hold_resolution_required has plain words; held discard is INVALID_TRANSITION', () => {
    const b = fixture<{ code: string; details: unknown }>('reconciliation-incomplete.held-batch.error.json');
    const d = reconDetailsFromError(b.code, b.details);
    expect(d?.remainingVisits[0]?.blockingCode).toBe('hold_resolution_required');
    expect(d?.remainingBatches[0]?.blockingCode).toBe('hold_resolution_required');
    expect(explainReconError(err(409, b as never), 'session-close')).toContain('hold_resolution_required — in a held batch');
    const disc = err(409, fixture('batch-discard-held.invalid-transition.error.json'));
    expect(classifyReconError(disc)).toBe('refusal');
    expect(explainReconError(disc, 'batch-discard')).toMatch(/^INVALID_TRANSITION: /);
  });

  it('a held batch shows hold_resolution_required with no discard button; cancel of its visit is blocked by batch_held', () => {
    const ui = mount(
      createElement(SessionClosePanel, {
        roles: OAK_RCC,
        session: session(),
        recon: { visits: [visit(V1, 'loading', { studentIds: [S31] })], batches: [batch(B1, 'held', [V1])], dismissals: [row('d', 'absent', { visitId: V1 })] },
      }),
    );
    expect(ui.q(`batch-held-block-${B1}`)?.textContent).toMatch(/hold_resolution_required/);
    expect(ui.q(`batch-discard-${B1}`)).toBeNull();
    expect((ui.q(`visit-cancel-${V1}`) as HTMLButtonElement).disabled).toBe(true);
    expect(ui.q(`visit-cancel-block-${V1}`)?.textContent).toMatch(/batch_held/);
    ui.unmount();
  });
});

describe('P2-131a7 close error order: DISPOSITION_INCOMPLETE before ACKNOWLEDGEMENT_INCOMPLETE', () => {
  const base = { sessionId: SID, sessionStatus: 'active', serverVersion: 3, reconciliationReportId: '0f0f0f0f-0000-4000-8000-000000131a07' };
  const ackOpen = { unresolvedCaseIds: ['case-1'], acknowledgements: [] };

  it('order constant matches the contract text', () => {
    expect([...CLOSE_PRECEDENCE]).toEqual(['DISPOSITION_INCOMPLETE', 'HELD_STAFF_REQUIRED', 'RECONCILIATION_INCOMPLETE', 'ACKNOWLEDGEMENT_INCOMPLETE']);
    expect(OPENAPI).toMatch(/the full order is `DISPOSITION_INCOMPLETE`, then\s+`HELD_STAFF_REQUIRED`, then `RECONCILIATION_INCOMPLETE`, then\s+`ACKNOWLEDGEMENT_INCOMPLETE`/);
  });

  it('planner names the earlier step before an incomplete acknowledgement; acknowledgement only when nothing earlier', () => {
    for (const code of ['DISPOSITION_INCOMPLETE', 'HELD_STAFF_REQUIRED', 'RECONCILIATION_INCOMPLETE'] as const) {
      const p = planSessionClose({ roles: ADMIN, ...base, ...ackOpen, earlierBlocker: { code, words: '1 item(s): x' } });
      expect(p.send).toBe(false);
      expect(p.code).toBe(code);
      expect(p.message).toMatch(new RegExp(`^${code}: .*before ACKNOWLEDGEMENT_INCOMPLETE`));
    }
    const last = planSessionClose({ roles: ADMIN, ...base, ...ackOpen, earlierBlocker: null });
    expect(last.code).toBe('ACKNOWLEDGEMENT_INCOMPLETE');
    // Without any open case the earlier blocker does not stop a send (the server decides).
    expect(planSessionClose({ roles: ADMIN, ...base, unresolvedCaseIds: [], acknowledgements: [], earlierBlocker: { code: 'DISPOSITION_INCOMPLETE', words: 'x' } }).send).toBe(true);
  });

  it('summary lists the four steps in the server order, with the earliest blocking one first', () => {
    const s = summarizeReconciliation({
      visits: [visit(V1, 'queued')],
      batches: [],
      dismissals: [row('d1', 'expected'), row('d2', 'held')],
    });
    const items = orderedCloseBlockers(s, 2);
    expect(items.map((i) => i.code)).toEqual([...CLOSE_PRECEDENCE]);
    expect(items.map((i) => i.blocking)).toEqual([true, true, true, true]);
    expect(firstCloseBlocker(items)?.code).toBe('DISPOSITION_INCOMPLETE');
    const settled = orderedCloseBlockers(summarizeReconciliation({ visits: [], batches: [], dismissals: [row('d1', 'absent')] }), 1);
    expect(firstCloseBlocker(settled)?.code).toBe('ACKNOWLEDGEMENT_INCOMPLETE');
  });

  it('SessionClosePanel: ordered list renders in order; with an open case, the close block names DISPOSITION_INCOMPLETE, not acknowledgement; one close button', () => {
    const ui = mount(
      createElement(SessionClosePanel, {
        roles: ADMIN,
        session: session(),
        recon: { visits: [], batches: [], dismissals: [row('d1', 'expected')] },
        cases: [{ exceptionId: 'case-1', status: 'open', source: 'exception_api', type: 'custody_restriction', severity: 'high' } as never],
      }),
    );
    act(() => {
      const input = ui.q('recon-id') as HTMLInputElement;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, '0f0f0f0f-0000-4000-8000-000000131a07');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const steps = Array.from(ui.host.querySelectorAll('[data-close-step]')).map((n) => (n as HTMLElement).dataset.closeStep);
    expect(steps).toEqual([...CLOSE_PRECEDENCE]);
    const block = ui.q('session-close-block')?.textContent ?? '';
    expect(block).toMatch(/^DISPOSITION_INCOMPLETE: /);
    expect(block).not.toMatch(/^ACKNOWLEDGEMENT_INCOMPLETE/);
    expect(ui.host.querySelectorAll('[data-testid="close-session"]').length).toBe(1);
    ui.unmount();
  });
});
