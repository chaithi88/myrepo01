import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiClientError,
  DEFAULT_API_BASE,
  HOLD_API_AVAILABLE,
  RETAIN_API_AVAILABLE,
  getApiBaseUrl,
  holdDismissal,
  retainDismissal,
} from '../src/lib/api';
import { rolesToWorkspaces, SYNTHETIC_IDS, SYNTHETIC_ACTORS } from '../src/lib/actors';
import {
  dismissalCanHold,
  dismissalCanRetain,
  isHeldDismissal,
  isRetainedDismissal,
} from '../src/lib/eligibility';
import { studentDisplay } from '../src/lib/synthetic-roster';
import { newIdempotencyKey } from '../src/lib/idempotency';
import type { DismissalDto } from '../src/lib/types';
import { mintDemoToken } from '../src/lib/mintDemoToken';

function baseDismissal(overrides: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: 'd1',
    sessionId: 's1',
    schoolId: SYNTHETIC_IDS.schoolOak,
    studentId: SYNTHETIC_IDS.studentAlice,
    visitId: null,
    state: 'staging_acknowledged',
    releaseCommitId: null,
    version: 1,
    ...overrides,
  };
}

describe('teacher-web api client helpers', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('defaults API base to cloud-api port 4000', () => {
    assert.equal(DEFAULT_API_BASE, 'http://127.0.0.1:4000');
    assert.ok(getApiBaseUrl().includes('4000') || getApiBaseUrl().startsWith('http'));
  });

  it('hold and retain APIs are available (W1-012)', () => {
    assert.equal(HOLD_API_AVAILABLE, true);
    assert.equal(RETAIN_API_AVAILABLE, true);
  });

  it('holdDismissal POSTs with idempotency and body', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          dismissalId: 'd1',
          state: 'held',
          version: 2,
          disposition: 'held',
          reason: 'test hold',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const accessToken = 'eyJ.test.token';
    const auth = { actorId: 'a', schoolId: 's', accessToken };
    const result = await holdDismissal(
      auth,
      'd1',
      { expectedVersion: 1, reason: 'test hold' },
      'hold-key-1',
    );
    assert.equal(result.state, 'held');
    assert.equal(result.disposition, 'held');
    assert.ok(calls[0].url.includes('/v1/dismissals/d1/hold'));
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers['idempotency-key'], 'hold-key-1');
    assert.equal(headers.authorization, `Bearer ${accessToken}`);
    assert.notEqual(headers.authorization, 'Bearer a');
    assert.equal(headers['x-school-id'], 's');
    assert.equal(JSON.parse(String(calls[0].init?.body)).reason, 'test hold');
  });

  it('retainDismissal POSTs reason staff disposition — not collected', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          dismissalId: 'd1',
          state: 'dismissed_other_method',
          version: 3,
          disposition: 'retained',
          safeDisposition: 'office_supervised',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const auth = {
      actorId: SYNTHETIC_IDS.userOakTeacher,
      schoolId: SYNTHETIC_IDS.schoolOak,
      accessToken: 'eyJ.test.retain',
    };
    const result = await retainDismissal(
      auth,
      'd1',
      {
        expectedVersion: 2,
        reason: 'leftover supervised',
        responsibleStaffId: SYNTHETIC_IDS.userOakTeacher,
        safeDisposition: 'office_supervised',
      },
      'retain-key-1',
    );
    assert.equal(result.state, 'dismissed_other_method');
    assert.equal(result.disposition, 'retained');
    assert.notEqual(result.state, 'handed_over');
    assert.ok(calls[0].url.includes('/v1/dismissals/d1/retain'));
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.safeDisposition, 'office_supervised');
    assert.equal(body.responsibleStaffId, SYNTHETIC_IDS.userOakTeacher);
  });

  it('maps synthetic actors and workspaces', () => {
    assert.equal(SYNTHETIC_IDS.userOakTeacher, '33333333-3333-4333-8333-333333333302');
    assert.equal(SYNTHETIC_IDS.schoolOak, '22222222-2222-4222-8222-222222222201');
    assert.ok(SYNTHETIC_ACTORS.length >= 2);
    assert.deepEqual(rolesToWorkspaces(['classroom_staff']), ['classroom']);
    assert.deepEqual(rolesToWorkspaces(['pickup_staff']), ['pickup']);
    assert.deepEqual(rolesToWorkspaces(['classroom_staff', 'pickup_staff']), [
      'classroom',
      'pickup',
    ]);
  });

  it('resolves synthetic student display names', () => {
    const alice = studentDisplay(SYNTHETIC_IDS.studentAlice);
    assert.equal(alice.displayName, 'Alice Synthetic');
    assert.equal(alice.synthetic, true);
  });

  it('builds unique idempotency keys', () => {
    const a = newIdempotencyKey('ack');
    const b = newIdempotencyKey('ack');
    assert.ok(a.startsWith('ack-'));
    assert.notEqual(a, b);
  });

  it('ApiClientError carries code and conflict helper', () => {
    const err = new ApiClientError(403, { code: 'CROSS_SCHOOL_DENIED', message: 'nope' });
    assert.equal(err.status, 403);
    assert.equal(err.code, 'CROSS_SCHOOL_DENIED');
    const conflict = new ApiClientError(409, { code: 'VERSION_CONFLICT', message: 'stale' });
    assert.equal(conflict.isConflict, true);
  });

  it('eligibility: holdable/retainable; retain never collected', () => {
    assert.equal(dismissalCanHold(baseDismissal({ state: 'staging_requested' })).ok, true);
    assert.equal(dismissalCanHold(baseDismissal({ state: 'held' })).ok, false);
    assert.equal(dismissalCanHold(baseDismissal({ state: 'handed_over' })).ok, false);
    assert.equal(dismissalCanRetain(baseDismissal({ state: 'held' })).ok, true);
    assert.equal(dismissalCanRetain(baseDismissal({ state: 'handed_over' })).ok, false);
    assert.match(
      dismissalCanRetain(baseDismissal({ state: 'handed_over' })).reason ?? '',
      /cannot mark collected/i,
    );
    assert.equal(isHeldDismissal(baseDismissal({ state: 'held' })), true);
    assert.equal(
      isRetainedDismissal(
        baseDismissal({ state: 'dismissed_other_method', disposition: 'retained' }),
      ),
      true,
    );
    assert.equal(isRetainedDismissal(baseDismissal({ state: 'handed_over' })), false);
  });

  it('mintDemoToken produces three-segment HS256 JWT with syn claim', async () => {
    const token = await mintDemoToken(SYNTHETIC_IDS.userOakTeacher);
    const parts = token.split('.');
    assert.equal(parts.length, 3);
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    assert.equal(payload.sub, SYNTHETIC_IDS.userOakTeacher);
    assert.equal(payload.aud, 'rideguard-local');
    assert.equal(payload.syn, true);
    assert.ok(payload.exp > payload.iat);
  });

  it('apiRequest never sends raw actorId as Bearer', async () => {
    const calls: Array<{ init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init?: RequestInit) => {
      calls.push({ init });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const { apiRequest } = await import('../src/lib/api');
    await apiRequest('/v1/me', {
      auth: { actorId: 'raw-user-id', schoolId: 's', accessToken: 'signed.jwt.here' },
    });
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers.authorization, 'Bearer signed.jwt.here');
    assert.notEqual(headers.authorization, 'Bearer raw-user-id');
  });
});
