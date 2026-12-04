/**
 * TASK-P2-131t — classroom dispositions (absent / bus / walker) against the P2-131a contract
 * (main d15d9b75; ADR-014; openapi `markDismissalAbsent` / `dismissOtherMethod`;
 * packages/contracts/fixtures/responses/*). Unit level: contract fixtures + mocked fetch.
 */
import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiClientError, dismissOtherMethod, markDismissalAbsent } from '../src/lib/api';
import {
  actionButtonLabel,
  buildDismissOtherMethodBody,
  buildMarkAbsentBody,
  DISPOSITION_EFFECT_NOTE,
  DISPOSITION_KINDS,
  dispositionEligibility,
  dispositionErrorMessage,
  dispositionOutcomeFromResponse,
  recordedDisposition,
  recordedDispositionLabel,
  type DispositionKind,
} from '../src/lib/classroomDisposition';
import { attemptDisposition } from '../src/lib/dispositionAction';
import { supervisionSummary, supervisionView } from '../src/lib/holdDisplay';
import { isRetainedDismissal } from '../src/lib/eligibility';
import { ClassroomDispositionPanel } from '../src/components/ClassroomDispositionPanel';
import { DismissalCard } from '../src/components/DismissalCard';
import type { DismissalDto } from '../src/lib/types';

const ROOT = join(__dirname, '..', '..', '..');
const FIX = join(ROOT, 'packages', 'contracts', 'fixtures', 'responses');
const fixture = <T = unknown>(name: string): T => JSON.parse(readFileSync(join(FIX, name), 'utf8')) as T;
const SRC = join(__dirname, '..', 'src');
const readSrc = (p: string) => readFileSync(join(SRC, p), 'utf8');

const ROOM = 'room-synthetic-3b';
const TEACHER = { roles: ['classroom_staff'], assignedClassroomIds: [ROOM] };
const AUTH = { actorId: 'actor-1', schoolId: '22222222-2222-4222-8222-222222222201', accessToken: 'eyJ.synthetic.test' };

function row(overrides: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: '55555555-5555-4555-8555-555555555531',
    sessionId: 'bbbb2222-2222-4222-8222-222222222231',
    schoolId: AUTH.schoolId,
    studentId: '44444444-4444-4444-8444-444444444431',
    visitId: null,
    state: 'expected',
    releaseCommitId: null,
    version: 1,
    classroomId: ROOM,
    ...overrides,
  };
}

/** Vehicle / release keys the contract forbids on DismissOtherMethodRequest (422 VALIDATION). */
const FORBIDDEN_KEYS = [
  'visitId', 'batchId', 'vehicleId', 'plate', 'licensePlate', 'laneId', 'observationId', 'rfidTag',
  'opaqueToken', 'qrPayload', 'presentationId', 'reservationId', 'releaseCommitId', 'delegationId',
  'driverPersonId', 'guardianUserId', 'receivingStaffId', 'reason',
];

function mockFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return calls;
}

afterEach(() => mock.restoreAll());

