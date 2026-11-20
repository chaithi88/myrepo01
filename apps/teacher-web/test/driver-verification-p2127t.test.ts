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
  RESERVE_REVISION_UNKNOWN_COPY,
  buildDriverVerificationRequest,
  knownAuthorizationRevision,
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

  it('P2-120f: authorizationRevision ABSENT when unknown — not null, not 1, not in JSON', () => {
    for (const rev of [null, undefined, 0, -1, 1.5, Number.NaN, 2147483648, '2']) {
      const r = buildDriverVerificationRequest(validResult({ authorizationRevision: rev as unknown as number | null }));
      assert.ok(r.ok);
      assert.equal(Object.prototype.hasOwnProperty.call(r.body, 'authorizationRevision'), false, `rev ${String(rev)}`);
      assert.notEqual(r.body.authorizationRevision, 1);
      assert.notEqual(r.body.authorizationRevision as unknown, null);
      assert.doesNotMatch(JSON.stringify(r.body), /authorizationRevision/);
    }
  });

  it('P2-120f: authorizationRevision sent as-is when known (incl. 1 and int32 max)', () => {
    for (const rev of [1, 2, 7, 2147483647]) {
      const r = buildDriverVerificationRequest(validResult({ authorizationRevision: rev }));
      assert.ok(r.ok);
      assert.equal(r.body.authorizationRevision, rev);
      assert.equal(JSON.parse(JSON.stringify(r.body)).authorizationRevision, rev);
    }
  });

  it('knownAuthorizationRevision: value or undefined, never a default', () => {
    assert.equal(knownAuthorizationRevision(validResult({ authorizationRevision: 4 })), 4);
    assert.equal(knownAuthorizationRevision(validResult({ authorizationRevision: null })), undefined);
    assert.equal(knownAuthorizationRevision(null), undefined);
    assert.equal(knownAuthorizationRevision(undefined), undefined);
    assert.match(RESERVE_REVISION_UNKNOWN_COPY, /Nothing recorded/);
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
  it('P2-120f: no defaulted authorizationRevision anywhere in the panel (no `?? 1`, no null)', () => {
    const panel = readFileSync(join(SRC, 'components', 'EnhancedVerifierPanel.tsx'), 'utf8');
    // display line `{validateResult.authorizationRevision ?? '—'}` is UI text, not a request value
    assert.doesNotMatch(panel, /authorizationRevision\s*\?\?\s*(\d|null)/);
    assert.doesNotMatch(panel, /authorizationRevision:\s*(null|1\b)/);
    assert.match(panel, /knownAuthorizationRevision\(validateResult\)/);
  });
});
