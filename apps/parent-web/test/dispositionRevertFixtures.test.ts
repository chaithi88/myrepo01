/**
 * TASK-P2-131p follow-up 3 (P2-131a4 / a4b on main d3c97391).
 * Official contract fixtures only (no live Backend — Avery Synthetic 211b90bc is unmerged).
 *
 * §10.4 / §11.4: after a school_admin Q2 revert the child is an ordinary expected row —
 * no Absent/Bus/Walker badge, no leftover otherMethod, no visible "reverted-from" mark,
 * Self-report and Request plan change return. Staff / reason / revert-actor fields never render.
 * t461u item 7: existing broadStatus / dismissalLabel meanings unchanged.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mapParentTodayToSnapshot } from '../src/api/mapParentToday.ts';
import {
  childDisposition,
  isOrdinaryExpectedChild,
  pickDispositionSource,
} from '../src/lib/dispositionStatus.ts';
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

const REVERT_LEAKS = {
  recordedBy: 'Ms. Teacher-Leak',
  recordedByName: 'Ms. Teacher-Leak',
  staffName: 'Ms. Teacher-Leak',
  actorName: 'Admin-Leak',
  actorRole: 'school_admin',
  reason: 'REASON-TEXT-LEAK recorded_in_error',
  reasonCode: 'recorded_in_error',
  staffReasonCode: 'plan_changed',
  revertedBy: 'Admin-Leak',
  revertedFrom: 'absent',
  fromState: 'absent',
  toState: 'expected',
  responsibleStaffId: 'staff-1',
  note: 'REASON-TEXT-LEAK',
};

function chrome(h: string) {
  return {
    disposition: /data-testid="disposition-status"/.test(h),
    selfReport: /data-testid="self-report-arrival"/.test(h),
    planChange: /data-testid="request-plan-change"/.test(h),
    badges: [...h.matchAll(/class="badge[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1].trim()),
    buttons: [...h.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1].trim()),
  };
}

describe('official fixtures: walker (3fb49100) and Q2 revert (P2-131a4)', () => {
  it('parent-today-child.walker.response.json → Walker badge; existing labels unchanged; no Self-report', () => {
    const c = snap(load('parent-today-child.walker.response.json'));
    assert.deepEqual(c.disposition, { kind: 'walker', label: 'Walker (recorded by school; not a vehicle pickup)' });
    assert.equal(c.broadStatus, 'other_method');
    assert.equal(c.dismissalLabel, 'Other method');
    const h = html(c);
    const ch = chrome(h);
    assert.equal(ch.disposition, true);
    assert.equal(ch.selfReport, false);
    assert.equal(ch.planChange, true);
    assert.match(h, /data-disposition="walker"/);
  });

  it('parent-today-child.reverted-expected.response.json → ordinary expected, badge gone, actions restored', () => {
    const fixture = load('parent-today-child.reverted-expected.response.json');
    assert.equal(fixture.dismissalState, 'expected');
    assert.equal(fixture.otherMethod, null);
    assert.equal(fixture.broadStatus, 'expected');
    const c = snap(fixture);
    assert.equal(c.disposition, null);
    assert.equal(c.broadStatus, 'expected'); // not "other_method" leftover
    assert.equal(c.dismissalState, 'expected');
    assert.equal(c.dismissalLabel, 'Expected');
    assert.equal(c.pickupMethod, 'none'); // fixture pickupMethod is null
    const h = html(c);
    const ch = chrome(h);
    assert.equal(ch.disposition, false);
    assert.equal(ch.selfReport, true);
    assert.equal(ch.planChange, true);
    assert.deepEqual(ch.buttons, ['Request plan change', 'Self-report arrival']);
    assert.doesNotMatch(h, /reverted|recorded_in_error|plan_changed|school_admin/i);
    assert.deepEqual(ch.badges, ['Expected', 'Expected']);
  });

  it('reverted child is indistinguishable from a never-dispositioned expected child with the same plan', () => {
    const reverted = html(snap(load('parent-today-child.reverted-expected.response.json')));
    const ordinary = html(snap({
      ...load('parent-today-child.reverted-expected.response.json'),
      displayName: 'Synthetic Student',
    }));
    // Same chrome: status, labels, buttons. (displayName is already the same in the fixture.)
    assert.equal(chrome(reverted).disposition, chrome(ordinary).disposition);
    assert.deepEqual(chrome(reverted).buttons, chrome(ordinary).buttons);
    assert.deepEqual(chrome(reverted).badges, chrome(ordinary).badges);
    assert.doesNotMatch(reverted, /reverted-from|Reverted|previously absent/i);
  });

  it('absent → revert: badge disappears and Self-report returns (same student, official fixtures)', () => {
    const before = html(snap(load('parent-today-child.absent.response.json')));
    const after = html(snap(load('parent-today-child.reverted-expected.response.json')));
    assert.match(before, /data-disposition="absent"/);
    assert.doesNotMatch(before, /self-report-arrival/);
    assert.doesNotMatch(after, /disposition-status/);
    assert.match(after, /self-report-arrival/);
    assert.match(after, /request-plan-change/);
    assert.match(before, /request-plan-change/);
  });

  it('bus / walker → revert: same restoration (official fixtures, then official reverted fixture)', () => {
    for (const f of ['parent-today-child.bus.response.json', 'parent-today-child.walker.response.json']) {
      const before = html(snap(load(f)));
      assert.match(before, /disposition-status/);
      assert.doesNotMatch(before, /self-report-arrival/);
    }
    const after = chrome(html(snap(load('parent-today-child.reverted-expected.response.json'))));
    assert.equal(after.disposition, false);
    assert.equal(after.selfReport, true);
  });
});

describe('revert leftover / leak fields never render (fail closed)', () => {
  it('official reverted fixture plus staff, reason and revert-actor keys: not in the card or markup', () => {
    const c = snap({ ...load('parent-today-child.reverted-expected.response.json'), ...REVERT_LEAKS });
    assert.equal(c.disposition, null);
    const serialized = JSON.stringify(c) + html(c);
    assert.doesNotMatch(serialized, /Teacher-Leak|Admin-Leak|REASON-TEXT-LEAK|recorded_in_error|plan_changed|staff-1|school_admin/);
    assert.equal('revertedBy' in c, false);
    assert.equal('reasonCode' in c, false);
    assert.equal('actorRole' in c, false);
    assert.equal('staffReasonCode' in c, false);
    const ch = chrome(html(c));
    assert.equal(ch.disposition, false);
    assert.equal(ch.selfReport, true);
  });

  it('leftover otherMethod on an expected row is ignored (no leftover Bus/Walker chip)', () => {
    const c = snap({ ...load('parent-today-child.reverted-expected.response.json'), otherMethod: 'bus' });
    assert.equal(c.disposition, null);
    assert.doesNotMatch(html(c), /disposition-status|Bus \(recorded/);
    assert.match(html(c), /self-report-arrival/);
  });

  it('pickDispositionSource forwards only the three allowlisted fields', () => {
    const picked = pickDispositionSource({
      ...load('parent-today-child.reverted-expected.response.json'),
      ...REVERT_LEAKS,
    } as never);
    assert.deepEqual(Object.keys(picked).sort(), ['dismissalState', 'otherMethod', 'relationshipStatus']);
    assert.equal(childDisposition(picked), null);
  });

  it('mapper source uses pickDispositionSource (no wholesale copy of the DTO)', () => {
    const src = readFileSync(new URL('../src/api/mapParentToday.ts', import.meta.url), 'utf8');
    assert.match(src, /pickDispositionSource\(/);
    assert.match(src, /childDisposition\(/);
  });
});

describe('Q2 helpers (fail without the production change)', () => {
  it('isOrdinaryExpectedChild is true only for an active expected row with a clear otherMethod', () => {
    const fixture = load('parent-today-child.reverted-expected.response.json');
    assert.equal(isOrdinaryExpectedChild(pickDispositionSource(fixture)), true);
    assert.equal(isOrdinaryExpectedChild(pickDispositionSource(load('parent-today-child.walker.response.json'))), false);
    assert.equal(isOrdinaryExpectedChild(pickDispositionSource(load('parent-today-child.absent.response.json'))), false);
    assert.equal(isOrdinaryExpectedChild({ relationshipStatus: 'pending-school-approval', dismissalState: 'expected', otherMethod: null }), false);
  });
  it('childDisposition returns null for an ordinary expected / reverted row', () => {
    assert.equal(childDisposition(pickDispositionSource(load('parent-today-child.reverted-expected.response.json'))), null);
  });
});

describe('existing meanings stay put (t461u item 7); no parent revert/record action', () => {
  it('dismissal labels for expected / absent / dismissed_other_method are unchanged', () => {
    assert.equal(parentViewDismissalLabel('expected'), 'Expected');
    assert.equal(parentViewDismissalLabel('absent'), 'Absent');
    assert.equal(parentViewDismissalLabel('dismissed_other_method'), 'Other method');
  });
  it('disposition module and ChildCard still have no record or revert mutation', () => {
    const lib = readFileSync(new URL('../src/lib/dispositionStatus.ts', import.meta.url), 'utf8');
    const card = readFileSync(new URL('../src/components/ChildCard.tsx', import.meta.url), 'utf8');
    const code = (lib + card).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /\/revert|mark-absent|dismiss-other-method|fetch\(|POST /);
  });
});
