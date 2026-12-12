import type { DbClient } from '../../../services/cloud-api/src/db/client.js';

/**
 * P2-131r live (Backend 1902b424, ADR-014 R2): starting a session now provisions one
 * `expected` student_dismissal row per active student of the school. Older RCC real-API
 * fixtures that INSERT their own row for (session, student) or that close a session with
 * seeded students untouched must account for that. These helpers are TEST SETUP ONLY
 * (direct DB writes on the throwaway DB); they never replace a server oracle:
 *
 *  - `replaceDismissalRow` removes the provisioned row for one (session, student) so the
 *    fixture can insert the exact state it wants (UNIQUE (session_id, student_id)).
 *  - `settleProvisionedRoster` marks every still-`expected`, visit-less provisioned row
 *    `absent` so a close under test is not stopped by DISPOSITION_INCOMPLETE for students
 *    the test never meant to exercise. Tests that assert DISPOSITION_INCOMPLETE itself
 *    pass the students they want left open in `leaveOpen`.
 */
export async function replaceDismissalRow(db: DbClient, sessionId: string, studentId: string): Promise<void> {
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, studentId]);
}

export async function settleProvisionedRoster(
  db: DbClient,
  sessionId: string,
  leaveOpen: readonly string[] = [],
): Promise<number> {
  const rows = await db.all<{ id: string; student_id: string }>(
    `SELECT id, student_id FROM student_dismissal
     WHERE session_id = ? AND state = 'expected' AND visit_id IS NULL`,
    [sessionId],
  );
  let settled = 0;
  for (const r of rows) {
    if (leaveOpen.includes(r.student_id)) continue;
    await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE id = ?`, [r.id]);
    settled += 1;
  }
  return settled;
}
