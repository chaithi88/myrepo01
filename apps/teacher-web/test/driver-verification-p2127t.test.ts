/**
 * TASK-P2-127t: EnhancedVerifierPanel posted the placeholder driverPersonId
 * 'delegate-pat-synthetic'. Since Backend P2-123b (0c01df3d) recordDriverVerification
 * requires the recorded pickup person (guardian user id or actual delegation id;
 * openapi.yaml DriverVerificationRequest.driverPersonId), so the API returned 422
 * DRIVER_PERSON_MISMATCH and QA J2B.06 timed out waiting for "Driver verified".
 * Fix: send ValidateQrResult.delegationId (the QR-validated, recorded delegate grant);
 * fail closed when it is missing; show an honest error on 422/403 and always clear busy.
 * Synthetic only.
 */
import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApiClientError, recordDriverVerification, type QrValidateResponse } from '../src/lib/api';
import {
  DRIVER_PERSON_MISSING_COPY,
  buildDriverVerificationRequest,
  runDriverVerificationStep,
  type DriverVerificationBody,
} from '../src/lib/driverVerification';
import { SYNTHETIC_IDS } from '../src/lib/actors';

const DELEGATION = SYNTHETIC_IDS.delegationJordanActive;
const PLACEHOLDER = 'delegate-pat-synthetic';
const SRC = join(__dirname, '..', 'src');

function validResult(over: Partial<QrValidateResponse> = {}): QrValidateResponse {
  return {
    valid: true,
    reasonCode: null,
    message: 'ok',
    delegationId: DELEGATION,
    studentId: SYNTHETIC_IDS.studentJordan,
    state: 'active',
    authorizationRevision: 3,
    consumed: false,
    visitId: SYNTHETIC_IDS.visitOakEnhanced,
    sessionId: 'ses-synthetic',
    ...over,
  };
}

function recorder() {
  const events: Array<[string, unknown]> = [];
  const state = { busy: null as string | null, error: null as string | null, verified: false };
  return {
    events,
    state,
    ui: {
      setBusy: (b: string | null) => { events.push(['busy', b]); state.busy = b; },
      setError: (e: string | null) => { events.push(['error', e]); state.error = e; },
      setDriverVerified: (v: boolean) => { events.push(['verified', v]); state.verified = v; },
    },
  };
}

const apiError = (status: number, code: string, message: string) =>
  new ApiClientError(status, { code, message, requestId: 'req_synthetic_p2127t' });

describe('P2-127t buildDriverVerificationRequest (delegate party = recorded grant)', () => {
  it('driverPersonId is ValidateQrResult.delegationId, never the placeholder', () => {
    const r = buildDriverVerificationRequest(validResult());
    assert.ok(r.ok);
    assert.equal(r.body.driverPersonId, DELEGATION);
    assert.notEqual(r.body.driverPersonId, PLACEHOLDER);
    assert.equal(r.body.approvedMethod, 'staff_visual_id_check');
    assert.equal(r.body.authorizationRevision, 3, 'revision comes from the validate result');
  });

  it('omits authorizationRevision when validate carried none (never invents 1)', () => {
    for (const rev of [null, 0, -1, 1.5, Number.NaN, 2147483648]) {
      const r = buildDriverVerificationRequest(validResult({ authorizationRevision: rev as number | null }));
      assert.ok(r.ok);
      assert.equal('authorizationRevision' in r.body, false, `rev ${rev}`);
    }
  });

  it('fails closed (no request) when the recorded id is missing or the pass is invalid', () => {
    for (const v of [
      null,
      undefined,
      validResult({ delegationId: null }),
      validResult({ delegationId: '' }),
      validResult({ delegationId: '   ' }),
      validResult({ valid: false, reasonCode: 'GRANT_REVOKED' }),
    ]) {
      const r = buildDriverVerificationRequest(v);
      assert.equal(r.ok, false);
      if (!r.ok) {
        assert.equal(r.message, DRIVER_PERSON_MISSING_COPY);
        assert.match(r.message, /nothing recorded/i);
        assert.doesNotMatch(r.message, /verified$/);
      }
    }
  });
});

