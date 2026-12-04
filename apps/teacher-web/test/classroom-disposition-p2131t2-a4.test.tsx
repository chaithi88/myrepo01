/**
 * TASK-P2-131t2 a4/a4b — Teacher deltas from evidence/handoffs/TASK-P2-131a-architect.md §10.2 and §11.4
 * (main d3c97391; Q1–Q3 approved as reported by Coordinator; OpenAPI DispositionReasonCode,
 * DismissalRevertRequest; fixtures under packages/contracts/fixtures/responses).
 *
 *  §10.2.1 optional reasonCode (never required, never defaulted, closed enum); METHOD_MISMATCH → plan-change, no override.
 *  §10.2.2 no teacher revert control; 403 ROLE_DENIED on /revert is expected (teacher never calls it).
 *  §10.2.3 / §11.4 reverted row renders as any other `expected` row; still-bound absent keeps its tag.
 */
import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dismissOtherMethod, markDismissalAbsent } from '../src/lib/api';
import {
  buildDismissOtherMethodBody,
  buildMarkAbsentBody,
  DISPOSITION_REASON_CODES,
  DISPOSITION_REASON_LABELS,
  dispositionEligibility,
  dispositionErrorMessage,
  isDispositionReasonCode,
  recordedDisposition,
} from '../src/lib/classroomDisposition';
import { attemptDisposition } from '../src/lib/dispositionAction';
import { supervisionView } from '../src/lib/holdDisplay';
import { ClassroomDispositionPanel } from '../src/components/ClassroomDispositionPanel';
import { DismissalCard } from '../src/components/DismissalCard';
import type { DismissalDto } from '../src/lib/types';

const ROOT = join(__dirname, '..', '..', '..');
const FIX = join(ROOT, 'packages', 'contracts', 'fixtures', 'responses');
const fixture = <T = unknown>(n: string): T => JSON.parse(readFileSync(join(FIX, n), 'utf8')) as T;
const ROOM = 'room-synthetic-3b';
const TEACHER = { roles: ['classroom_staff'], assignedClassroomIds: [ROOM] };
const AUTH = { actorId: 'a', schoolId: '22222222-2222-4222-8222-222222222201', accessToken: 'eyJ.synthetic.test' };
const row = (o: Partial<DismissalDto> = {}): DismissalDto => ({
  dismissalId: '55555555-5555-4555-8555-555555555531',
  sessionId: 'bbbb2222-2222-4222-8222-222222222231',
  schoolId: AUTH.schoolId,
  studentId: '44444444-4444-4444-8444-444444444431',
  visitId: null,
  state: 'expected',
  releaseCommitId: null,
  version: 1,
  classroomId: ROOM,
  ...o,
});
function mockFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return calls;
}
afterEach(() => mock.restoreAll());

