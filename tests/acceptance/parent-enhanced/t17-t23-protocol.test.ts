/**
 * T17–T23 Parent Enhanced protocol acceptance (TASK-P2-008).
 * Synthetic only. Exercised against real local cloud-api via Fastify inject.
 * INV-02 consume-once; INV-04 Enhanced verification; INV-11 revoke races; INV-12 durable outcome.
 * Stage: simulated. G1 not claimed. M2 Enhanced not claimed complete.
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import {
  IDS,
  closeHarness,
  commitConsumption,
  insertDelegationWithPresentation,
  openHarness,
  prepareEnhancedVisitBinding,
  reserveRelease,
  restoreJordanSeedWindow,
  revokeDelegation,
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

describe('T17 wrong-school QR (SIMULATED)', () => {
  it('Oak grant validated under Pine school scope → WRONG_SCOPE; not consumed', async () => {
    const delId = 'eeee0001-0001-4001-8001-000000000017';
    const token = 'synth-qr-t17-wrong-school';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0001-0001-4001-8001-000000000117',
      opaqueToken: token,
      studentId: IDS.studentRiley,
    });

    const pine = await validateQr(h.app, {
      opaqueToken: token,
      actorId: IDS.userPineRcc,
      schoolId: IDS.schoolPine,
      visitId: IDS.visitOakEnhanced,
      idem: 't17-pine-validate',
    });
    assert.equal(pine.statusCode, 200, pine.body);
    assert.equal(pine.json().valid, false);
    assert.equal(pine.json().reasonCode, 'WRONG_SCOPE');
    assert.equal(pine.json().consumed, false);

    const row = await h.db.get<{ state: string; consumption_release_commit_id: string | null }>(
      `SELECT state, consumption_release_commit_id FROM delegation WHERE id = ?`,
      [delId],
    );
    assert.equal(row?.state, 'active');
    assert.equal(row?.consumption_release_commit_id, null);
  });
});

describe('T18 wrong date/window (SIMULATED — claim mint oracle)', () => {
  it('wrong-window grant cannot mint presentation (claim path)', async () => {
    // P2-021e: wrong-window = now BEFORE window_start (grant stays active).
    // Past window_end is lazy-expired → outcome `expired` (P2-020a) — not this oracle.
    // Pre-P2-020a fixture used a past window and incorrectly expected wrong-window.
    const futureStart = '2099-06-01T15:00:00.000Z';
    const futureEnd = '2099-06-01T16:00:00.000Z';
    await h.db.run(
      `UPDATE delegation SET window_start = ?, window_end = ?, state = 'active',
        consumption_release_commit_id = NULL WHERE id = ?`,
      [futureStart, futureEnd, IDS.delegationJordanActive],
    );
    // Keep claim link alive so claim.expires_at does not itself yield `expired`.
    await h.db.run(
      `UPDATE delegation_claim SET access_approved_at = NULL, expires_at = ? WHERE id = ?`,
      ['2099-12-31T23:59:59.000Z', IDS.claimJordanLive],
    );

    const approve = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
    });
    assert.equal(approve.statusCode, 200, approve.body);
    assert.equal(approve.json().outcome, 'wrong-window');

    const mint = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(mint.statusCode, 200, mint.body);
    const body = mint.json() as { outcome: string; presentation: unknown };
    assert.equal(body.outcome, 'wrong-window');
    assert.equal(body.presentation, null);

    // Restore relative window for later describes (P2-015 claim TTL style)
    await restoreJordanSeedWindow(h);
  });
});

describe('T19 expired rotating presentation (SIMULATED)', () => {
  it('expired presentation → QR_EXPIRED; grant not consumed', async () => {
    const delId = 'eeee0001-0001-4001-8001-000000000019';
    const token = 'synth-qr-t19-expired';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0001-0001-4001-8001-000000000119',
      opaqueToken: token,
      studentId: IDS.studentRiley,
      expiresAt: '2020-01-01T00:00:00.000Z',
    });

    // P2-108f (QA fixture fix, assertions unchanged): since P2-112b (contract P2-097q "Binding before expiry and grant
    // state") a pass presented at a visit that does not carry its student is neutral WRONG_SCOPE before QR_EXPIRED /
    // GRANT_REVOKED. The default seeded visit is Jordan-only, so present this Riley pass on a Riley visit.
    const visitId = await prepareEnhancedVisitBinding(h, { studentId: IDS.studentRiley });
    const v = await validateQr(h.app, {
      opaqueToken: token,
      visitId,
      idem: 't19-expired',
    });
    assert.equal(v.statusCode, 200, v.body);
    assert.equal(v.json().valid, false);
    assert.equal(v.json().reasonCode, 'QR_EXPIRED');
    assert.equal(v.json().consumed, false);
  });
});

describe('T20 screenshot reuse after rotate (SIMULATED)', () => {
  it('renew invalidates prior opaque; old screenshot token fails validate', async () => {
    await restoreJordanSeedWindow(h);

    const approve = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
    });
    assert.equal(approve.statusCode, 200, approve.body);

    const mint = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(mint.statusCode, 200, mint.body);
    const first = (mint.json() as { presentation: { opaqueToken: string } }).presentation;
    assert.ok(first?.opaqueToken);

    const renew = await h.app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations/renew`,
      headers: { 'content-type': 'application/json' },
      payload: { previousOpaque: first.opaqueToken },
    });
    assert.equal(renew.statusCode, 200, renew.body);
    const second = (renew.json() as { presentation: { opaqueToken: string } }).presentation;
    assert.ok(second?.opaqueToken);
    assert.notEqual(second.opaqueToken, first.opaqueToken);

    const oldShot = await validateQr(h.app, {
      opaqueToken: first.opaqueToken,
      idem: 't20-old-screenshot',
    });
    assert.equal(oldShot.statusCode, 200, oldShot.body);
    assert.equal(oldShot.json().valid, false);

    const fresh = await validateQr(h.app, {
      opaqueToken: second.opaqueToken,
      idem: 't20-fresh',
    });
    assert.equal(fresh.statusCode, 200, fresh.body);
    assert.equal(fresh.json().valid, true);
    assert.equal(fresh.json().consumed, false);
  });
});

describe('T21 concurrent / second consume denied (INV-02)', () => {
  it('second commit on same grant denied after first consumption', async () => {
    const delId = 'eeee0001-0001-4001-8001-000000000021';
    const token = 'synth-qr-t21-consume-once';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0001-0001-4001-8001-000000000121',
      opaqueToken: token,
      studentId: IDS.studentRiley,
    });

    // P2-088q: was a guardian (c1) party row, which under the approved NF-1 fix no longer unlocks the
    // delegation route (docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md §2 invariant 2,
    // §9 NF-1, D4(a)). The recorded party is now the delegate itself (c2, as after QR validate).
    // Second reserve on the same (session, student, visit) after commit: §6 "already committed" and
    // §2 invariant 3 -> 409 ALREADY_CONSUMED (INV-02 unchanged).
    const visitId = await prepareEnhancedVisitBinding(h, {
      studentId: IDS.studentRiley,
      delegationId: delId,
    });

    const r1 = await reserveRelease(h.app, {
      delegationId: delId,
      studentId: IDS.studentRiley,
      visitId,
      idem: 't21-res-1',
    });
    assert.equal(r1.statusCode, 200, r1.body);
    const c1 = await commitConsumption(h.app, {
      delegationId: delId,
      reservationId: r1.json().reservationId,
      idem: 't21-res-1',
    });
    assert.equal(c1.statusCode, 200, c1.body);
    assert.ok(c1.json().releaseCommitId);
    assert.equal(c1.json().delegationState, 'consumed');

    const r2 = await reserveRelease(h.app, {
      delegationId: delId,
      studentId: IDS.studentRiley,
      visitId,
      idem: 't21-res-2',
    });
    // Second reserve on the consumed grant: AMB-1 decided by Architect P2-088c (evidence/handoffs/
    // TASK-P2-088c.md, ba2c85f): 409 VISIT_MISMATCH (visit binding/recorded party runs before the grant decision).
    assert.equal(r2.statusCode, 409, r2.body);
    assert.equal(r2.json().code, 'VISIT_MISMATCH', r2.body);
    // §7 "Double commit": a different Idempotency-Key on a committed reservation -> 409 ALREADY_CONSUMED.
    const c2 = await commitConsumption(h.app, {
      delegationId: delId,
      reservationId: r1.json().reservationId,
      idem: 't21-commit-2-newkey',
    });
    assert.equal(c2.statusCode, 409, c2.body);
    assert.equal(c2.json().code, 'ALREADY_CONSUMED');
    const row = await h.db.get<{ state: string }>('SELECT state FROM delegation WHERE id = ?', [delId]);
    assert.equal(row?.state, 'consumed');
  });
});

describe('T22 revoke-before-commit (INV-11)', () => {
  it('revoke wins before commit → GRANT_REVOKED; no releaseCommitId', async () => {
    const delId = 'eeee0001-0001-4001-8001-000000000022';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0001-0001-4001-8001-000000000122',
      opaqueToken: 'synth-qr-t22-revoke-first',
      studentId: IDS.studentRiley,
    });

    const visitId = await prepareEnhancedVisitBinding(h, {
      studentId: IDS.studentRiley,
      delegationId: delId,
    });

    const r = await reserveRelease(h.app, {
      delegationId: delId,
      studentId: IDS.studentRiley,
      visitId,
      idem: 't22-res',
    });
    assert.equal(r.statusCode, 200, r.body);

    const rev = await revokeDelegation(h.app, {
      delegationId: delId,
      idem: 't22-rev',
    });
    assert.equal(rev.statusCode, 200, rev.body);

    const c = await commitConsumption(h.app, {
      delegationId: delId,
      reservationId: r.json().reservationId,
      idem: 't22-res',
    });
    assert.ok(c.statusCode >= 400, c.body);
    assert.equal(c.json().code, 'GRANT_REVOKED');
  });
});

describe('T23 commit-before-revoke (INV-11)', () => {
  it('revoke after commit → already_committed + staffAlertRecommended', async () => {
    const delId = 'eeee0001-0001-4001-8001-000000000023';
    await insertDelegationWithPresentation(h, {
      delegationId: delId,
      presentationId: 'eeee0001-0001-4001-8001-000000000123',
      opaqueToken: 'synth-qr-t23-commit-first',
      studentId: IDS.studentRiley,
    });

    const visitId = await prepareEnhancedVisitBinding(h, {
      studentId: IDS.studentRiley,
      delegationId: delId,
    });

    const r = await reserveRelease(h.app, {
      delegationId: delId,
      studentId: IDS.studentRiley,
      visitId,
      idem: 't23-res',
    });
    assert.equal(r.statusCode, 200, r.body);
    const c = await commitConsumption(h.app, {
      delegationId: delId,
      reservationId: r.json().reservationId,
      idem: 't23-res',
    });
    assert.equal(c.statusCode, 200, c.body);
    assert.ok(c.json().releaseCommitId);

    const rev = await revokeDelegation(h.app, {
      delegationId: delId,
      idem: 't23-rev',
      expectedVersion: 2,
      reason: 'too late after commit',
    });
    assert.equal(rev.statusCode, 200, rev.body);
    assert.equal(rev.json().revocationStatus, 'already_committed');
    assert.equal(rev.json().staffAlertRecommended, true);
  });
});
