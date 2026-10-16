/**
 * TASK-P2-085t (QA P2-085 F-T1) — scope /pickup visit selection and the
 * Enhanced demo / QR prefill to the actor's school (ActorSession.schoolId,
 * from GET /v1/me membership; sent as X-School-Id).
 *
 * The Oak Enhanced demo IDs (visit, session, Jordan, QR token) are Oak seed
 * fixtures. They are offered only to an Oak actor. Any other school gets no
 * prefill and no Oak fallback visit — an empty state instead.
 */
import { SYNTHETIC_IDS } from './actors';
import type { VisitDto } from './types';

export interface EnhancedDemoDefaults {
  sessionId: string;
  visitId: string;
  studentId: string;
  dismissalId: string;
  qrOpaqueToken: string;
}

/** Oak seed Enhanced demo fixture — only valid for the Oak school. */
const OAK_ENHANCED_DEMO: EnhancedDemoDefaults = {
  sessionId: SYNTHETIC_IDS.sessionOakEnhanced,
  visitId: SYNTHETIC_IDS.visitOakEnhanced,
  studentId: SYNTHETIC_IDS.studentJordan,
  dismissalId: SYNTHETIC_IDS.dismissalJordanEnhanced,
  qrOpaqueToken: SYNTHETIC_IDS.qrOpaqueTokenJordan,
};

/** Demo defaults for this school, or null (no cross-school prefill). */
export function enhancedDemoDefaultsForSchool(
  schoolId: string | null | undefined,
): EnhancedDemoDefaults | null {
  return schoolId && schoolId === SYNTHETIC_IDS.schoolOak ? OAK_ENHANCED_DEMO : null;
}

/** Visits whose schoolId matches the actor (defence in depth; server already scopes). */
export function visitsForSchool(
  visits: readonly VisitDto[],
  schoolId: string | null | undefined,
): VisitDto[] {
  if (!schoolId) return [];
  return visits.filter((v) => v.schoolId === schoolId);
}

/**
 * Default Enhanced visit: the school's demo visit if it is on the board,
 * else the first in-school visit, else none ('' = empty state).
 */
export function pickEnhancedVisitId(
  visits: readonly VisitDto[],
  schoolId: string | null | undefined,
): string {
  const scoped = visitsForSchool(visits, schoolId);
  const demo = enhancedDemoDefaultsForSchool(schoolId);
  const match = demo ? scoped.find((v) => v.visitId === demo.visitId) : undefined;
  return (match ?? scoped[0])?.visitId ?? '';
}

/** Students for the selected in-school visit; [] when none (never an Oak fallback). */
export function studentIdsForVisit(
  visits: readonly VisitDto[],
  visitId: string,
  schoolId: string | null | undefined,
): string[] {
  if (!visitId) return [];
  const v = visitsForSchool(visits, schoolId).find((x) => x.visitId === visitId);
  return v ? [...v.studentIds] : [];
}

/** QR field prefill: Oak demo token for Oak actors only, otherwise blank. */
export function qrPrefillForSchool(schoolId: string | null | undefined): string {
  return enhancedDemoDefaultsForSchool(schoolId)?.qrOpaqueToken ?? '';
}

export const CROSS_SCHOOL_DENIED_COPY =
  'Cross-school denied — this visit or pass belongs to another school. Nothing was recorded.';
