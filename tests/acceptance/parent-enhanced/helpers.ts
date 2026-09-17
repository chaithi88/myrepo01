/**
 * Parent Enhanced acceptance helpers (TASK-P2-008 / RG-014).
 * Synthetic Oakridge/Pinecrest only. Imports cloud-api read-only.
 * Stage: simulated. G1 not claimed. M2 Enhanced not claimed complete.
 */
import type { FastifyInstance } from 'fastify';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.js';
import { sha256 } from '../../../services/cloud-api/src/util/hash.js';
import {
  closeHarness,
  headers,
  inject,
  openHarness,
  type Harness,
} from '../helpers.ts';

export {
  IDS,
  SEED_SCHOOL_DATE,
  closeHarness,
  headers,
  inject,
  openHarness,
  sha256,
  type Harness,
};

export interface DelegationFixture {
  delegationId: string;
  presentationId: string;
  opaqueToken: string;
  studentId: string;
  windowStart?: string;
  windowEnd?: string;
  schoolDate?: string;
  state?: string;
  expiresAt?: string;
  schoolId?: string;
}

/** Insert active delegation + hashed QR presentation (SIMULATED). */
export async function insertDelegationWithPresentation(
  h: Harness,
  opts: DelegationFixture,
): Promise<void> {
  const schoolId = opts.schoolId ?? IDS.schoolOak;
  const schoolDate = opts.schoolDate ?? SEED_SCHOOL_DATE;
  const windowStart = opts.windowStart ?? `${SEED_SCHOOL_DATE}T14:00:00.000Z`;
  const windowEnd = opts.windowEnd ?? `${SEED_SCHOOL_DATE}T23:00:00.000Z`;
  const state = opts.state ?? 'active';
  const expiresAt = opts.expiresAt ?? '2099-01-01T00:00:00.000Z';

  await h.db.run(
    `INSERT INTO delegation
      (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
       school_date, window_start, window_end, creator_user_id,
       authorization_revision, state, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.delegationId,
      IDS.tenant,
      schoolId,
      opts.studentId,
      'QA Synthetic Delegate',
      '+15555550999',
      schoolDate,
      windowStart,
      windowEnd,
      IDS.userOakGuardianAvery,
      1,
      state,
      1,
    ],
  );
  await h.db.run(
    `INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version)
     VALUES (?, ?, ?, ?, ?)`,
    [opts.presentationId, opts.delegationId, sha256(opts.opaqueToken), expiresAt, 1],
  );
}

export async function validateQr(
  app: FastifyInstance,
  opts: {
    opaqueToken: string;
    visitId?: string;
    actorId?: string;
    schoolId?: string;
    idem: string;
  },
) {
  return inject(app, 'POST', '/v1/qr-presentations/validate', {
    actorId: opts.actorId ?? IDS.userOakVerifier,
    schoolId: opts.schoolId ?? IDS.schoolOak,
    idem: opts.idem,
    body: {
      opaqueToken: opts.opaqueToken,
      visitId: opts.visitId ?? IDS.visitOakEnhanced,
    },
  });
}

export async function reserveRelease(
  app: FastifyInstance,
  opts: {
    delegationId: string;
    studentId: string;
    idem: string;
    actorId?: string;
    schoolId?: string;
    sessionId?: string;
    visitId?: string | null;
    authorizationRevision?: number;
    edgeEpoch?: number;
    ttlMs?: number;
  },
) {
  return inject(app, 'POST', `/v1/delegations/${opts.delegationId}/reserve-release`, {
    actorId: opts.actorId ?? IDS.userOakRcc,
    schoolId: opts.schoolId ?? IDS.schoolOak,
    idem: opts.idem,
    body: {
      studentId: opts.studentId,
      sessionId: opts.sessionId ?? IDS.sessionOakEnhanced,
      visitId: opts.visitId === undefined ? IDS.visitOakEnhanced : opts.visitId,
      authorizationRevision: opts.authorizationRevision ?? 1,
      edgeEpoch: opts.edgeEpoch ?? 1,
      ttlMs: opts.ttlMs,
    },
  });
}

export async function commitConsumption(
  app: FastifyInstance,
  opts: {
    delegationId: string;
    reservationId: string;
    idem: string;
    actorId?: string;
    schoolId?: string;
  },
) {
  return inject(app, 'POST', `/v1/delegations/${opts.delegationId}/commit-consumption`, {
    actorId: opts.actorId ?? IDS.userOakRcc,
    schoolId: opts.schoolId ?? IDS.schoolOak,
    idem: opts.idem,
    body: { reservationId: opts.reservationId },
  });
}

export async function revokeDelegation(
  app: FastifyInstance,
  opts: {
    delegationId: string;
    idem: string;
    actorId?: string;
    schoolId?: string;
    expectedVersion?: number;
    reason?: string;
  },
) {
  return inject(app, 'POST', `/v1/delegations/${opts.delegationId}/revoke`, {
    actorId: opts.actorId ?? IDS.userOakGuardianAvery,
    schoolId: opts.schoolId ?? IDS.schoolOak,
    idem: opts.idem,
    body: {
      expectedVersion: opts.expectedVersion ?? 1,
      reason: opts.reason ?? 'qa synthetic revoke',
    },
  });
}

/** Public claim path: approve-access then mint (P2-012/013 order). */
export async function approveThenMint(
  app: FastifyInstance,
  claimToken: string,
): Promise<{
  approveStatus: number;
  mintStatus: number;
  mintBody: Record<string, unknown>;
}> {
  const approve = await app.inject({
    method: 'POST',
    url: `/v1/claims/${encodeURIComponent(claimToken)}/approve-access`,
  });
  const mint = await app.inject({
    method: 'POST',
    url: `/v1/claims/${encodeURIComponent(claimToken)}/presentations`,
    headers: { 'content-type': 'application/json' },
    payload: {},
  });
  return {
    approveStatus: approve.statusCode,
    mintStatus: mint.statusCode,
    mintBody: mint.json() as Record<string, unknown>,
  };
}

// Silence unused import warning for seed re-export consumers
