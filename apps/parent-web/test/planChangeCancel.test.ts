import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { CloudGuardianApi } from '../src/api/cloudClient';
import { GuardianApiError } from '../src/api/errors';
import {
  cancelPlanChangeBody,
  guardianCanCancelPlanChange,
} from '../src/lib/planChangeCancel';

const actor = 'guardian-avery';

function row(
  partial: Partial<{ disposition: string; requestedByUserId: string; version: number }>,
) {
  return {
    disposition: 'pending_school_review',
    requestedByUserId: actor,
    version: 1,
    ...partial,
  };
}

describe('guardian cancel eligibility', () => {
  it('offers cancel only for the guardian own pending_school_review request', () => {
    assert.equal(guardianCanCancelPlanChange(row({}), actor), true);
    assert.equal(
      guardianCanCancelPlanChange(row({ requestedByUserId: 'other-guardian' }), actor),
      false,
    );
    for (const disposition of ['applied', 'approved', 'rejected', 'cancelled']) {
      assert.equal(guardianCanCancelPlanChange(row({ disposition }), actor), false, disposition);
    }
    assert.equal(guardianCanCancelPlanChange(row({ version: 0 }), actor), false);
    assert.equal(guardianCanCancelPlanChange(row({}), ''), false);
    assert.equal(guardianCanCancelPlanChange(row({}), '   '), false);
  });

  it('builds a cancel body with no pickup-plan fields', () => {
    const body = cancelPlanChangeBody({ expectedVersion: 4, reason: '  withdraw  ' });
    assert.deepEqual(body, { expectedVersion: 4, reason: 'withdraw' });
    assert.equal('method' in body, false);
    assert.equal('toMethod' in body, false);
    assert.equal('disposition' in body, false);
    assert.equal('plan' in body, false);
    assert.deepEqual(cancelPlanChangeBody({ expectedVersion: 2, reason: '   ' }), {
      expectedVersion: 2,
    });
  });
});

describe('CloudGuardianApi.cancelPlanChangeRequest', () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
  });

  it('posts to the cancel route and does not write plan fields locally', async () => {
    const livePlan = { planId: 'plan-1', method: 'car', version: 7 };
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body: unknown }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const headerObj: Record<string, string> = {};
      headers.forEach((value, key) => {
        headerObj[key] = value;
      });
      const raw = typeof init?.body === 'string' ? init.body : '';
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        headers: headerObj,
        body: raw ? JSON.parse(raw) : null,
      });
      return new Response(
        JSON.stringify({
          changeRequest: {
            changeRequestId: 'cr-9',
            disposition: 'cancelled',
            version: 5,
            requestedByUserId: actor,
          },
          plan: livePlan,
          policyNote: 'Pending change request was withdrawn. The live pickup method was not changed.',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const api = new CloudGuardianApi({
      baseUrl: 'http://127.0.0.1:4099',
      actorId: actor,
      schoolId: 'school-oak',
      bearerToken: 'synthetic-demo-bearer',
    });
    const result = await api.cancelPlanChangeRequest(
      'cr-9',
      { expectedVersion: 4, reason: 'withdraw' },
      { idempotencyKey: 'plan-cancel-test' },
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'POST');
    assert.equal(
      calls[0].url,
      'http://127.0.0.1:4099/v1/pickup-plan-change-requests/cr-9/cancel',
    );
    assert.equal(calls[0].headers['idempotency-key'], 'plan-cancel-test');
    assert.equal(calls[0].headers.authorization, 'Bearer synthetic-demo-bearer');
    assert.deepEqual(calls[0].body, { expectedVersion: 4, reason: 'withdraw' });
    assert.equal(Object.hasOwn(calls[0].body as object, 'method'), false);
    assert.equal(Object.hasOwn(calls[0].body as object, 'plan'), false);
    // Returned plan is the server payload; the client has no plan store to mutate.
    assert.equal(result.plan?.method, 'car');
    assert.equal(result.plan?.version, 7);
    assert.equal(livePlan.method, 'car');
    assert.equal(livePlan.version, 7);
    assert.equal(result.changeRequest.disposition, 'cancelled');
    assert.match(result.policyNote, /not changed/);
  });

  it('redacts bearer secrets in cancel errors', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          code: 'ALREADY_DECIDED',
          message: 'Bearer synthetic-demo-bearer rejected',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } },
      )) as typeof fetch;

    const api = new CloudGuardianApi({
      baseUrl: 'http://127.0.0.1:4099',
      actorId: actor,
      schoolId: 'school-oak',
      bearerToken: 'synthetic-demo-bearer',
    });
    await assert.rejects(
      () => api.cancelPlanChangeRequest('cr-9', { expectedVersion: 1 }),
      (err: unknown) => {
        assert.ok(err instanceof GuardianApiError);
        assert.equal(err.status, 409);
        assert.equal(err.message.includes('synthetic-demo-bearer'), false);
        assert.match(err.message, /redacted/i);
        return true;
      },
    );
  });
});
