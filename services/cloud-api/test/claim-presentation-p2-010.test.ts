/**
 * TASK-P2-010 / SEC-014 — Public claim resolve + presentation mint/renew.
 * Synthetic only. No G1. No live SMS.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { sha256 } from '../src/util/hash.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';

let db: DbClient;
let app: FastifyInstance;

function staffHeaders(actorId: string, schoolId: string, idem?: string) {
  return authHeaders(actorId, schoolId, idem);
}

before(async () => {
  db = await openCloudDb({
    filePath: null,
    seed: seedSyntheticFixture,
  });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-010 / SEC-014 claim resolve + mint/renew', () => {
  it('resolves synth-claim-jordan as eligible with presentation null; no PII in claim', async () => {
    const claim = IDS.claimTokenJordanLive;
    // Opaque claim may include a non-identifying fixture label; forbid student UUID / DOB-like / full name.
    assert.equal(claim.includes(IDS.studentJordan), false);
    assert.equal(/Quinn|DOB|\d{4}-\d{2}-\d{2}/i.test(claim), false);
    assert.match(claim, /^synth-claim-/);

    const res = await app.inject({
      method: 'GET',
      url: `/v1/claims/${encodeURIComponent(claim)}`,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.outcome, 'eligible');
    assert.equal(body.presentation, null);
    assert.equal(body.childLabel, null);
    assert.equal(body.accessApproved, false);
    assert.match(String(body.schoolName), /Oakridge/i);
    assert.equal(body.source, 'cloud');
    assert.ok(body.claimTokenFingerprint);
    assert.equal(String(body.claimTokenFingerprint).includes(claim), false);
  });

  it('approve-access reveals minimized childLabel only', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accessApproved, true);
    assert.ok(body.childLabel);
    assert.match(String(body.childLabel), /^Jordan /);
    assert.equal(String(body.childLabel).includes('Quinn'), false);
    assert.equal(body.presentation, null);
  });

  it('mints presentation (mockMint:false); renew invalidates prior; validate old fails', async () => {
    const claim = IDS.claimTokenJordanLive;

    // P2-012: mint requires prior approve-access (may already be set by earlier test).
    const approve = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(claim)}/approve-access`,
    });
    assert.equal(approve.statusCode, 200, approve.body);
    assert.equal(approve.json().accessApproved, true);

    const mint = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(claim)}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(mint.statusCode, 200, mint.body);
    const minted = mint.json() as {
      outcome: string;
      presentation: {
        opaqueToken: string;
        mockMint: boolean;
        keyVersion: number;
        expiresAt: string;
      } | null;
    };
    assert.equal(minted.outcome, 'eligible');
    assert.ok(minted.presentation);
    assert.equal(minted.presentation!.mockMint, false);
    assert.ok(minted.presentation!.opaqueToken);
    assert.ok(minted.presentation!.keyVersion >= 2);
    const firstOpaque = minted.presentation!.opaqueToken;

    const validateOk = await app.inject({
      method: 'POST',
      url: '/v1/qr-presentations/validate',
      headers: staffHeaders(IDS.userOakVerifier, IDS.schoolOak, `val-ok-${Date.now()}`),
      payload: { opaqueToken: firstOpaque, visitId: IDS.visitOakEnhanced },
    });
    assert.equal(validateOk.statusCode, 200, validateOk.body);
    assert.equal(validateOk.json().valid, true);

    const renew = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(claim)}/presentations/renew`,
      headers: { 'content-type': 'application/json' },
      payload: { previousOpaque: firstOpaque },
    });
    assert.equal(renew.statusCode, 200, renew.body);
    const renewed = renew.json() as {
      presentation: { opaqueToken: string; keyVersion: number; mockMint: boolean };
    };
    assert.ok(renewed.presentation);
    assert.notEqual(renewed.presentation.opaqueToken, firstOpaque);
    assert.ok(renewed.presentation.keyVersion > minted.presentation!.keyVersion);
    assert.equal(renewed.presentation.mockMint, false);

    const validateOld = await app.inject({
      method: 'POST',
      url: '/v1/qr-presentations/validate',
      headers: staffHeaders(IDS.userOakVerifier, IDS.schoolOak, `val-old-${Date.now()}`),
      payload: { opaqueToken: firstOpaque, visitId: IDS.visitOakEnhanced },
    });
    assert.equal(validateOld.statusCode, 200, validateOld.body);
    assert.equal(validateOld.json().valid, false);

    const validateNew = await app.inject({
      method: 'POST',
      url: '/v1/qr-presentations/validate',
      headers: staffHeaders(IDS.userOakVerifier, IDS.schoolOak, `val-new-${Date.now()}`),
      payload: {
        opaqueToken: renewed.presentation.opaqueToken,
        visitId: IDS.visitOakEnhanced,
      },
    });
    assert.equal(validateNew.statusCode, 200, validateNew.body);
    assert.equal(validateNew.json().valid, true);

    const rawHit = await db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM qr_presentation WHERE nonce_hash = ? OR nonce_hash = ?`,
      [firstOpaque, renewed.presentation.opaqueToken],
    );
    assert.equal(Number(rawHit?.c ?? 1), 0);
    const hashHit = await db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM qr_presentation WHERE nonce_hash = ?`,
      [sha256(renewed.presentation.opaqueToken)],
    );
    assert.equal(Number(hashHit?.c ?? 0), 1);
  });


  it('mint without approve-access → 403 ACCESS_NOT_APPROVED', async () => {
    await db.run(`UPDATE delegation_claim SET access_approved_at = NULL WHERE id = ?`, [
      IDS.claimJordanLive,
    ]);
    try {
      const res = await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      assert.equal(res.statusCode, 403, res.body);
      const body = res.json() as { code: string };
      assert.equal(body.code, 'ACCESS_NOT_APPROVED');

      const renew = await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations/renew`,
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      assert.equal(renew.statusCode, 403, renew.body);
      assert.equal(renew.json().code, 'ACCESS_NOT_APPROVED');
    } finally {
      // Restore approve so later suite cases (and shared fixture) remain mintable.
      await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
      });
    }
  });

  it('unknown claim → invalid', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/claims/not-a-real-claim-token',
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().outcome, 'invalid');
  });

  it('revoked grant cannot mint', async () => {
    await db.run(`UPDATE delegation SET state = ? WHERE id = ?`, [
      'revoked',
      IDS.delegationJordanActive,
    ]);
    try {
      // Ensure possession gate is satisfied so we exercise revoked outcome (not 403).
      await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
      });
      const res = await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      assert.equal(res.statusCode, 200, res.body);
      const body = res.json() as { outcome: string; presentation: unknown };
      assert.equal(body.outcome, 'revoked');
      assert.equal(body.presentation, null);
    } finally {
      await db.run(`UPDATE delegation SET state = ? WHERE id = ?`, [
        'active',
        IDS.delegationJordanActive,
      ]);
    }
  });

  it('consumed grant cannot mint', async () => {
    const commitId = 'eeee5555-5555-4555-8555-555555555501';
    await db.run(
      `UPDATE delegation SET state = ?, consumption_release_commit_id = ? WHERE id = ?`,
      ['consumed', commitId, IDS.delegationJordanActive],
    );
    try {
      await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
      });
      const res = await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      assert.equal(res.statusCode, 200, res.body);
      const body = res.json() as { outcome: string; presentation: unknown };
      assert.equal(body.outcome, 'consumed');
      assert.equal(body.presentation, null);
    } finally {
      await db.run(
        `UPDATE delegation SET state = ?, consumption_release_commit_id = NULL WHERE id = ?`,
        ['active', IDS.delegationJordanActive],
      );
    }
  });

  it('staff validate requires auth; public claim resolve does not', async () => {
    const noAuth = await app.inject({
      method: 'POST',
      url: '/v1/qr-presentations/validate',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'noauth-p2010' },
      payload: { opaqueToken: 'x', visitId: IDS.visitOakEnhanced },
    });
    assert.equal(noAuth.statusCode, 401);

    const publicResolve = await app.inject({
      method: 'GET',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}`,
    });
    assert.equal(publicResolve.statusCode, 200);
  });

  it('P2-021e: before window_start → wrong-window; mint presentation null', async () => {
    const futureStart = '2099-06-01T15:00:00.000Z';
    const futureEnd = '2099-06-01T16:00:00.000Z';
    const claimExpiry = '2099-12-31T23:59:59.000Z';
    const prior = await db.get<{
      window_start: string;
      window_end: string;
      state: string;
      expires_at: string;
    }>(
      `SELECT d.window_start, d.window_end, d.state, c.expires_at
       FROM delegation d JOIN delegation_claim c ON c.delegation_id = d.id
       WHERE d.id = ?`,
      [IDS.delegationJordanActive],
    );
    assert.ok(prior);
    await db.run(
      `UPDATE delegation SET window_start = ?, window_end = ?, state = 'active',
        consumption_release_commit_id = NULL WHERE id = ?`,
      [futureStart, futureEnd, IDS.delegationJordanActive],
    );
    await db.run(`UPDATE delegation_claim SET expires_at = ?, access_approved_at = NULL WHERE id = ?`, [
      claimExpiry,
      IDS.claimJordanLive,
    ]);
    try {
      const resolve = await app.inject({
        method: 'GET',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}`,
      });
      assert.equal(resolve.statusCode, 200, resolve.body);
      assert.equal(resolve.json().outcome, 'wrong-window');

      const mint = await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      assert.equal(mint.statusCode, 200, mint.body);
      assert.equal(mint.json().outcome, 'wrong-window');
      assert.equal(mint.json().presentation, null);

      const state = await db.get<{ state: string }>(`SELECT state FROM delegation WHERE id = ?`, [
        IDS.delegationJordanActive,
      ]);
      assert.equal(state?.state, 'active', 'future window must not lazy-expire');
    } finally {
      await db.run(
        `UPDATE delegation SET window_start = ?, window_end = ?, state = ? WHERE id = ?`,
        [prior!.window_start, prior!.window_end, prior!.state, IDS.delegationJordanActive],
      );
      await db.run(`UPDATE delegation_claim SET expires_at = ? WHERE id = ?`, [
        prior!.expires_at,
        IDS.claimJordanLive,
      ]);
    }
  });

  it('P2-021e: past window_end → expired (lazy-expire), not wrong-window', async () => {
    const pastStart = '2020-01-01T00:00:00.000Z';
    const pastEnd = '2020-01-01T01:00:00.000Z';
    const prior = await db.get<{
      window_start: string;
      window_end: string;
      state: string;
      version: number;
      expires_at: string;
    }>(
      `SELECT d.window_start, d.window_end, d.state, d.version, c.expires_at
       FROM delegation d JOIN delegation_claim c ON c.delegation_id = d.id
       WHERE d.id = ?`,
      [IDS.delegationJordanActive],
    );
    assert.ok(prior);
    await db.run(
      `UPDATE delegation SET window_start = ?, window_end = ?, state = 'active',
        consumption_release_commit_id = NULL WHERE id = ?`,
      [pastStart, pastEnd, IDS.delegationJordanActive],
    );
    // Claim link still valid so outcome comes from grant lazy-expire, not claim TTL.
    await db.run(`UPDATE delegation_claim SET expires_at = ?, access_approved_at = NULL WHERE id = ?`, [
      '2099-12-31T23:59:59.000Z',
      IDS.claimJordanLive,
    ]);
    try {
      const resolve = await app.inject({
        method: 'GET',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}`,
      });
      assert.equal(resolve.statusCode, 200, resolve.body);
      assert.equal(resolve.json().outcome, 'expired');

      const mint = await app.inject({
        method: 'POST',
        url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      assert.equal(mint.statusCode, 200, mint.body);
      assert.equal(mint.json().outcome, 'expired');
      assert.equal(mint.json().presentation, null);

      const state = await db.get<{ state: string }>(`SELECT state FROM delegation WHERE id = ?`, [
        IDS.delegationJordanActive,
      ]);
      assert.equal(state?.state, 'expired');
    } finally {
      await db.run(
        `UPDATE delegation SET window_start = ?, window_end = ?, state = ?, version = ? WHERE id = ?`,
        [prior!.window_start, prior!.window_end, 'active', prior!.version, IDS.delegationJordanActive],
      );
      await db.run(`UPDATE delegation_claim SET expires_at = ? WHERE id = ?`, [
        prior!.expires_at,
        IDS.claimJordanLive,
      ]);
    }
  });
});
