/**
 * TASK-P2-096f: the student list for POST /v1/batches/{id}/stage (stageBatch).
 *
 * Contract P2-097g (11e0899), Backend P2-103 (on main 75b8c78): `studentIds` is required, a
 * non-empty array of unique uuid strings; otherwise the server answers 422 VALIDATION and writes
 * nothing. The RCC builds the list from the batch's visits (the same visits, in the same order, as
 * before), drops repeats while keeping first-seen order, and never sends an empty list: Stage is
 * disabled with a plain reason instead. No role or authorization logic lives here; who can see or
 * press Stage is unchanged (batchCanStage + highImpactDisabled + the server's role gate).
 */
import { CloudApiError } from '../api/client.js';
import type { BatchDto, VisitDto } from '../api/types.js';
import { explainServerCode } from './serverCodes.js';

export const STAGE_NO_STUDENTS_COPY = "No students on this batch's visits, so there's nothing to stage.";

export const STAGE_VALIDATION_COPY =
  'The server rejected the staging request: the student list must name at least one student, with no repeats.';

/**
 * Students on the batch's visits, de-duplicated, first-seen order kept. Repeats are compared
 * case-insensitively, as the server does (uuid values), and the first spelling is sent.
 */
export function stageStudentIds(batch: Pick<BatchDto, 'visitIds'>, visits: readonly VisitDto[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of visits) {
    if (!batch.visitIds.includes(v.visitId)) continue;
    for (const s of v.studentIds ?? []) {
      const k = s.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}

export type StagePlan =
  | { send: true; body: { expectedVersion: number; studentIds: string[] } }
  | { send: false; code: 'STAGE_NO_STUDENTS'; message: string };

/** What the RCC sends for Stage, or a refusal with a reason (nothing is sent). */
export function planStageBatch(batch: Pick<BatchDto, 'visitIds' | 'version'>, visits: readonly VisitDto[]): StagePlan {
  const studentIds = stageStudentIds(batch, visits);
  if (studentIds.length === 0) {
    return { send: false, code: 'STAGE_NO_STUDENTS', message: STAGE_NO_STUDENTS_COPY };
  }
  return { send: true, body: { expectedVersion: batch.version, studentIds } };
}

export function isStageValidationError(err: unknown): boolean {
  return err instanceof CloudApiError && err.status === 422 && err.code === 'VALIDATION';
}

/** "VALIDATION: plain words (server detail)" for a 422 from stageBatch. */
export function explainStageError(err: CloudApiError): string {
  if (isStageValidationError(err)) {
    const detail = err.serverMessage?.trim() || undefined;
    return `VALIDATION: ${STAGE_VALIDATION_COPY}${detail ? ` (server detail: ${detail})` : ''}`;
  }
  return explainServerCode(err.code, err.message);
}
