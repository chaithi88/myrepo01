/**
 * P2-131q disposable synthetic fixtures. Seed-relative school dates only
 * (tests/acceptance/school-dates-from-seed.ts). Never seed --force/--reset.
 * Never writes product rows via raw SQL (session/visit created through product APIs).
 */
import { schoolDatesFromSeed, observedAtOnSchoolDate } from '../school-dates-from-seed.ts';
import { IDS, inject, startStandardSession, type Harness } from './harness.ts';

type InjectResult = { statusCode: number; body: string; json: () => any };

export { observedAtOnSchoolDate };

export async function nextSchoolDate(h: Harness): Promise<string> {
  const dates = await schoolDatesFromSeed(h.db as never, IDS.schoolOak, 1);
  return dates.derived[0];
}

export async function startOakStandardSession(h: Harness, idemPrefix: string): Promise<{ schoolDate: string; sessionId: string }> {
  const schoolDate = await nextSchoolDate(h);
  const sessionId = await startStandardSession(h.app, schoolDate, idemPrefix);
  return { schoolDate, sessionId };
}

/** Snapshot helper input: ids used in no-write assertions. */
export const OAK = {
  school: IDS.schoolOak,
  pine: IDS.schoolPine,
  admin: IDS.userOakAdmin,
  teacher: IDS.userOakTeacher,
  rcc: IDS.userOakRcc,
  verifier: IDS.userOakVerifier,
  guardian: IDS.userOakGuardianAvery,
  pickupStaff: IDS.userOakExceptionCover,
  alice: IDS.studentAlice,
  jordan: IDS.studentJordan,
  riley: IDS.studentRiley,
};

export async function getDismissalRow(h: Harness, studentId: string, sessionId: string): Promise<Record<string, unknown> | undefined> {
  const rows = await h.db.all<Record<string, unknown>>(
    `SELECT * FROM student_dismissal WHERE student_id = ? AND session_id = ?`,
    [studentId, sessionId],
  );
  return rows[0];
}

// Re-export inject so fixture builders can extend later without importing helpers from tests.
export { inject };

/** Start an ENHANCED_SECURITY Oakridge session (product routes only). */
export async function startOakEnhancedSession(
  h: Harness,
  idemPrefix: string,
): Promise<{ schoolDate: string; sessionId: string }> {
  const schoolDate = await nextSchoolDate(h);
  const create = await inject(h.app, 'POST', '/v1/sessions', {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-create`,
    body: {
      schoolId: IDS.schoolOak,
      schoolDate,
      mode: 'ENHANCED_SECURITY',
      policyRevision: 1,
    },
  }) as unknown as InjectResult;
  if (create.statusCode !== 201) {
    throw new Error(`enhanced session create failed: ${create.statusCode} ${create.body}`);
  }
  const sessionId = create.json().sessionId as string;
  const start = await inject(h.app, 'POST', `/v1/sessions/${sessionId}/start`, {
    actorId: IDS.userOakRcc,
    schoolId: IDS.schoolOak,
    idem: `${idemPrefix}-start`,
    body: { expectedVersion: 1 },
  }) as unknown as InjectResult;
  if (start.statusCode !== 200) {
    throw new Error(`enhanced session start failed: ${start.statusCode} ${start.body}`);
  }
  return { schoolDate, sessionId };
}