describe('P2-131t gating: assigned classroom only; held / blocked / final get no action', () => {
  it('expected row in an assigned classroom: absent, bus, walker offered', () => {
    const e = dispositionEligibility(row(), TEACHER);
    assert.deepEqual(e, { ok: true, methods: ['absent', 'bus', 'walker'] });
  });
  it('staging_requested is a contract source state too', () => {
    assert.equal(dispositionEligibility(row({ state: 'staging_requested' }), TEACHER).ok, true);
  });
  it('row bound to a car visit: absent only (bus/walker would be METHOD_MISMATCH; PRD-009.3)', () => {
    assert.deepEqual(dispositionEligibility(row({ visitId: 'v-1' }), TEACHER), { ok: true, methods: ['absent'] });
  });
  it('student in a classroom that is not assigned: no action', () => {
    assert.equal(dispositionEligibility(row({ classroomId: 'room-other' }), TEACHER).ok, false);
    assert.equal(dispositionEligibility(row({ classroomId: null }), TEACHER).ok, false);
    assert.equal(dispositionEligibility(row({ classroomId: '  ' }), TEACHER).ok, false);
    assert.equal(dispositionEligibility(row(), { ...TEACHER, assignedClassroomIds: [] }).ok, false);
  });
  it('roles other than classroom_staff get no action (Q1 default; no expansion)', () => {
    for (const r of ['pickup_staff', 'rcc_operator', 'school_admin', 'enhanced_verifier', 'exception_operator', 'guardian']) {
      assert.equal(dispositionEligibility(row(), { roles: [r], assignedClassroomIds: [ROOM] }).ok, false, r);
    }
  });
  it('held (state or detail), retained, already-final and in-car-flow rows get no action', () => {
    const cases: Partial<DismissalDto>[] = [
      { state: 'held' },
      { state: 'expected', disposition: 'held' },
      { state: 'dismissed_other_method', disposition: 'retained' },
      { state: 'dismissed_other_method', otherMethod: 'bus' },
      { state: 'dismissed_other_method', otherMethod: 'walker' },
      { state: 'dismissed_other_method' },
      { state: 'absent' },
      { state: 'handed_over' },
      { state: 'cancelled' },
      { state: 'staging_acknowledged' },
      { state: 'ready_for_pickup' },
      { state: 'release_authorized' },
      { state: 'not_requested' },
      { state: 'some_future_state' },
    ];
    for (const c of cases) {
      assert.equal(dispositionEligibility(row(c), TEACHER).ok, false, JSON.stringify(c));
    }
  });
});

describe('P2-131t request shape (contract MarkAbsentRequest / DismissOtherMethodRequest)', () => {
  it('bodies equal the contract valid fixtures exactly', () => {
    assert.deepEqual(buildMarkAbsentBody(row()), fixture('mark-absent-request.valid.json'));
    assert.deepEqual(buildDismissOtherMethodBody(row(), 'bus'), fixture('dismiss-other-method-request.bus.valid.json'));
    assert.deepEqual(buildDismissOtherMethodBody(row({ version: 2 }), 'walker'), fixture('dismiss-other-method-request.walker.valid.json'));
  });
  it('only car-free methods are accepted (car fixture method is refused client-side)', () => {
    const car = fixture<{ method: string }>('dismiss-other-method-request.car.invalid.json');
    assert.throws(() => buildDismissOtherMethodBody(row(), car.method as 'bus'));
  });
  it('mark-absent POSTs { expectedVersion } with Bearer, X-School-Id and Idempotency-Key', async () => {
    const calls = mockFetch(200, fixture('dismissal-row.absent.response.json'));
    const d = row({ version: 7, visitId: 'v-bound', releaseCommitId: 'rc-x' });
    await markDismissalAbsent(AUTH, d, 'disp-key-1');
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/v1\/dismissals\/55555555-5555-4555-8555-555555555531\/mark-absent$/);
    assert.equal(calls[0].init?.method, 'POST');
    const h = calls[0].init?.headers as Record<string, string>;
    assert.equal(h.authorization, `Bearer ${AUTH.accessToken}`);
    assert.equal(h['x-school-id'], AUTH.schoolId);
    assert.equal(h['idempotency-key'], 'disp-key-1');
    assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { expectedVersion: 7 });
  });
  for (const method of ['bus', 'walker'] as const) {
    it(`dismiss-other-method (${method}) sends { expectedVersion, method } and no vehicle/release field`, async () => {
      const calls = mockFetch(200, fixture(`dismissal-row.${method}.response.json`));
      const d = row({ version: 3, visitId: 'v-should-not-leak', releaseCommitId: 'rc-should-not-leak' });
      await dismissOtherMethod(AUTH, d, method, `disp-${method}`);
      assert.match(calls[0].url, /\/dismiss-other-method$/);
      const body = JSON.parse(String(calls[0].init?.body));
      assert.deepEqual(Object.keys(body).sort(), ['expectedVersion', 'method']);
      assert.deepEqual(body, { expectedVersion: 3, method });
      for (const k of FORBIDDEN_KEYS) assert.equal(k in body, false, k);
      assert.equal((calls[0].init?.headers as Record<string, string>)['idempotency-key'], `disp-${method}`);
    });
  }
  it('source: request builders carry no vehicle field names', () => {
    const src = readSrc('lib/classroomDisposition.ts');
    const builders = src.slice(src.indexOf('export function buildMarkAbsentBody'), src.indexOf('export function recordedDisposition'));
    for (const k of FORBIDDEN_KEYS) assert.doesNotMatch(builders, new RegExp(`\\b${k}\\b`), k);
  });
});

