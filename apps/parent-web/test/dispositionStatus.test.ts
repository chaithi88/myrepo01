/**
 * TASK-P2-131p — read-only classroom disposition status (ADR-014 / P2-131a), built against main's
 * contract fixtures parent-today-child.{absent,bus,walker,reverted-expected}.response.json.
 * The walker fixture landed in P2-131a2 (3fb49100). Reverted-expected is P2-131a4 (§10.4 / §11.4).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mapParentTodayToSnapshot } from '../src/api/mapParentToday.ts';
import { childDisposition } from '../src/lib/dispositionStatus.ts';
import { ChildCard } from '../src/components/ChildCard.tsx';
import { parentViewDismissalLabel } from '../src/lib/dismissalLabels.ts';
import type { ParentTodayChildDto, ParentTodayResponse, TodayChildCard } from '../src/api/types.ts';

const FIX = new URL('../../../packages/contracts/fixtures/responses/', import.meta.url);
const load = (f: string) => JSON.parse(readFileSync(new URL(f, FIX), 'utf8')) as ParentTodayChildDto;

function snap(child: unknown): TodayChildCard {
  const dto: ParentTodayResponse = {
    generatedAt: '2026-12-03T22:00:00.000Z',
    schoolId: 's',
    schoolName: 'Synthetic School',
    timezone: 'America/Chicago',
    schoolDate: '2026-12-03',
    guardian: { userId: 'g', displayName: 'Guardian' },
    children: [child as ParentTodayChildDto],
    privacyNote: 'n',
  };
  return mapParentTodayToSnapshot(dto).children[0]!;
}
const html = (c: TodayChildCard) =>
  renderToStaticMarkup(createElement(ChildCard, { child: c, actionsDisabled: false, onRequestPlanChange: () => {} }));

describe('disposition from contract fixtures', () => {
  it('absent fixture → Absent; existing broadStatus/dismissalLabel meaning unchanged', () => {
    const c = snap(load('parent-today-child.absent.response.json'));
    assert.deepEqual(c.disposition, { kind: 'absent', label: 'Absent (recorded by school)' });
    assert.equal(c.broadStatus, 'other_method'); // unchanged mapping of server `other`
    assert.equal(c.dismissalState, 'absent');
    assert.equal(c.dismissalLabel, 'Absent'); // existing label unchanged
  });
  it('bus fixture → Bus; existing labels unchanged', () => {
    const c = snap(load('parent-today-child.bus.response.json'));
    assert.deepEqual(c.disposition, { kind: 'bus', label: 'Bus (recorded by school; not a vehicle pickup)' });
    assert.equal(c.broadStatus, 'other_method');
    assert.equal(c.dismissalLabel, 'Other method');
  });
  it('official walker fixture (P2-131a2 / 3fb49100) → Walker; existing labels unchanged', () => {
    const c = snap(load('parent-today-child.walker.response.json'));
    assert.deepEqual(c.disposition, { kind: 'walker', label: 'Walker (recorded by school; not a vehicle pickup)' });
    assert.equal(c.broadStatus, 'other_method');
    assert.equal(c.dismissalLabel, 'Other method');
    assert.equal(c.pickupMethod, 'walker');
  });
  it('every parent-today-child response fixture on main maps without throwing', () => {
    const files = readdirSync(FIX).filter((f) => f.startsWith('parent-today-child.') && f.endsWith('.response.json'));
    assert.ok(files.includes('parent-today-child.walker.response.json'));
    assert.ok(files.includes('parent-today-child.reverted-expected.response.json'));
    assert.ok(files.length >= 4);
    for (const f of files) assert.doesNotThrow(() => snap(load(f)), f);
  });
});

describe('absent / unknown / inconsistent field fails closed (no disposition shown)', () => {
  const base = load('parent-today-child.bus.response.json');
  it('otherMethod missing entirely (Backend P2-131b not live) → no disposition, no crash, existing UI intact', () => {
    const { otherMethod: _o, ...legacy } = base;
    const c = snap(legacy);
    assert.equal(c.disposition, null);
    assert.equal(c.dismissalLabel, 'Other method');
    assert.equal(c.broadStatus, 'other_method');
    assert.doesNotMatch(html(c), /disposition-status/);
  });
  it('retained (dismissed_other_method + otherMethod null) → unchanged, no disposition', () => {
    assert.equal(snap({ ...base, otherMethod: null }).disposition, null);
  });
  it('unknown otherMethod value, wrong type, or otherMethod on a non-disposition state → ignored', () => {
    for (const bad of ['car', 'BUS', '', 7, {}, []]) assert.equal(snap({ ...base, otherMethod: bad }).disposition, null, String(bad));
    for (const st of ['expected', 'handed_over', 'held', 'release_authorized', null]) {
      assert.equal(snap({ ...base, dismissalState: st, otherMethod: 'bus' }).disposition, null, String(st));
    }
    const abs = load('parent-today-child.absent.response.json');
    assert.equal(snap({ ...abs, otherMethod: 'bus' }).disposition, null);
  });
  it('only linked (active) children: pending-school-approval shows nothing', () => {
    assert.equal(snap({ ...base, relationshipStatus: 'pending-school-approval' }).disposition, null);
    assert.equal(childDisposition({ relationshipStatus: undefined, dismissalState: 'absent' }), null);
  });
});

describe('privacy: no staff names / reason text ever render', () => {
  const LEAKS = {
    recordedBy: 'Ms. Teacher-Leak',
    recordedByName: 'Ms. Teacher-Leak',
    staffName: 'Ms. Teacher-Leak',
    actorName: 'Ms. Teacher-Leak',
    classroomStaff: { displayName: 'Ms. Teacher-Leak', userId: 'staff-1' },
    reason: 'REASON-TEXT-LEAK sick at home',
    marked_absent: 'REASON-TEXT-LEAK',
    holdReason: 'REASON-TEXT-LEAK',
    note: 'REASON-TEXT-LEAK',
    disposition: { by: 'Ms. Teacher-Leak', reason: 'REASON-TEXT-LEAK' },
  };
  for (const f of ['parent-today-child.absent.response.json', 'parent-today-child.bus.response.json']) {
    it(`${f} + leaking payload keys: not in mapped card, not in markup`, () => {
      const dto = { ...load(f), ...LEAKS };
      const c = snap(dto);
      const serialized = JSON.stringify(c) + html(c);
      assert.doesNotMatch(serialized, /Teacher-Leak|REASON-TEXT-LEAK|sick at home|staff-1/);
      assert.ok(c.disposition, 'still shows the disposition itself');
      assert.deepEqual(Object.keys(c.disposition!).sort(), ['kind', 'label']);
    });
  }
});

describe('grants nothing / does not redefine existing statuses', () => {
  it('disposition badge adds no button, form, input, select or link vs a plain child', () => {
    const plain = html(snap({ ...load('parent-today-child.bus.response.json'), dismissalState: 'expected', otherMethod: null, broadStatus: 'expected' }));
    const withD = html(snap(load('parent-today-child.bus.response.json')));
    const count = (h: string, re: RegExp) => (h.match(re) ?? []).length;
    // P2-131p follow-up: the only difference is the HIDDEN self-report button (one fewer); nothing is added.
    assert.equal(count(withD, /<button/g), count(plain, /<button/g) - 1);
    for (const re of [/<form/g, /<input/g, /<select/g, /<textarea/g, /<a /g]) assert.equal(count(withD, re), count(plain, re), String(re));
    assert.match(withD, /data-testid="disposition-status"/);
    assert.match(withD, /data-disposition="bus"/);
  });
  it('wording never implies collected / released / handed over', () => {
    for (const k of ['absent', 'bus', 'walker'] as const) {
      const d = childDisposition({ relationshipStatus: 'active', dismissalState: k === 'absent' ? 'absent' : 'dismissed_other_method', otherMethod: k === 'absent' ? null : k })!;
      assert.doesNotMatch(d.label, /collected|released|handed|picked up|authorized/i);
      assert.match(d.label, /recorded by school/);
    }
  });
  it('existing dismissal labels are untouched', () => {
    assert.equal(parentViewDismissalLabel('absent'), 'Absent');
    assert.equal(parentViewDismissalLabel('dismissed_other_method'), 'Other method');
    assert.equal(parentViewDismissalLabel('handed_over'), 'Handed over');
  });
  it('source has no mutation wiring (no API call, mutation or fetch in the disposition module/card path)', () => {
    const lib = readFileSync(new URL('../src/lib/dispositionStatus.ts', import.meta.url), 'utf8');
    const code = lib.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /fetch\(|POST|api\.|mark-absent|dismiss-other-method|import /);
  });
});
