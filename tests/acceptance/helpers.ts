/**
 * QA acceptance helpers — SIMULATED Oakridge/Pinecrest cloud-api harness.
 * Synthetic data only. Imports cloud-api test surface without modifying it.
 *
 * Auth (P2-018 / P2-021): default AUTH_MODE=signed-synthetic mints HS256 Bearer
 * via cloud-api mintSyntheticToken (same as services/cloud-api/test/helpers/authHeaders.ts).
 * AUTH_MODE=legacy-user-id is emergency-only local debug — do not use for gate runs.
 */
import type { FastifyInstance } from 'fastify';
import { SqliteDb, type DbClient } from '../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../services/cloud-api/src/app.js';
import {
  getAuthMode,
  mintSyntheticToken,
} from '../../services/cloud-api/src/auth/syntheticToken.js';
import { openTcpPgStore, requestedHarnessDriver, type HarnessDriver } from './tcp-pg-harness.ts';

export { IDS };

export interface Harness {
  driver: HarnessDriver;
  db: DbClient;
  app: FastifyInstance;
  /** P2-049: drops the disposable per-harness Postgres database (pg driver only). */
  dispose?: () => Promise<void>;
}

/**
 * P2-049: driver selection (tests-only).
 *   CLOUD_DB_DRIVER unset | sqljs -> in-memory sql.js (unchanged default)
 *   CLOUD_DB_DRIVER=pg            -> product PgStore over TCP to a disposable instance
 *                                    (RG_QA_PG_ADMIN_URL), guarded in tcp-pg-harness.ts
 *   anything else (incl. pglite)  -> throws before any test runs
 */
export async function openHarness(): Promise<Harness> {
  const driver = requestedHarnessDriver();
  if (driver === 'pg') {
    const { db, info } = await openTcpPgStore();
    const app = await buildApp(db);
    await app.ready();
    return { driver, db, app, dispose: info.dropDatabase };
  }
  const db = await SqliteDb.open({ filePath: null, seed: seedSyntheticFixture });
  if (db.driver !== 'sqljs') throw new Error(`harness: wanted sqljs, got ${db.driver}`);
  const app = await buildApp(db);
  await app.ready();
  return { driver, db, app };
}

export async function closeHarness(h: Harness): Promise<void> {
  if (!h) return; // P2-049: openHarness threw (guard refusal); the before-hook error is the real failure
  await h.app.close();
  await h.db.close();
  if (h.dispose) await h.dispose();
}

/**
 * Build inject headers. Default: mint signed synthetic JWT for actorId.
 * Emergency: AUTH_MODE=legacy-user-id sends raw app_user.id (unsigned).
 */
export function headers(
  actorId: string,
  schoolId: string,
  idem?: string,
  sessionId?: string,
  extra?: Record<string, string>,
): Record<string, string> {
  const mode = getAuthMode();
  const credential =
    mode === 'legacy-user-id' ? actorId : mintSyntheticToken(actorId);
  const h: Record<string, string> = {
    authorization: `Bearer ${credential}`,
    'x-school-id': schoolId,
    'content-type': 'application/json',
    ...extra,
  };
  if (idem) h['idempotency-key'] = idem;
  if (sessionId) h['x-session-id'] = sessionId;
  return h;
}

export async function inject(
  app: FastifyInstance,
  method: string,
  url: string,
  opts: {
    actorId: string;
    schoolId: string;
    idem?: string;
    sessionId?: string;
    body?: unknown;
    extraHeaders?: Record<string, string>;
  },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem, opts.sessionId, opts.extraHeaders),
    payload: opts.body as object | undefined,
  });
}

/** Start a STANDARD Oakridge session (SIMULATED). */
export async function startStandardSession(
  app: FastifyInstance,
  schoolDate: string,
  idemPrefix: string,
): Promise<string> {
  const create = await inject(app, 'POST', '/v1/sessions', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-create`,
    body: {
      schoolId: IDS.schoolOak,
      schoolDate,
      mode: 'STANDARD',
      policyRevision: 1,
    },
  });
  if (create.statusCode !== 201) {
    throw new Error(`session create failed: ${create.statusCode} ${create.body}`);
  }
  const sessionId = create.json().sessionId as string;
  const start = await inject(app, 'POST', `/v1/sessions/${sessionId}/start`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-start`,
    body: { expectedVersion: 1 },
  });
  if (start.statusCode !== 200) {
    throw new Error(`session start failed: ${start.statusCode} ${start.body}`);
  }
  return sessionId;
}

/** Create a queued visit then a locked batch (SIMULATED Oakridge). */
export async function queueVisitAndLockBatch(
  app: FastifyInstance,
  sessionId: string,
  studentIds: string[],
  idemPrefix: string,
): Promise<{ visitId: string; batchId: string; batchVersion: number }> {
  const visitRes = await inject(app, 'POST', '/v1/visits', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-visit`,
    body: {
      sessionId,
      laneId: 'lane-1',
      vehicleId: IDS.vehicleOak,
      studentIds,
      queueImmediately: true,
    },
  });
  if (visitRes.statusCode !== 201) {
    throw new Error(`visit create failed: ${visitRes.statusCode} ${visitRes.body}`);
  }
  const visitId = visitRes.json().visitId as string;

  const batchRes = await inject(app, 'POST', '/v1/batches', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-batch`,
    body: { sessionId, laneId: 'lane-1', visitIds: [visitId] },
  });
  if (batchRes.statusCode !== 201) {
    throw new Error(`batch create failed: ${batchRes.statusCode} ${batchRes.body}`);
  }
  const batch = batchRes.json() as { batchId: string; version: number };

  const lock = await inject(app, 'POST', `/v1/batches/${batch.batchId}/lock`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-lock`,
    body: { expectedVersion: batch.version, physicalOrderConfirmed: true },
  });
  if (lock.statusCode !== 200) {
    throw new Error(`batch lock failed: ${lock.statusCode} ${lock.body}`);
  }
  return {
    visitId,
    batchId: batch.batchId,
    batchVersion: Number(lock.json().version),
  };
}