describe('P2-131t outcome: only the server row counts as success', () => {
  const cases: Array<[DispositionKind, string]> = [
    ['absent', 'dismissal-row.absent.response.json'],
    ['bus', 'dismissal-row.bus.response.json'],
    ['walker', 'dismissal-row.walker.response.json'],
  ];
  for (const [kind, f] of cases) {
    it(`${kind}: contract 200 fixture → "${recordedDispositionLabel(kind)}"`, () => {
      const r = fixture<DismissalDto>(f);
      const o = dispositionOutcomeFromResponse(kind, r.dismissalId, r);
      assert.equal(o.kind, 'recorded');
      if (o.kind === 'recorded') assert.equal(o.label, recordedDispositionLabel(kind));
    });
  }
  it('response that does not show the requested disposition is not success', () => {
    const walker = fixture<DismissalDto>('dismissal-row.walker.response.json');
    const retained = fixture<DismissalDto>('dismissal-row.retained-null-method.response.json');
    assert.equal(dispositionOutcomeFromResponse('bus', walker.dismissalId, walker).kind, 'unconfirmed');
    assert.equal(dispositionOutcomeFromResponse('bus', retained.dismissalId, retained).kind, 'unconfirmed');
    assert.equal(dispositionOutcomeFromResponse('absent', 'other-id', fixture('dismissal-row.absent.response.json')).kind, 'unconfirmed');
    assert.equal(dispositionOutcomeFromResponse('absent', 'x', null).kind, 'unconfirmed');
    assert.equal(dispositionOutcomeFromResponse('bus', walker.dismissalId, { ...walker, otherMethod: 'car' as 'bus' }).kind, 'unconfirmed');
  });
  it('retained rows are never read as a classroom disposition', () => {
    assert.equal(recordedDisposition(fixture('dismissal-row.retained-null-method.response.json')), null);
    assert.equal(recordedDisposition(fixture('dismissal-row.retained-detail.json')), null);
    assert.equal(recordedDisposition(row({ state: 'dismissed_other_method' })), null);
  });
});

