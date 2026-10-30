/**
 * P2-007 priority negatives folded into P2-008 QA harness.
 * Cross-family, revoked grant, forwarded QR ≠ identity, screenshot-after-expiry /
 * presentation rotate, wrong-school — against real cloud-api inject.
 * AB-PD mapping: see docs/acceptance/T17-T30-catalog.md + traceability.md
 * Synthetic only. G1 not claimed. M2 Enhanced not claimed complete.
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import {
  IDS,
  SEED_SCHOOL_DATE,
  closeHarness,
  insertDelegationWithPresentation,
  inject,
  openHarness,
  prepareEnhancedVisitBinding,
  restoreJordanSeedWindow,
  validateQr,
  type Harness,
} from './helpers.ts';

let h: Harness;

before(async () => {
  h = await openHarness();
});

after(async () => {
  await closeHarness(h);
});

describe('AB-PD / P2-007 priority: cross-family (AB-PD-01)', () => {
  it('Pine guardian cannot read Oak Parent Today (CROSS_SCHOOL_DENIED)', async () => {
    const cross = await inject(h.app, 'GET', `/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, {
      actorId: IDS.userPineGuardian,
      schoolId: IDS.schoolOak,
    });
    assert.equal(cross.statusCode, 403);
    assert.equal(cross.json().code, 'CROSS_SCHOOL_DENIED');
  });

  it('Avery relationships exclude unlinked Alice / Carol (sibling + cross-family isolation)', async () => {
    const res = await inject(h.app, 'GET', '/v1/relationships', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
    });
    assert.equal(res.statusCode, 200, res.body);
    const ids = (res.json().relationships as Array<{ studentId: string }>).map((r) => r.studentId);
    assert.ok(ids.includes(IDS.studentJordan));
    assert.ok(ids.includes(IDS.studentRiley));
    assert.ok(!ids.includes(IDS.studentAlice));
    assert.ok(!ids.includes(IDS.studentCarol));
  });
});

describe('AB-PD / P2-007 priority: revoked grant (AB-PD-07)', () => {
  it('revoked grant → validate GRANT_REVOKED; no presentation mint', async () => {
    const delId = 'eeee0002-0002-4002-8002-000000000007';
    const token = 'synth-qr-abpd07-revoked';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0002-0002-4002-8002-000000000107',
      opaqueToken: token,
      studentId: IDS.studentRiley,
      state: 'revoked',
    });

    // P2-108f (QA fixture fix, assertions unchanged): since P2-112b (contract P2-097q "Binding before expiry and grant
    // state") a pass presented at a visit that does not carry its student is neutral WRONG_SCOPE before QR_EXPIRED /
    // GRANT_REVOKED. The default seeded visit is Jordan-only, so present this Riley pass on a Riley visit.
    const visitId = await prepareEnhancedVisitBinding(h, { studentId: IDS.studentRiley });
    const v = await validateQr(h.app, { opaqueToken: token, visitId, idem: 'abpd07-validate' });
    assert.equal(v.statusCode, 200, v.body);
    assert.equal(v.json().valid, false);
    assert.equal(v.json().reasonCode, 'GRANT_REVOKED');
  });
});

describe('AB-PD / P2-007 priority: wrong-school (AB-PD-03 / T17)', () => {
  it('Oak opaque under Pine header → WRONG_SCOPE', async () => {
    const delId = 'eeee0002-0002-4002-8002-000000000003';
    const token = 'synth-qr-abpd03-wrong-school';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0002-0002-4002-8002-000000000103',
      opaqueToken: token,
      studentId: IDS.studentRiley,
    });

    const v = await validateQr(h.app, {
      opaqueToken: token,
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
      idem: 'abpd03-validate',
    });
    assert.equal(v.statusCode, 200, v.body);
    assert.equal(v.json().valid, false);
    assert.equal(v.json().reasonCode, 'WRONG_SCOPE');
  });
});

describe('AB-PD / P2-007 priority: forwarded QR ≠ identity (AB-PD-10)', () => {
  it('validate success payload has no driver identity fields (QR ≠ identity)', async () => {
    const delId = 'eeee0002-0002-4002-8002-000000000010';
    const token = 'synth-qr-abpd10-forwarded';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0002-0002-4002-8002-000000000110',
      opaqueToken: token,
      studentId: IDS.studentRiley,
    });
    // P2-108e (QA fixture fix, assertions unchanged): since P2-111 (NF-17) a pass only validates on a visit that
    // carries its student. The default seeded visit is Jordan-only, so validate this Riley pass on a Riley visit.
    const visitId = await prepareEnhancedVisitBinding(h, { studentId: IDS.studentRiley });

    const v = await validateQr(h.app, { opaqueToken: token, visitId, idem: 'abpd10-validate' });
    assert.equal(v.statusCode, 200, v.body);
    assert.equal(v.json().valid, true);
    const body = v.json() as Record<string, unknown>;
    assert.equal('driverPersonId' in body, false);
    assert.equal('driverVerified' in body, false);
    assert.equal('identityVerified' in body, false);
    assert.equal('driverIdentity' in body, false);
    // Validation is not consumption (INV-02 / INV-04)
    assert.equal(body.consumed, false);
    assert.match(String(body.message ?? ''), /not consumed/i);
  });
});

describe('AB-PD / P2-007 priority: screenshot-after-expiry / rotate (AB-PD-06 / T19–T20)', () => {
  it('expired presentation fails; renew rotates prior opaque', async () => {
    const delId = 'eeee0002-0002-4002-8002-000000000006';
    const token = 'synth-qr-abpd06-expired';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0002-0002-4002-8002-000000000106',
      opaqueToken: token,
      studentId: IDS.studentRiley,
      expiresAt: '2019-06-01T00:00:00.000Z',
    });
    // P2-108f (QA fixture fix, assertions unchanged): since P2-112b (contract P2-097q "Binding before expiry and grant
    // state") a pass presented at a visit that does not carry its student is neutral WRONG_SCOPE before QR_EXPIRED /
    // GRANT_REVOKED. The default seeded visit is Jordan-only, so present this Riley pass on a Riley visit.
    const visitId = await prepareEnhancedVisitBinding(h, { studentId: IDS.studentRiley });
    const expired = await validateQr(h.app, { opaqueToken: token, visitId, idem: 'abpd06-expired' });
    assert.equal(expired.json().valid, false);
    assert.equal(expired.json().reasonCode, 'QR_EXPIRED');

    // Rotate path covered on seed claim (same as T20) — assert mint then renew differs
    await restoreJordanSeedWindow(h);
    await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
    });
    const mint = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(mint.statusCode, 200, mint.body);
    const first = (mint.json() as { presentation: { opaqueToken: string } | null }).presentation;
    assert.ok(first);
    const renew = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations/renew`,
      headers: { 'content-type': 'application/json' },
      payload: { previousOpaque: first!.opaqueToken },
    });
    assert.equal(renew.statusCode, 200, renew.body);
    const second = (renew.json() as { presentation: { opaqueToken: string } }).presentation;
    assert.notEqual(second.opaqueToken, first!.opaqueToken);
  });
});

describe('Happy path: validate → reserve → commit + approve-before-mint (P2-004/010/012/013)', () => {
  it('pickup_staff validate leaves grant active; reserve→commit yields durable releaseCommitId', async () => {
    const delId = 'eeee0002-0002-4002-8002-000000000099';
    const token = 'synth-qr-happy-validate-commit';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0002-0002-4002-8002-000000000199',
      opaqueToken: token,
      studentId: IDS.studentRiley,
    });

    // P2-062b: Riley needs a visit_student link; QR validate then writes visit_party (c2).
    // Do not use seed visitOakEnhanced (Jordan-only visit_student).
    const visitId = await prepareEnhancedVisitBinding(h, { studentId: IDS.studentRiley });

    const v1 = await validateQr(h.app, { opaqueToken: token, visitId, idem: 'happy-val-1' });
    assert.equal(v1.json().valid, true);
    assert.equal(v1.json().consumed, false);
    const v2 = await validateQr(h.app, { opaqueToken: token, visitId, idem: 'happy-val-2' });
    assert.equal(v2.json().valid, true);
    assert.equal(v2.json().consumed, false);

    const r = await inject(h.app, 'POST', `/v1/delegations/${delId}/reserve-release`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'happy-res',
      body: {
        studentId: IDS.studentRiley,
        sessionId: IDS.sessionOakEnhanced,
        visitId,
        authorizationRevision: 1,
        edgeEpoch: 1,
      },
    });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().releaseCommitId, null);

    const c = await inject(h.app, 'POST', `/v1/delegations/${delId}/commit-consumption`, {
      actorId: IDS.userOakRcc,
      schoolId: IDS.schoolOak,
      idem: 'happy-res',
      body: { reservationId: r.json().reservationId },
    });
    assert.equal(c.statusCode, 200, c.body);
    assert.ok(c.json().releaseCommitId);
    assert.equal(c.json().delegationState, 'consumed');
  });

  it('mint without approve-access → ACCESS_NOT_APPROVED (P2-012/013)', async () => {
    // Reset seed claim approve flag + relative window (P2-015 TTL style).
    await restoreJordanSeedWindow(h);

    const mint = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(mint.statusCode, 403, mint.body);
    assert.equal(mint.json().code, 'ACCESS_NOT_APPROVED');
  });
});
