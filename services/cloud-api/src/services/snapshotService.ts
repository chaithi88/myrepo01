import type { SqliteDb } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { getSessionScoped } from './sessionService.js';
import { listVisits } from './visitService.js';
import { listDismissals } from './dismissalService.js';
import { listBatches } from './batchService.js';

/**
 * Poll-friendly session aggregate for RCC Live refresh.
 * Clients may send If-None-Match with the returned etag.
 */
export function getSessionSnapshot(db: SqliteDb, actor: ActorContext, sessionId: string) {
  const row = getSessionScoped(db, actor, sessionId);
  const session = {
    sessionId: row.id,
    schoolId: row.school_id,
    schoolDate: row.school_date,
    mode: row.mode,
    status: row.status,
    version: Number(row.version),
    policyRevision: Number(row.policy_revision),
  };
  const visitList = listVisits(db, actor, sessionId);
  const batchList = listBatches(db, actor, sessionId);
  const dismissalList = listDismissals(db, actor, sessionId);

  const versionParts = [
    `s:${session.sessionId}:${session.version}`,
    ...visitList.map((v) => `v:${v.visitId}:${v.version}`),
    ...batchList.map((b) => `b:${b.batchId}:${b.version}`),
    ...dismissalList.map((d) => `d:${d.dismissalId}:${d.version}`),
  ];
  const etag = `"${versionParts.join('|')}"`;
  const generatedAt = new Date().toISOString();

  return {
    session,
    visits: visitList,
    batches: batchList,
    dismissals: dismissalList,
    generatedAt,
    etag,
  };
}