describe('P2-131t error outcomes (server code → copy; nothing recorded; no server text)', () => {
  const err = (status: number, body: unknown) => new ApiClientError(status, body);
  const expectations: Array<[string, ApiClientError, RegExp]> = [
    ['METHOD_MISMATCH (fixture)', err(409, fixture('method-mismatch.error.json')), /pickup plan/],
    ['SESSION_CLOSED (fixture)', err(409, fixture('session-closed.disposition.error.json')), /session is closed/],
    ['INVALID_TRANSITION held (fixture)', err(409, fixture('held-invalid-transition.error.json')), /held or already has an outcome/],
    ['CLASSROOM_DENIED (fixture)', err(403, fixture('classroom-denied.error.json')), /not in your assigned classroom/],
    ['VERSION_CONFLICT', err(409, { code: 'VERSION_CONFLICT', message: 'x' }), /changed since you loaded/],
    ['STALE_VERSION', err(409, { code: 'STALE_VERSION', message: 'x' }), /changed since you loaded/],
    ['ROLE_DENIED', err(403, { code: 'ROLE_DENIED', message: 'x' }), /role cannot record/],
    ['CROSS_SCHOOL_DENIED', err(403, { code: 'CROSS_SCHOOL_DENIED', message: 'x' }), /not a member of the selected school/],
    ['SESSION_NOT_ACTIVE', err(409, { code: 'SESSION_NOT_ACTIVE', message: 'x' }), /not started/],
    ['VALIDATION', err(422, { code: 'VALIDATION', message: 'x' }), /rejected the request/],
    ['DISMISSAL_NOT_FOUND', err(404, { code: 'DISMISSAL_NOT_FOUND', message: 'x' }), /not found/],
  ];
  for (const [name, e, re] of expectations) {
    it(name, () => {
      const msg = dispositionErrorMessage(e);
      assert.match(msg, re);
      assert.match(msg, /^Not recorded/);
      assert.match(msg, /Nothing recorded\.$/);
      assert.ok(!msg.includes(e.message) || e.message === 'x', 'server message is not appended');
    });
  }
  it('unknown code fails closed (Not recorded, code shown, never success)', () => {
    const msg = dispositionErrorMessage(err(409, { code: 'SOME_NEW_CODE_2027', message: 'Recorded fine' }));
    assert.match(msg, /^Not recorded — the server refused \(SOME_NEW_CODE_2027\)\. Nothing recorded\.$/);
    assert.doesNotMatch(msg, /Recorded fine/);
    assert.match(dispositionErrorMessage(err(500, null)), /^Not recorded — the server refused \(HTTP_ERROR\)/);
    assert.match(dispositionErrorMessage(undefined), /^Not recorded/);
  });
  it('network loss is an unknown outcome, not success and not a refusal', () => {
    assert.match(dispositionErrorMessage(err(0, { code: 'NETWORK_ERROR' })), /^Outcome unknown/);
  });
});

describe('P2-131t attemptDisposition: no optimistic success; pending clears; never hangs', () => {
  it('200 → recorded from the server row; pending toggles on then off', async () => {
    mockFetch(200, fixture('dismissal-row.bus.response.json'));
    const pending: boolean[] = [];
    const r = await attemptDisposition({ auth: AUTH, dismissal: row(), kind: 'bus', idempotencyKey: 'k', setPending: (p) => pending.push(p) });
    assert.equal(r.kind, 'recorded');
    assert.deepEqual(pending, [true, false]);
  });
  it('409 METHOD_MISMATCH → refused, pending cleared, not stale', async () => {
    mockFetch(409, fixture('method-mismatch.error.json'));
    const pending: boolean[] = [];
    const r = await attemptDisposition({ auth: AUTH, dismissal: row(), kind: 'walker', idempotencyKey: 'k', setPending: (p) => pending.push(p) });
    assert.equal(r.kind, 'refused');
    if (r.kind === 'refused') {
      assert.equal(r.code, 'METHOD_MISMATCH');
      assert.equal(r.stale, false);
    }
    assert.deepEqual(pending, [true, false]);
  });
  it('409 VERSION_CONFLICT → refused + stale flag', async () => {
    mockFetch(409, { code: 'VERSION_CONFLICT', message: 'stale' });
    const r = await attemptDisposition({ auth: AUTH, dismissal: row(), kind: 'absent', idempotencyKey: 'k', setPending: () => {} });
    assert.equal(r.kind === 'refused' && r.stale, true);
  });
  it('200 with an unexpected body is unconfirmed, not success', async () => {
    mockFetch(200, row({ state: 'expected', version: 2 }));
    const r = await attemptDisposition({ auth: AUTH, dismissal: row(), kind: 'absent', idempotencyKey: 'k', setPending: () => {} });
    assert.equal(r.kind, 'unconfirmed');
  });
  it('a request that never answers is aborted → outcome unknown, pending cleared', async () => {
    mock.method(globalThis, 'fetch', (_u: unknown, init?: RequestInit) =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new Error('aborted')));
      }));
    const pending: boolean[] = [];
    const r = await attemptDisposition({ auth: AUTH, dismissal: row(), kind: 'absent', idempotencyKey: 'k', setPending: (p) => pending.push(p), timeoutMs: 20 });
    assert.equal(r.kind, 'refused');
    if (r.kind === 'refused') assert.match(r.message, /^Outcome unknown/);
    assert.deepEqual(pending, [true, false]);
  });
});

