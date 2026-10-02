/**
 * Classroom board projection (P2-030).
 *
 * Show only the signed-in classroom staff actor's authorized classroom.
 * Switching the filter or replacing the board from a snapshot/SSE reconnect
 * must not union in the previous classroom or any unauthorized student.
 *
 * Server gap (do not invent a backend route here): dismissal/snapshot DTOs
 * and GET /v1/me do not carry staff classroom assignments or student
 * classroomId. Prefer `dismissal.classroomId` when a DTO includes it; otherwise
 * the caller supplies a roster lookup (synthetic seed mirror).
 */

export type ClassroomAssignment = {
  classroomId: string;
  label: string;
};

export type DismissalLike = {
  dismissalId: string;
  studentId: string;
  /** Forward-compatible: used when the API starts returning it. */
  classroomId?: string | null;
};

export function classroomChoices(
  assignments: readonly ClassroomAssignment[],
): ClassroomAssignment[] {
  const seen = new Set<string>();
  const out: ClassroomAssignment[] = [];
  for (const assignment of assignments) {
    const id = assignment.classroomId?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ classroomId: id, label: assignment.label || id });
  }
  return out;
}

/**
 * Selected id is always one of the actor's assignments.
 * An unauthorized or stale pick never sticks — fall back to the sole/first
 * authorized classroom, or null when the actor has none.
 */
export function resolveSelectedClassroomId(
  assignments: readonly ClassroomAssignment[],
  picked: string | null | undefined,
): string | null {
  const choices = classroomChoices(assignments);
  if (choices.length === 0) return null;
  if (picked && choices.some((c) => c.classroomId === picked)) return picked;
  return choices[0].classroomId;
}

export function classroomIdOfDismissal(
  dismissal: DismissalLike,
  rosterClassroomId: (studentId: string) => string | null,
): string | null {
  const fromDto = dismissal.classroomId?.trim();
  if (fromDto) return fromDto;
  const fromRoster = rosterClassroomId(dismissal.studentId);
  return fromRoster?.trim() ? fromRoster : null;
}

/**
 * Replace (never union) the visible board for the selected authorized classroom.
 * `previousVisibleIds` is accepted only so callers can prove reconnect/switch
 * does not keep those rows; it is not merged into the result.
 */
export function projectClassroomBoard<T extends DismissalLike>(args: {
  dismissals: readonly T[];
  assignments: readonly ClassroomAssignment[];
  selectedClassroomId: string | null;
  rosterClassroomId: (studentId: string) => string | null;
  previousVisibleIds?: readonly string[];
}): T[] {
  void args.previousVisibleIds;
  const allowed = new Set(classroomChoices(args.assignments).map((a) => a.classroomId));
  const selected = args.selectedClassroomId;
  if (!selected || !allowed.has(selected)) return [];
  return args.dismissals.filter((d) => {
    const classroomId = classroomIdOfDismissal(d, args.rosterClassroomId);
    return classroomId === selected && allowed.has(classroomId);
  });
}

/** Snapshot/SSE reconnect: project the new payload only (drop the prior filter). */
export function boardAfterReconnect<T extends DismissalLike>(args: {
  previous: readonly T[];
  snapshot: readonly T[];
  assignments: readonly ClassroomAssignment[];
  selectedClassroomId: string | null;
  rosterClassroomId: (studentId: string) => string | null;
}): T[] {
  return projectClassroomBoard({
    dismissals: args.snapshot,
    assignments: args.assignments,
    selectedClassroomId: args.selectedClassroomId,
    rosterClassroomId: args.rosterClassroomId,
    previousVisibleIds: args.previous.map((d) => d.dismissalId),
  });
}
