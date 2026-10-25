import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { requireRole } from '../auth/actor.js';
import { LIVE_SESSION_READ_ROLES } from '../auth/roles.js';
import { getSessionScoped } from './sessionService.js';
import { listVisits } from './visitService.js';
import { listDismissals } from './dismissalService.js';
import { listBatches } from './batchService.js';
import { schoolDateOnly } from '../util/dbTime.js';
import {
  resolveClassroomReadScope,
  scopeVisitsToClassroom,
  type ClassroomAssignment,
  type ClassroomReadScope,
} from './classroomAssignmentService.js';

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
  /** Staff classroom assignments in this school (empty if none). No display label. */
  classroomAssignments: ClassroomAssignment[];
  /**
   * Applied read scope. `assigned` is one classroom (never a union).
   * `none` is classroom staff with no assignment (empty roster).
   * `broader_role` is school-scoped because a broader role is granted.
   */
  classroomScope: { mode: ClassroomReadScope['mode']; classroomId: string | null };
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
  opts: { classroomId?: string | null } = {},
): Promise<SessionSnapshot>  {
  // Defense in depth (SEC-008 / P2-021b) — route also gates; refuse if called without staff live-read role.
  requireRole(actor, LIVE_SESSION_READ_ROLES);
  const row = await getSessionScoped(db, actor, sessionId);
  const scope = await resolveClassroomReadScope(db, actor, opts.classroomId);
  const session = {
    sessionId: row.id,
    schoolId: row.school_id,
    // P2-104 (QA O-3): contract `format: date` → YYYY-MM-DD on every driver (pg/PGlite DATE is a Date).
    schoolDate: schoolDateOnly(row.school_date),
    mode: row.mode,
    status: row.status,
    version: Number(row.version),
    policyRevision: Number(row.policy_revision),
  };
  const visitListRaw = await listVisits(db, actor, sessionId);
  const visitList =
    scope.mode === 'assigned'
      ? await scopeVisitsToClassroom(db, actor, visitListRaw, scope.classroomId)
      : scope.mode === 'none'
        ? []
        : visitListRaw;
  const batchList = await listBatches(db, actor, sessionId);
  const dismissalList = await listDismissals(db, actor, sessionId, opts.classroomId);

  const scopeTag = scope.mode === 'assigned' ? scope.classroomId : scope.mode;
  const versionParts = [
    `scope:${scopeTag}`,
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
    classroomAssignments: scope.assignments,
    classroomScope: { mode: scope.mode, classroomId: scope.classroomId },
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