describe('P2-131t copy: never implies release, hold clearance or guardian authority', () => {
  const POSITIVE = /\b(released|release(d)? (complete|done)|collected|picked up|handed over|handoff|hold (cleared|lifted|removed|released)|authori[sz]ed|guardian|undo)\b/i;
  const strip = (s: string) => s.replace(/not a (vehicle )?pickup( release)?/gi, '').replace(/is not a pickup release/gi, '');
  const texts = [
    ...DISPOSITION_KINDS.map(recordedDispositionLabel),
    ...DISPOSITION_KINDS.map(actionButtonLabel),
    DISPOSITION_EFFECT_NOTE,
    ...['METHOD_MISMATCH', 'SESSION_CLOSED', 'SESSION_NOT_ACTIVE', 'VERSION_CONFLICT', 'STALE_VERSION', 'INVALID_TRANSITION', 'ROLE_DENIED', 'CLASSROOM_DENIED', 'CROSS_SCHOOL_DENIED', 'DISMISSAL_NOT_FOUND', 'IDEMPOTENCY_KEY_REUSE', 'VALIDATION', 'ANY_NEW'].map((code) => dispositionErrorMessage({ status: 409, code })),
  ];
  for (const t of texts) {
    it(`"${t.slice(0, 50)}…"`, () => {
      assert.doesNotMatch(strip(t), POSITIVE);
      assert.doesNotMatch(strip(t), /releas/i);
    });
  }
  it('labels say "Recorded:" and the note says holds and authority are unchanged', () => {
    for (const k of DISPOSITION_KINDS) assert.match(recordedDispositionLabel(k), /^Recorded: /);
    assert.match(DISPOSITION_EFFECT_NOTE, /not a pickup release/);
    assert.match(DISPOSITION_EFFECT_NOTE, /Holds, cases and pickup authority are unchanged/);
  });
});