describe('P2-127t runDriverVerificationStep (no hang, honest errors)', () => {
  it('posts the recorded delegation id and marks verified only after success', async () => {
    const rec = recorder();
    const sent: DriverVerificationBody[] = [];
    const out = await runDriverVerificationStep(validResult(), async (b) => { sent.push(b); return { verificationId: 'ver-1' }; }, rec.ui);
    assert.equal(out, 'verified');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].driverPersonId, DELEGATION);
    assert.equal(rec.state.verified, true);
    assert.equal(rec.state.busy, null);
    assert.equal(rec.state.error, null);
    assert.deepEqual(rec.events.at(-1), ['busy', null], 'busy cleared last');
  });

  it('missing id: nothing posted, honest message, never busy', async () => {
    const rec = recorder();
    let posts = 0;
    const out = await runDriverVerificationStep(validResult({ delegationId: null }), async () => { posts++; }, rec.ui);
    assert.equal(out, 'missing');
    assert.equal(posts, 0);
    assert.equal(rec.state.error, DRIVER_PERSON_MISSING_COPY);
    assert.equal(rec.state.verified, false);
    assert.ok(!rec.events.some(([k, v]) => k === 'busy' && v !== null), 'never entered busy');
  });

  for (const [status, code, msg, re] of [
    [422, 'DRIVER_PERSON_MISMATCH', 'driverPersonId must match the recorded pickup person on this visit', /Driver not verified — not the recorded pickup person/],
    [403, 'AUTHORIZATION_INVALID', 'No committed release authorization for this dismissal and visit', /^Not authorized — No committed release authorization/],
    [403, 'ROLE_DENIED', 'Role not permitted', /^Role denied/],
  ] as const) {
    it(`${status} ${code}: visible error, busy cleared, not verified (no hang)`, async () => {
      const rec = recorder();
      const out = await runDriverVerificationStep(validResult(), async () => { throw apiError(status, code, msg); }, rec.ui);
      assert.equal(out, 'refused');
      assert.match(rec.state.error ?? '', re);
      assert.doesNotMatch(rec.state.error ?? '', /^Driver verified$/);
      assert.equal(rec.state.verified, false);
      assert.equal(rec.state.busy, null);
      assert.deepEqual(rec.events.at(-1), ['busy', null]);
    });
  }

  it('network / unknown error: visible error, busy cleared, not verified', async () => {
    const rec = recorder();
    const out = await runDriverVerificationStep(validResult(), async () => { throw new TypeError('fetch failed'); }, rec.ui);
    assert.equal(out, 'failed');
    assert.match(rec.state.error ?? '', /not verified, nothing recorded/);
    assert.equal(rec.state.verified, false);
    assert.equal(rec.state.busy, null);
  });
});

describe('P2-127t wire: recordDriverVerification body via fetch', () => {
  afterEach(() => mock.restoreAll());
  it('422 DRIVER_PERSON_MISMATCH from the API surfaces as an error; body carried the delegation id', async () => {
    let body: Record<string, unknown> = {};
    mock.method(globalThis, 'fetch', async (_u: string | URL | Request, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ code: 'DRIVER_PERSON_MISMATCH', message: 'driverPersonId must match the recorded pickup person on this visit', requestId: 'req_synth' }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      );
    });
    const auth = { actorId: SYNTHETIC_IDS.userOakVerifier, schoolId: SYNTHETIC_IDS.schoolOak, accessToken: 'eyJ.test.ver' };
    const rec = recorder();
    const out = await runDriverVerificationStep(
      validResult(),
      (b) => recordDriverVerification(auth, SYNTHETIC_IDS.visitOakEnhanced, b, 'ver-key'),
      rec.ui,
    );
    assert.equal(body.driverPersonId, DELEGATION);
    assert.equal(out, 'refused');
    assert.match(rec.state.error ?? '', /not the recorded pickup person/);
    assert.equal(rec.state.busy, null);
  });
});

describe('P2-127t product source has no placeholder', () => {
  it('EnhancedVerifierPanel uses runDriverVerificationStep and never the placeholder', () => {
    const panel = readFileSync(join(SRC, 'components', 'EnhancedVerifierPanel.tsx'), 'utf8');
    assert.ok(!panel.includes(PLACEHOLDER));
    assert.match(panel, /runDriverVerificationStep\(/);
    assert.doesNotMatch(panel, /driverPersonId:\s*['"]/);
  });
});