describe('a4 §10.2.1 optional reasonCode (closed enum, never required, never defaulted)', () => {
  it('enum equals the contract DispositionReasonCode enum (openapi)', () => {
    const yaml = readFileSync(join(ROOT, 'packages', 'contracts', 'openapi', 'openapi.yaml'), 'utf8');
    const m = yaml.match(/DispositionReasonCode:[\s\S]*?enum: \[([^\]]+)\]/);
    assert.ok(m, 'DispositionReasonCode in openapi');
    assert.deepEqual(m![1].split(',').map((x) => x.trim()), [...DISPOSITION_REASON_CODES]);
    for (const c of DISPOSITION_REASON_CODES) assert.ok(DISPOSITION_REASON_LABELS[c]);
  });
  it('without a reason the bodies are exactly the existing valid fixtures (no reasonCode key, no null)', () => {
    assert.deepEqual(buildMarkAbsentBody(row()), fixture('mark-absent-request.valid.json'));
    assert.deepEqual(buildDismissOtherMethodBody(row(), 'bus'), fixture('dismiss-other-method-request.bus.valid.json'));
    for (const b of [buildMarkAbsentBody(row()), buildMarkAbsentBody(row(), null), buildDismissOtherMethodBody(row(), 'walker', undefined)]) {
      assert.equal('reasonCode' in b, false);
    }
  });
  it('with a chosen reason the bodies equal the contract reason-code fixtures', () => {
    assert.deepEqual(buildMarkAbsentBody(row(), 'school_record'), fixture('mark-absent-request.reason-code.valid.json'));
    assert.deepEqual(buildDismissOtherMethodBody(row(), 'bus', 'parent_contacted_school'), fixture('dismiss-other-method-request.reason-code.valid.json'));
  });
  it('unknown code (contract invalid fixture) is refused client-side; free text is not a field', () => {
    const bad = fixture<{ reasonCode: string }>('mark-absent-request.unknown-reason.invalid.json').reasonCode;
    assert.equal(isDispositionReasonCode(bad), false);
    assert.throws(() => buildMarkAbsentBody(row(), bad as 'school_record'));
    assert.throws(() => buildDismissOtherMethodBody(row(), 'bus', bad as 'school_record'));
    for (const b of [buildMarkAbsentBody(row(), 'other_documented'), buildDismissOtherMethodBody(row(), 'walker', 'classroom_report')]) {
      assert.equal('reason' in b, false);
    }
  });
  it('requests carry reasonCode only when chosen (mock fetch, both routes)', async () => {
    const calls = mockFetch(200, fixture('dismissal-row.absent.response.json'));
    await markDismissalAbsent(AUTH, row(), 'k1');
    await markDismissalAbsent(AUTH, row(), 'k2', undefined, 'classroom_report');
    mock.restoreAll();
    const calls2 = mockFetch(200, fixture('dismissal-row.bus.response.json'));
    await dismissOtherMethod(AUTH, row(), 'bus', 'k3');
    await dismissOtherMethod(AUTH, row(), 'bus', 'k4', undefined, 'school_record');
    const bodies = [...calls, ...calls2].map((c) => JSON.parse(String(c.init?.body)));
    assert.deepEqual(bodies, [
      { expectedVersion: 1 },
      { expectedVersion: 1, reasonCode: 'classroom_report' },
      { expectedVersion: 1, method: 'bus' },
      { expectedVersion: 1, method: 'bus', reasonCode: 'school_record' },
    ]);
  });
  it('attemptDisposition forwards the chosen reason and omits it otherwise', async () => {
    const calls = mockFetch(200, fixture('dismissal-row.absent.response.json'));
    const base = { auth: AUTH, dismissal: row(), kind: 'absent' as const, setPending: () => {} };
    assert.equal((await attemptDisposition({ ...base, idempotencyKey: 'a' })).kind, 'recorded');
    assert.equal((await attemptDisposition({ ...base, idempotencyKey: 'b', reasonCode: 'parent_contacted_school' })).kind, 'recorded');
    assert.deepEqual(calls.map((c) => JSON.parse(String(c.init?.body))), [
      { expectedVersion: 1 },
      { expectedVersion: 1, reasonCode: 'parent_contacted_school' },
    ]);
  });
  it('panel confirm step offers an OPTIONAL closed reason (default "No reason code"); no free-text input', () => {
    const html = renderToStaticMarkup(createElement(ClassroomDispositionPanel, {
      rows: [row()], roles: ['classroom_staff'], assignedClassroomIds: [ROOM], online: true, busyId: null, errors: {},
      onRecord: () => {}, initialConfirm: { dismissalId: row().dismissalId, kind: 'bus' },
    }));
    assert.match(html, /Reason \(optional\)/);
    assert.match(html, /<option value="" selected="">No reason code<\/option>|<option value="">No reason code<\/option>/);
    for (const c of DISPOSITION_REASON_CODES) assert.match(html, new RegExp(`<option value="${c}"`));
    assert.doesNotMatch(html, /<textarea|type="text"/);
    assert.match(html, /data-testid="disposition-confirm-button"/);
  });
  it('Q3 approved: METHOD_MISMATCH copy points to the plan-change process and says there is no override', () => {
    const msg = dispositionErrorMessage({ status: 409, code: 'METHOD_MISMATCH' });
    assert.match(msg, /plan-change process/);
    assert.match(msg, /no override/);
    assert.match(msg, /or there is no plan/);
    assert.match(msg, /Nothing recorded\.$/);
    assert.doesNotMatch(msg, /\b(released|authori[sz]ed|bypass|force)\b/i);
  });
  it('new/unknown refusal codes fail closed (INVALID_STATE known; others generic)', () => {
    assert.match(dispositionErrorMessage({ status: 409, code: 'INVALID_STATE' }), /^Not recorded.*Nothing recorded\.$/);
    assert.match(dispositionErrorMessage({ status: 409, code: 'SOMETHING_FROM_A5' }), /^Not recorded — the server refused \(SOMETHING_FROM_A5\)\. Nothing recorded\.$/);
    assert.match(dispositionErrorMessage({ status: 403, code: 'ROLE_DENIED' }), /role cannot record/);
  });
});

