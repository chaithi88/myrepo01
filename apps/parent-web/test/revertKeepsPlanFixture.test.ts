/**
 * TASK-P2-131p follow-up 4. Live-shaped fixtures (see test/fixtures/README.md) for a school_admin Q2 revert
 * that KEEPS the child's bus / walker pickup plan: pickupMethod stays bus|walker, dismissalState/broadStatus
 * return to expected, otherMethod is null. Validated against the OpenAPI ParentTodayChild schema.
 * Parent rules: no badge, "Expected" status, plan label "Method: Bus|Walker", Self-report + Request plan change back,
 * no staff / reason / revert-actor text. t461u item 7 meanings unchanged.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mapParentTodayToSnapshot } from '../src/api/mapParentToday.ts';
import { ChildCard } from '../src/components/ChildCard.tsx';
import type { ParentTodayChildDto, ParentTodayResponse, TodayChildCard } from '../src/api/types.ts';

// ajv + js-yaml are monorepo-hoisted (same transitive deps packages/contracts/scripts/validate-schemas.mjs uses).
const require = createRequire(import.meta.url);
const Ajv = require('ajv');
const yaml = require('js-yaml');
const addFormats = require('ajv-formats');

const OPENAPI = new URL('../../../packages/contracts/openapi/openapi.yaml', import.meta.url);
const doc = yaml.load(readFileSync(OPENAPI, 'utf8')) as { components: { schemas: Record<string, unknown> } };
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validateChild = ajv.compile(doc.components.schemas.ParentTodayChild as object);

const FIX = new URL('./fixtures/', import.meta.url);
const load = (f: string) => JSON.parse(readFileSync(new URL(f, FIX), 'utf8')) as ParentTodayChildDto;

function snap(child: unknown): TodayChildCard {
  const dto: ParentTodayResponse = {
    generatedAt: '2026-12-12T06:00:00.000Z',
    schoolId: 's',
    schoolName: 'Synthetic School',
    timezone: 'America/Chicago',
    schoolDate: '2026-12-12',
    guardian: { userId: 'g', displayName: 'Guardian' },
    children: [child as ParentTodayChildDto],
    privacyNote: 'n',
  };
  return mapParentTodayToSnapshot(dto).children[0]!;
}
const html = (c: TodayChildCard) =>
  renderToStaticMarkup(createElement(ChildCard, { child: c, actionsDisabled: false, onRequestPlanChange: () => {} }));
function chrome(h: string) {
  return {
    disposition: /data-testid="disposition-status"/.test(h),
    selfReport: /data-testid="self-report-arrival"/.test(h),
    planChange: /data-testid="request-plan-change"/.test(h),
    badges: [...h.matchAll(/class="badge[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1].trim()),
    buttons: [...h.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1].trim()),
  };
}

const CASES = [
  { plan: 'bus', label: 'Method: Bus', recorded: 'parent-today-child.bus-recorded.live.json', reverted: 'parent-today-child.bus-reverted-keeps-plan.live.json' },
  { plan: 'walker', label: 'Method: Walker', recorded: 'parent-today-child.walker-recorded.live.json', reverted: 'parent-today-child.walker-reverted-keeps-plan.live.json' },
] as const;

describe('live-shaped revert-keeps-plan fixtures: OpenAPI ParentTodayChild schema', () => {
  for (const c of CASES) {
    for (const f of [c.recorded, c.reverted]) {
      it(`${f} validates against components.schemas.ParentTodayChild`, () => {
        const ok = validateChild(load(f));
        assert.equal(ok, true, JSON.stringify(validateChild.errors));
      });
    }
  }
  it('validator is live: unknown field (accessGranted) and bad enums are rejected', () => {
    const base = load(CASES[0].reverted);
    assert.equal(validateChild({ ...base, accessGranted: true }), false);
    assert.equal(validateChild({ ...base, broadStatus: 'reverted' }), false);
    assert.equal(validateChild({ ...base, otherMethod: 'car' }), false);
    assert.equal(validateChild({ ...base, studentId: 'not-a-uuid' }), false);
  });
  it('revert keeps the plan: only broadStatus / dismissalState / otherMethod differ from the recorded payload', () => {
    for (const c of CASES) {
      const rec = load(c.recorded) as unknown as Record<string, unknown>;
      const rev = load(c.reverted) as unknown as Record<string, unknown>;
      const diff = Object.keys(rec).filter((k) => JSON.stringify(rec[k]) !== JSON.stringify(rev[k])).sort();
      assert.deepEqual(diff, ['broadStatus', 'dismissalState', 'otherMethod']);
      assert.equal(rev.pickupMethod, c.plan);
      assert.equal(rev.broadStatus, 'expected');
      assert.equal(rev.dismissalState, 'expected');
      assert.equal(rev.otherMethod, null);
      assert.deepEqual(Object.keys(rev).sort(), Object.keys(rec).sort()); // no extra staff / reason / actor fields
    }
  });
});

describe('Parent rendering of a revert that keeps the bus / walker plan', () => {
  for (const c of CASES) {
    it(`${c.plan}: recorded → badge, Self-report hidden; plan label unchanged`, () => {
      const card = snap(load(c.recorded));
      assert.equal(card.disposition?.kind, c.plan);
      const h = html(card);
      const ch = chrome(h);
      assert.equal(ch.disposition, true);
      assert.equal(ch.selfReport, false);
      assert.equal(ch.planChange, true);
      assert.ok(h.includes(c.label));
    });

    it(`${c.plan}: reverted → no badge, Expected, "${c.label}", Self-report + Request plan change restored`, () => {
      const card = snap(load(c.reverted));
      assert.equal(card.disposition, null);
      assert.equal(card.pickupMethod, c.plan);
      assert.equal(card.broadStatus, 'expected');
      assert.equal(card.dismissalState, 'expected');
      assert.equal(card.dismissalLabel, 'Expected');
      const h = html(card);
      const ch = chrome(h);
      assert.equal(ch.disposition, false);
      assert.doesNotMatch(h, /data-disposition=/);
      assert.equal(ch.selfReport, true);
      assert.equal(ch.planChange, true);
      assert.deepEqual(ch.buttons, ['Request plan change', 'Self-report arrival']);
      assert.deepEqual(ch.badges, ['Expected', 'Expected']);
      assert.ok(h.includes(c.label), `expected ${c.label} in markup`);
      assert.doesNotMatch(h, /Other method|recorded by school|not a vehicle pickup|Absent/i);
    });

    it(`${c.plan}: reverted card shows no staff, reason, revert or actor text`, () => {
      const h = html(snap(load(c.reverted)));
      assert.doesNotMatch(
        h,
        /revert|recorded_in_error|plan_changed|school_record|reasonCode|school_admin|classroom_staff|teacher|actor|Ms\.|33333333-3333-4333-8333-33333333330[24]/i,
      );
    });
  }
  for (const c of CASES) {
    it(`${c.plan}: reverted card markup is identical to the never-dispositioned expected card (live baseline captured before any record)`, () => {
      const never = load(`parent-today-child.${c.plan}-never-dispositioned.live.json`);
      assert.equal(validateChild(never), true);
      assert.deepEqual(load(c.reverted), never);
      assert.equal(html(snap(load(c.reverted))), html(snap(never)));
    });
  }
});
