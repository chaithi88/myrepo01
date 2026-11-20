/**
 * P2-115b (P2-114a scenario D): a student is committed / handed over at most once per school date, whatever the
 * session policy (several active sessions on one date are possible; startSession is unchanged pending Chandra).
 * Inside a release transaction: take the per-student lock, then refuse with 409 ALREADY_CONSUMED if the student
 * already has a release on the same school date in ANOTHER session of the same school. Within one session the
 * existing per-(session, student, visit) commit rule and the single (session, student) dismissal row already
 * allow only one handover. The throw rolls back the transaction, so a refusal writes nothing (same as the
 * existing ALREADY_CONSUMED paths; routes store only 200s as idempotency records).
 */
import type { DbClient } from '../db/client.js';
import { ApiError } from '../util/errors.js';

/**
 * Serialize release writes for one student. pg: transaction-scoped advisory lock keyed on school + student
 * (released at COMMIT/ROLLBACK; a hash collision only over-serializes). sql.js / PGlite: a no-op, because the
 * store already runs each transaction alone on its single connection (P2-042f), so check-then-write is atomic.
 */
/** Advisory key for the per-student release lock. studentId is lower-cased so a case-variant
 * client id takes the same lock (OBS-10). Callers must still take this lock first, then the
 * visit-party row lock (NF-20 order). */
export function studentReleaseLockKey(schoolId: string, studentId: string): string {
  return `rg:p2-115b:student-release:${schoolId}:${studentId.toLowerCase()}`;
}

export async function lockStudentRelease(db: DbClient, schoolId: string, studentId: string): Promise<void> {
  if (db.driver !== 'pg') return;
  await db.get(`SELECT pg_advisory_xact_lock(hashtext(?)::bigint) AS locked`, [studentReleaseLockKey(schoolId, studentId)]);
}

function alreadyReleased(): never {
  throw new ApiError(409, 'ALREADY_CONSUMED', 'This student already has a release on this school date');
}

/**
 * What counts as a release elsewhere (another session, same school, same school_date):
 * - 'commit' / 'handoff': a committed release_reservation (release_commit_id set), or a dismissal that is
 *   release_authorized or handed_over.
 * - 'confirm': a dismissal that is handed_over (the physical handover write). A row already release_authorized
 *   here passed the handoff guard; this only stops a second handed_over for legacy / pre-fix rows.
 * Uncommitted (live, expired or abandoned) reservations never count.
 */
export async function assertNoReleaseElsewhereToday(
  db: DbClient,
  stage: 'commit' | 'handoff' | 'confirm',
  schoolId: string,
  sessionId: string,
  studentId: string,
): Promise<void> {
  if (stage !== 'confirm') {
    const committed = await db.get<{ id: string }>(
      `SELECT r.id FROM release_reservation r
       JOIN dismissal_session s ON s.id = r.session_id
       JOIN dismissal_session cur ON cur.id = ? AND cur.school_id = s.school_id AND cur.school_date = s.school_date
       WHERE r.school_id = ? AND r.student_id = ? AND r.session_id <> ? AND r.release_commit_id IS NOT NULL
       LIMIT 1`,
      [sessionId, schoolId, studentId, sessionId],
    );
    if (committed) alreadyReleased();
  }
  const states = stage === 'confirm' ? `('handed_over')` : `('release_authorized', 'handed_over')`;
  const released = await db.get<{ id: string }>(
    `SELECT d.id FROM student_dismissal d
     JOIN dismissal_session s ON s.id = d.session_id
     JOIN dismissal_session cur ON cur.id = ? AND cur.school_id = s.school_id AND cur.school_date = s.school_date
     WHERE d.school_id = ? AND d.student_id = ? AND d.session_id <> ? AND d.state IN ${states}
     LIMIT 1`,
    [sessionId, schoolId, studentId, sessionId],
  );
  if (released) alreadyReleased();
}