describe('a4 §10.2.2 no teacher revert control', () => {
  const walk = (d: string, out: string[] = []): string[] => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.(ts|tsx)$/.test(n)) out.push(p);
    }
    return out;
  };
  it('teacher-web source never references the revert route, a revert reason, or an undo/revert control', () => {
    const files = walk(join(__dirname, '..', 'src'));
    assert.ok(files.length > 20);
    for (const f of files) {
      const t = readFileSync(f, 'utf8');
      assert.doesNotMatch(t, /dismissals\/[^`'"]*\/revert|\/revert['"`]/, f);
      assert.doesNotMatch(t, /recorded_in_error|plan_changed|DispositionRevert/, f);
      assert.doesNotMatch(t, />\s*(Undo|Revert|Correct|Un-absent)\b/i, f);
    }
  });
  it('panel and recorded rows render no undo / revert / correct button', () => {
    const html = renderToStaticMarkup(createElement(ClassroomDispositionPanel, {
      rows: [row({ dismissalId: 'a', state: 'absent', version: 2 }), row({ dismissalId: 'b', state: 'dismissed_other_method', otherMethod: 'walker', version: 2 }), row({ dismissalId: 'c' })],
      roles: ['classroom_staff'], assignedClassroomIds: [ROOM], online: true, busyId: null, errors: {}, onRecord: () => {},
    }));
    assert.doesNotMatch(html, /<button[^>]*>[^<]*(Undo|Revert|Correct|Clear)/i);
    assert.match(html, /Corrections are not available here/);
  });
  it('a school_admin has no controls in teacher-web (Q1 record is RCC-side, not built here)', () => {
    const html = renderToStaticMarkup(createElement(ClassroomDispositionPanel, {
      rows: [row()], roles: ['school_admin'], assignedClassroomIds: [ROOM], online: true, busyId: null, errors: {}, onRecord: () => {},
    }));
    assert.equal(html, '');
    assert.equal(dispositionEligibility(row(), { roles: ['school_admin'], assignedClassroomIds: [ROOM] }).ok, false);
  });
});

describe('a4 §10.2.3 / §11.4 reverted rows render as plain expected; still-bound absent keeps its tag', () => {
  const reverted = fixture<DismissalDto>('dismissal-row.reverted-expected.response.json');
  const bound = fixture<DismissalDto>('dismissal-row.reverted-expected-bound.response.json');
  it('reverted 200 fixture: no tag, not supervised, ordinary actions offered again', () => {
    assert.equal(reverted.state, 'expected');
    assert.equal(reverted.visitId, null);
    assert.equal(recordedDisposition(reverted), null);
    assert.equal(supervisionView(reverted).kind, 'none');
    assert.deepEqual(dispositionEligibility(reverted, TEACHER), { ok: true, methods: ['absent', 'bus', 'walker'] });
    const html = renderToStaticMarkup(createElement(DismissalCard, { dismissal: reverted, workspace: 'classroom', online: true, busy: false }));
    assert.doesNotMatch(html, /Recorded:|Retained|Held — not collected/);
  });
  it('the row after a revert replaces the recorded one: tag disappears (state wins over any leftover otherMethod)', () => {
    const before = row({ state: 'dismissed_other_method', otherMethod: 'bus', version: 2 });
    assert.equal(recordedDisposition(before), 'bus');
    const after = { ...reverted, otherMethod: null } as DismissalDto;
    assert.equal(recordedDisposition(after), null);
    // not a contract shape, fail closed: expected + leftover tag → no tag AND no action
    const odd = row({ state: 'expected', otherMethod: 'bus' });
    assert.equal(recordedDisposition(odd), null);
    assert.equal(dispositionEligibility(odd, TEACHER).ok, false);
  });
  it('§11.4: the old "visitId still set after revert → show in-flow state" rendering is not present', () => {
    // valid DismissalRow shape, but no longer a revert 200 (Q-A13): shown exactly like any expected row
    assert.equal(supervisionView(bound).kind, 'none');
    const html = renderToStaticMarkup(createElement(DismissalCard, { dismissal: bound, workspace: 'classroom', online: true, busy: false }));
    assert.doesNotMatch(html, /in flow|in-flow|Recorded:/i);
    const src = readFileSync(join(__dirname, '..', 'src', 'lib', 'holdDisplay.ts'), 'utf8') + readFileSync(join(__dirname, '..', 'src', 'lib', 'classroomDisposition.ts'), 'utf8');
    assert.doesNotMatch(src, /in-flow|in flow state/i);
  });
  it('§11.4: an absent row whose visit is still bound keeps the absent tag and gets no action', () => {
    const absentBound = row({ state: 'absent', visitId: '66666666-6666-4666-8666-666666666631', version: 2 });
    assert.equal(recordedDisposition(absentBound), 'absent');
    assert.equal(dispositionEligibility(absentBound, TEACHER).ok, false);
    const html = renderToStaticMarkup(createElement(DismissalCard, { dismissal: absentBound, workspace: 'classroom', online: true, busy: false }));
    assert.match(html, /Recorded: absent/);
  });
  it('no release/hold/guardian wording in the a4 copy', () => {
    const msg = dispositionErrorMessage({ status: 409, code: 'METHOD_MISMATCH' });
    assert.doesNotMatch(msg, /releas|hold|guardian|collected/i);
    for (const l of Object.values(DISPOSITION_REASON_LABELS)) assert.doesNotMatch(l, /releas|hold|guardian|collected|authori/i);
  });
});
