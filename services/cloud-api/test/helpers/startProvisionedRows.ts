/**
 * P2-131b test helpers: session start now inserts expected student_dismissal
 * rows for every active student. Fixtures that used to INSERT a first row for
 * a student on a started session must reuse that row; close fixtures that
 * were written against an empty roster must terminalize the provisioned
 * siblings so existing close-requirement assertions stay meaningful.
 */
import type { DbClient } from '../../src/db/client.js';
import { IDS } from '../../src/db/ids.js';

export async function reuseOrInsertDismissal(
  db: DbClient,
  opts: {
    sessionId: string;
    studentId: string;
    state: string;
    schoolId?: string;
    tenantId?: string;
    visitId?: string | null;
    heldStaff?: string | null;
    extraSql?: string;
    extraParams?: unknown[];
  },
): Promise<string> {
  const schoolId = opts.schoolId ?? IDS.schoolOak;
  const tenantId = opts.tenantId ?? IDS.tenant;
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
    [opts.sessionId, opts.studentId],
  );
  if (existing) {
    await db.run(
      `UPDATE student_dismissal
       SET state = ?, version = 1, visit_id = ?, other_method = NULL, held_responsible_staff_id = ?
       WHERE id = ?`,
      [opts.state, opts.visitId ?? null, opts.heldStaff ?? null, existing.id],
    );
    return existing.id;
  }
  const { randomUUID } = await import('node:crypto');
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal
      (id, tenant_id, school_id, session_id, student_id, visit_id, state, version, held_responsible_staff_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, tenantId, schoolId, opts.sessionId, opts.studentId, opts.visitId ?? null, opts.state, opts.heldStaff ?? null],
  );
  return id;
}

/** Set non-kept provisioned rows to absent so a close can proceed to later checks. */
export async function terminalizeSessionDismissals(
  db: DbClient,
  sessionId: string,
  keepStudentIds: string[] = [],
): Promise<number> {
  const rows = await db.all<{ id: string; student_id: string }>(
    `SELECT id, student_id FROM student_dismissal WHERE session_id = ?`,
    [sessionId],
  );
  let n = 0;
  for (const r of rows) {
    if (keepStudentIds.includes(String(r.student_id))) continue;
    await db.run(`UPDATE student_dismissal SET state = 'absent', other_method = NULL WHERE id = ?`, [r.id]);
    n += 1;
  }
  return n;
}
