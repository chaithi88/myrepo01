import { v4 as uuidv4 } from 'uuid';
import type { DbClient } from '../db/client.js';

/**
 * P2-131b ADR-014 R2: insert one expected student_dismissal row (visit null,
 * other_method null, version 1) for every active student of the session's
 * school/tenant that does not already have a row for this session.
 *
 * Idempotent via NOT EXISTS plus UNIQUE (session_id, student_id). A unique
 * violation must be allowed to propagate so the start transaction rolls back.
 *
 * Called from startSession (once, after the guarded start UPDATE, before the
 * session.started audit) and from seed for sessions inserted already-active
 * (those bypass startSession). Never called from create, reopen, close, reads
 * or a timer.
 */
export async function provisionExpectedDismissals(
  db: DbClient,
  session: { id: string; tenant_id: string; school_id: string },
): Promise<number> {
  const students = await db.all<{ id: string; tenant_id: string; school_id: string }>(
    `SELECT id, tenant_id, school_id FROM student
     WHERE school_id = ? AND tenant_id = ? AND active = 1`,
    [session.school_id, session.tenant_id],
  );
  let inserted = 0;
  for (const s of students) {
    const exists = await db.get<{ id: string }>(
      `SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
      [session.id, s.id],
    );
    if (exists) continue;
    await db.run(
      `INSERT INTO student_dismissal
        (id, tenant_id, school_id, session_id, student_id, visit_id, state, version, other_method)
       VALUES (?, ?, ?, ?, ?, NULL, 'expected', 1, NULL)`,
      [uuidv4(), s.tenant_id, s.school_id, session.id, s.id],
    );
    inserted += 1;
  }
  return inserted;
}
