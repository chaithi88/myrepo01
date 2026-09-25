import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { requireRole } from '../auth/actor.js';
import { LIVE_SESSION_READ_ROLES } from '../auth/roles.js';
import { getSessionScoped } from './sessionService.js';
import { listVisits } from './visitService.js';
import { listDismissals } from './dismissalService.js';
import { listBatches } from './batchService.js';

/**
 * Client guidance for stale banners (RCC/Teacher).
 * If `Date.now() - Date.parse(generatedAt) > recommendedStaleAfterMs`, treat data as stale.
 * Aligns with default SSE poll interval (2s) × ~5 without updates, plus margin.
 */
export const RECOMMENDED_STALE_AFTER_MS = 10_000;

export type SessionSnapshot = {
  session: {
    sessionId: string;
    schoolId: string;
    schoolDate: string;
    mode: string;
    status: string;
    version: number;
    policyRevision: number;
  };
  visits: Awaited<ReturnType<typeof listVisits>>;
  batches: Awaited<ReturnType<typeof listBatches>>;
  dismissals: Awaited<ReturnType<typeof listDismissals>>;
  /** ISO time when this aggregate was computed (use for staleness). */
  generatedAt: string;
  /** ISO wall clock at emit time (same as generatedAt on snapshot GET; may differ on ping). */
  serverTime: string;
  /** Client should show stale UI when age of generatedAt exceeds this many ms. */
  recommendedStaleAfterMs: number;
  etag: string;
};

/**
 * Poll-friendly session aggregate for RCC Live refresh.
 * Clients may send If-None-Match with the returned etag.
 *
 * Freshness contract (also used on SSE `snapshot` events):
 * - `generatedAt` — when the aggregate was built
 * - `serverTime` — server clock at response/emit
 * - `recommendedStaleAfterMs` — stale-banner threshold relative to `generatedAt`
 * - `etag` — opaque version fingerprint; unchanged ⇒ no material change
 */
export async function getSessionSnapshot(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
): Promise<SessionSnapshot>  {
  // Defense in depth (SEC-008 / P2-021b) — route also gates; refuse if called without staff live-read role.
  requireRole(actor, LIVE_SESSION_READ_ROLES);
  const row = await getSessionScoped(db, actor, sessionId);
  const session = {
    sessionId: row.id,
    schoolId: row.school_id,
    schoolDate: row.school_date,
    mode: row.mode,
    status: row.status,
    version: Number(row.version),
    policyRevision: Number(row.policy_revision),
  };
  const visitList = await listVisits(db, actor, sessionId);
  const batchList = await listBatches(db, actor, sessionId);
  const dismissalList = await listDismissals(db, actor, sessionId);

  const versionParts = [
    `s:${session.sessionId}:${session.version}`,
    ...visitList.map((v) => `v:${v.visitId}:${v.version}`),
    ...batchList.map((b) => `b:${b.batchId}:${b.version}`),
    ...dismissalList.map((d) => `d:${d.dismissalId}:${d.version}`),
  ];
  const etag = `"${versionParts.join('|')}"`;
  const now = new Date().toISOString();

  return {
    session,
    visits: visitList,
    batches: batchList,
    dismissals: dismissalList,
    generatedAt: now,
    serverTime: now,
    recommendedStaleAfterMs: RECOMMENDED_STALE_AFTER_MS,
    etag,
  };
}

export type SessionPingPayload = {
  serverTime: string;
  etag: string;
  recommendedStaleAfterMs: number;
};

export function buildPingPayload(etag: string): SessionPingPayload  {
  return {
    serverTime: new Date().toISOString(),
    etag,
    recommendedStaleAfterMs: RECOMMENDED_STALE_AFTER_MS,
  };
}
