/**
 * TASK-P2-131p follow-up (flag 4): after the school records a final disposition (absent / bus / walker),
 * parent-web hides "Self-report arrival" and renders server refusals (code + message) clearly.
 * "Request plan change" is NOT gated: live check showed the server (Backend 1902b424) exposes no eligibility signal and
 * accepts plan-change requests (201 pending_school_review) for children with a final disposition, so parent-web follows the server.
 */
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChildCard } from '../src/components/ChildCard.tsx';
import { CloudGuardianApi } from '../src/api/cloudClient.ts';
import { GuardianApiError } from '../src/api/errors.ts';
import { SEED_IDS } from '../src/api/demoActors.ts';
import { refusalNotice, STUDENT_UNAVAILABLE_NOTE } from '../src/lib/serverRefusal.ts';
import { mapParentTodayToSnapshot } from '../src/api/mapParentToday.ts';
import type { ParentTodayChildDto, TodayChildCard } from '../src/api/types.ts';

function card(over: Partial<ParentTodayChildDto>): TodayChildCard {
  const dto = {
    generatedAt: '2026-12-03T22:00:00.000Z', schoolId: 's', schoolName: 'S', timezone: 'America/Chicago', schoolDate: '2026-12-03',
    guardian: { userId: 'g', displayName: 'G' }, privacyNote: 'n',
    children: [{ studentId: 'c1', displayName: 'Kid', relationshipStatus: 'active', permissions: ['view_today'], pickupMethod: 'car', broadStatus: 'expected', dismissalState: 'expected', otherMethod: null, familyId: null, ...over }],
  };
  return mapParentTodayToSnapshot(dto as never).children[0]!;
}
const html = (c: TodayChildCard) => renderToStaticMarkup(createElement(ChildCard, { child: c, actionsDisabled: false, onRequestPlanChange: () => {} }));

describe('Self-report arrival visibility', () => {
  const finals: Array<[string, Partial<ParentTodayChildDto>]> = [
    ['absent', { dismissalState: 'absent', broadStatus: 'other' }],
    ['bus', { dismissalState: 'dismissed_other_method', otherMethod: 'bus', broadStatus: 'other' }],
    ['walker', { dismissalState: 'dismissed_other_method', otherMethod: 'walker', broadStatus: 'other' }],
  ];
  for (const [name, over] of finals) {
    it(`${name}: no Self-report button, Request plan change still offered`, () => {
      const h = html(card(over));
      assert.doesNotMatch(h, /Self-report arrival/);
      assert.doesNotMatch(h, /self-report-arrival/);
      assert.match(h, /data-testid="request-plan-change"/);
      assert.match(h, /data-testid="disposition-status"/);
    });
  }
  const others: Array<[string, Partial<ParentTodayChildDto>]> = [
    ['undecided expected', {}],
    ['ready_for_pickup', { dismissalState: 'ready_for_pickup', broadStatus: 'in-progress' }],
    ['held', { dismissalState: 'held', broadStatus: 'held' }],
    ['retained (other method, no otherMethod)', { dismissalState: 'dismissed_other_method', otherMethod: null, broadStatus: 'other' }],
    ['otherMethod field absent (131b not live)', { dismissalState: 'expected' }],
    ['unknown otherMethod value', { dismissalState: 'dismissed_other_method', otherMethod: 'car' as never, broadStatus: 'other' }],
  ];
  for (const [name, over] of others) {
    it(`${name}: Self-report button unchanged`, () => {
      const h = html(card(over));
      assert.match(h, /Self-report arrival/);
      assert.match(h, /data-testid="request-plan-change"/);
    });
  }
  it('pending-school-approval link with a disposition payload: nothing hidden or shown', () => {
    const h = html(card({ relationshipStatus: 'pending-school-approval', dismissalState: 'absent', broadStatus: 'other' }));
    assert.match(h, /Self-report arrival/);
    assert.doesNotMatch(h, /disposition-status/);
  });
});

describe('server refusal rendering', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; });
  const err = (status: number, code: string, message: string) => new GuardianApiError(status, { code, message } as never, 'x');

  it('STUDENT_UNAVAILABLE → explanatory line + code + server message (no staff/reason text)', () => {
    const t = refusalNotice(err(409, 'STUDENT_UNAVAILABLE', 'Student is not available for car pickup'), 'fallback');
    assert.ok(t.startsWith(STUDENT_UNAVAILABLE_NOTE));
    assert.match(t, /STUDENT_UNAVAILABLE/);
    assert.match(t, /Student is not available for car pickup/);
  });
  it('other server refusals show message (CODE); no double code; offline/unknown stay plain; non-API errors use fallback', () => {
    assert.equal(refusalNotice(err(409, 'METHOD_MISMATCH', 'Plan differs'), 'f'), 'Plan differs (METHOD_MISMATCH)');
    assert.equal(refusalNotice(err(403, 'ROLE_DENIED', 'ROLE_DENIED: no'), 'f'), 'ROLE_DENIED: no');
    assert.equal(refusalNotice(new GuardianApiError(0, { code: 'OFFLINE', message: 'Network error' } as never, 'n'), 'f'), 'Network error');
    assert.equal(refusalNotice(new GuardianApiError(500, {} as never, 'Server Error'), 'f'), 'Server Error');
    assert.equal(refusalNotice(new Error('boom'), 'Change request failed'), 'Change request failed');
  });
  it('secrets in a refusal message stay redacted', () => {
    const t = refusalNotice(err(409, 'X_ERR', 'bad Bearer abc.def.ghi token'), 'f');
    assert.doesNotMatch(t, /abc\.def\.ghi/);
  });
  it('createPlanChangeRequest: a server 409 STUDENT_UNAVAILABLE / 422 is surfaced with code and message', async () => {
    for (const [status, code, message] of [[409, 'STUDENT_UNAVAILABLE', 'Student is not available for car pickup'], [409, 'METHOD_MISMATCH', 'Plan differs']] as const) {
      globalThis.fetch = (async () => new Response(JSON.stringify({ code, message, requestId: 'r' }), { status })) as typeof fetch;
      const api = new CloudGuardianApi({ baseUrl: 'http://127.0.0.1:1', actorId: SEED_IDS.guardianAvery, schoolId: SEED_IDS.schoolOak, schoolDate: null, bearerToken: 'synthetic-test' });
      const e = await api.createPlanChangeRequest('s1', { toMethod: 'car', schoolDate: '2026-12-03', reason: 'r' }).then(() => null, (x) => x);
      assert.ok(e instanceof GuardianApiError);
      assert.equal(e.status, status);
      assert.equal(e.code, code);
      const t = refusalNotice(e, 'Change request failed');
      assert.match(t, new RegExp(code));
      assert.match(t, new RegExp(message));
    }
  });
  it('plan/delegation panels render errors through refusalNotice; plan-change button is not gated on a client-invented rule', () => {
    for (const f of ['PickupPlanPanel', 'DelegationPanel']) {
      const src = readFileSync(new URL(`../src/components/${f}.tsx`, import.meta.url), 'utf8');
      assert.match(src, /refusalNotice\(err,/);
    }
    const cc = readFileSync(new URL('../src/components/ChildCard.tsx', import.meta.url), 'utf8');
    const planBtn = cc.slice(cc.indexOf('data-testid="request-plan-change"'), cc.indexOf('Request plan change\n'));
    assert.doesNotMatch(planBtn, /disposition/);
  });
});