describe('P2-131t panel render (classroom)', () => {
  const props = (rows: DismissalDto[], extra: Record<string, unknown> = {}) => ({
    rows,
    roles: ['classroom_staff'],
    assignedClassroomIds: [ROOM],
    online: true,
    busyId: null,
    errors: {},
    onRecord: () => {},
    ...extra,
  });
  const render = (p: ReturnType<typeof props>) => renderToStaticMarkup(createElement(ClassroomDispositionPanel, p));

  it('eligible assigned row shows the three actions; held/final/unassigned rows show none', () => {
    const html = render(props([
      row({ dismissalId: 'ok-1' }),
      row({ dismissalId: 'held-1', state: 'held', disposition: 'held' }),
      row({ dismissalId: 'ret-1', state: 'dismissed_other_method', disposition: 'retained' }),
      row({ dismissalId: 'other-room', classroomId: 'room-other' }),
      row({ dismissalId: 'car-flow', state: 'ready_for_pickup', visitId: 'v' }),
    ]));
    assert.match(html, /data-testid="disposition-row-ok-1"/);
    for (const id of ['held-1', 'ret-1', 'other-room', 'car-flow']) {
      assert.doesNotMatch(html, new RegExp(`disposition-row-${id}`), id);
    }
    assert.equal((html.match(/data-testid="disposition-(absent|bus|walker)"/g) ?? []).length, 3);
  });
  it('recorded rows are listed as "Recorded: …" with no undo / correction control', () => {
    const html = render(props([
      row({ dismissalId: 'b', state: 'dismissed_other_method', otherMethod: 'bus', version: 2 }),
      row({ dismissalId: 'a', state: 'absent', version: 2 }),
    ]));
    assert.match(html, /Recorded: bus \(not a vehicle pickup\)/);
    assert.match(html, /Recorded: absent/);
    assert.doesNotMatch(html, /<button[^>]*>[^<]*(Undo|Correct|Revert|Clear)/i);
    assert.match(html, /disposition-none/);
  });
  it('offline disables actions; busy row shows pending', () => {
    const off = render(props([row()], { online: false }));
    assert.match(off, /<button[^>]*disabled=""[^>]*data-testid="disposition-absent"/);
    const busy = render(props([row()], { busyId: row().dismissalId }));
    assert.match(busy, /disposition-pending/);
  });
  it('confirmation step names the action and says it cannot be corrected here', () => {
    const html = render(props([row()], { initialConfirm: { dismissalId: row().dismissalId, kind: 'walker' } }));
    assert.match(html, /Record walker for .*It can&#x27;t be corrected here\./);
  });
  it('server refusal and notice render as alerts', () => {
    const msg = dispositionErrorMessage({ status: 409, code: 'METHOD_MISMATCH' });
    const html = render(props([row()], { errors: { [row().dismissalId]: msg }, notice: { tone: 'error', text: msg } }));
    assert.match(html, /role="alert" data-testid="disposition-notice"/);
    assert.match(html, /data-testid="disposition-error"/);
  });
  it('non-classroom roles render nothing', () => {
    assert.equal(render(props([row()], { roles: ['pickup_staff', 'rcc_operator'] })), '');
  });
});

describe('P2-131t: recording does not change release / hold UI elsewhere', () => {
  const bus = row({ state: 'dismissed_other_method', otherMethod: 'bus', version: 2 });
  it('recorded rows still block handoff (isRetainedDismissal unchanged)', () => {
    assert.equal(isRetainedDismissal(bus), true);
    assert.equal(isRetainedDismissal(row({ state: 'absent' })), true);
    const html = renderToStaticMarkup(createElement(DismissalCard, { dismissal: { ...bus, visitId: 'v' }, workspace: 'pickup', online: true, busy: false }));
    assert.match(html, /<button[^>]*disabled=""[^>]*data-testid="handoff-control"/);
    assert.match(html, /Recorded: bus/);
    assert.doesNotMatch(html, /Retained \/ supervised/);
  });
  it('supervision view: recorded label for classroom dispositions; held and retained unchanged', () => {
    assert.deepEqual(supervisionView(bus), { kind: 'recorded', disposition: 'bus', label: 'Recorded: bus (not a vehicle pickup)' });
    assert.match(supervisionSummary(bus), /^Recorded: bus .* not a pickup release$/);
    assert.equal(supervisionView(row({ state: 'held' })).kind, 'held');
    assert.equal(supervisionView(row({ state: 'dismissed_other_method', disposition: 'retained' })).kind, 'retained');
    assert.equal(supervisionView(row({ state: 'dismissed_other_method' })).kind, 'retained');
  });
  it('classroom page: panel wired; success applied only from the server row; recorded rows off the staging board', () => {
    const page = readSrc('app/classroom/page.tsx');
    assert.match(page, /<ClassroomDispositionPanel/);
    assert.match(page, /applyDismissal\(result\.outcome\.row\)/);
    assert.doesNotMatch(page, /applyDismissal\(\{\s*\.\.\.dismissal/);
    assert.match(page, /!recordedDisposition\(d\) &&/);
    const fn = page.slice(page.indexOf('async function recordDisposition'), page.indexOf('async function commitHold'));
    assert.ok(fn.length > 200, 'recordDisposition found');
    assert.doesNotMatch(fn, /holdDismissal|retainDismissal|authorizeHandoff|confirmPhysicalHandoff/);
  });
  it('no correction / undo route is called anywhere in teacher-web', () => {
    const api = readSrc('lib/api.ts');
    assert.doesNotMatch(api, /(undo|correct|revert)-?(disposition|absent)/i);
  });
});
