/**
 * Parent Enhanced acceptance helpers (TASK-P2-008 / RG-014).
 * Synthetic Oakridge/Pinecrest only. Imports cloud-api read-only.
 * Stage: simulated. G1 not claimed. M2 Enhanced not claimed complete.
 * Auth: re-exports inject/headers from ../helpers.ts (mint signed Bearer by default).
 */
import { randomUUID } from 'node:crypto';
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

/**
 * Relative pickup window matching P2-015 seed (now-1h … now+7d).
 * Avoids fixed calendar anchors that rot against wall clock / claim TTL.
 */
export function relativePickupWindow(nowMs = Date.now()): {
  windowStart: string;
  windowEnd: string;
} {
  return {
    windowStart: new Date(nowMs - 60 * 60 * 1000).toISOString(),
    windowEnd: new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString(),
  };
}

/** Restore Jordan seed grant into an in-window active state (claim mint eligible). */
export async function restoreJordanSeedWindow(h: Harness): Promise<void> {
  const { windowStart, windowEnd } = relativePickupWindow();
  await h.db.run(
    `UPDATE delegation SET state = 'active', consumption_release_commit_id = NULL,
      window_start = ?, window_end = ? WHERE id = ?`,
    [windowStart, windowEnd, IDS.delegationJordanActive],
  );
  await h.db.run(`UPDATE delegation_claim SET expires_at = ?, access_approved_at = NULL WHERE id = ?`, [
    windowEnd,
    IDS.claimJordanLive,
  ]);
}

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
  const rel = relativePickupWindow();
  const windowStart = opts.windowStart ?? rel.windowStart;
  const windowEnd = opts.windowEnd ?? rel.windowEnd;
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


/**
 * P2-059b/c / P2-062b: disposable Enhanced visit bound to a student for reserve/commit.
 *
 * Creates vehicle_visit + visit_student. When delegationId is set, also inserts visit_party
 * (delegate path c2 — same shape QR validate writes). Omit delegationId to leave the visit
 * without a party so product still returns 409 VISIT_MISMATCH (fail-closed family match).
 *
 * Do not reuse IDS.visitOakEnhanced for Riley: that seed visit is visit_student-linked to
 * Jordan only. Each Enhanced reserve fixture gets its own visit so party rows do not collide.
 */
export async function prepareEnhancedVisitBinding(
  h: Harness,
  opts: {
    studentId: string;
    /** When set, inserts visit_party for this active delegation (c2). Mutually exclusive with guardianUserId. */
    delegationId?: string;
    /** When set, inserts guardian visit_party (c1). Use when reserve must still pass family match after consume (e.g. ALREADY_CONSUMED). */
    guardianUserId?: string;
    sessionId?: string;
    schoolId?: string;
    actorId?: string;
  },
): Promise<string> {
  const visitId = randomUUID();
  const sessionId = opts.sessionId ?? IDS.sessionOakEnhanced;
  const schoolId = opts.schoolId ?? IDS.schoolOak;
  await h.db.run(
    `INSERT INTO vehicle_visit
      (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, 'L1', ?, ?, 'queued', 1)`,
    [visitId, IDS.tenant, schoolId, sessionId, IDS.vehicleOak, IDS.familyOak],
  );
  await h.db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [
    visitId,
    opts.studentId,
  ]);
  if (opts.delegationId && opts.guardianUserId) {
    throw new Error(
      'prepareEnhancedVisitBinding: pass only one of delegationId (c2) or guardianUserId (c1)',
    );
  }
  if (opts.delegationId) {
    await h.db.run(
      `INSERT INTO visit_party
        (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      [
        randomUUID(),
        IDS.tenant,
        schoolId,
        visitId,
        opts.studentId,
        opts.delegationId,
        new Date().toISOString(),
        opts.actorId ?? IDS.userOakVerifier,
      ],
    );
  } else if (opts.guardianUserId) {
    // c1: guardian party — survives delegation consume so ALREADY_CONSUMED remains reachable.
    await h.db.run(
      `INSERT INTO visit_party
        (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [
        randomUUID(),
        IDS.tenant,
        schoolId,
        visitId,
        opts.studentId,
        opts.guardianUserId,
        new Date().toISOString(),
        opts.actorId ?? IDS.userOakVerifier,
      ],
    );
  }
  return visitId;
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
