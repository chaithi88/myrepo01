/**
 * Classroom board projection (P2-030b).
 *
 * Assignments come from GET /v1/me membership.classroomAssignments
 * (`{ classroomId }`). Dismissal rows use DTO `classroomId` only — never a
 * local seed-roster name mirror.
 *
 * Scope matches cloud-api classroom reads:
 * - one assignment and no pick → that classroom
 * - two or more and no pick → 400 CLASSROOM_REQUIRED (do not union rooms)
 * - pick missing from the assignment set → 403 CLASSROOM_DENIED
 * - zero assignments and no pick → empty (do not fall open to the school roster)
 *
 * Switching the filter or replacing the board from a snapshot/SSE reconnect
 * projects the new payload only. `previousVisibleIds` is not merged.
 */

export type ClassroomAssignment = {
  classroomId: string;
  /** Display only. API does not send a label; callers fall back to the id. */
  label?: string;
};

export type DismissalLike = {
  dismissalId: string;
  studentId: string;
  classroomId?: string | null;
};

export type ClassroomScopeDecision =
  | { kind: 'scoped'; classroomId: string }
  | { kind: 'required'; code: 'CLASSROOM_REQUIRED'; status: 400 }
  | { kind: 'denied'; code: 'CLASSROOM_DENIED'; status: 403 }
  | { kind: 'none' };

export function classroomChoices(
  assignments: readonly ClassroomAssignment[],
): ClassroomAssignment[] {
  const seen = new Set<string>();
  const out: ClassroomAssignment[] = [];
  for (const assignment of assignments) {
    const id = assignment.classroomId?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = assignment.label?.trim() || id;
    out.push({ classroomId: id, label });
  }
  return out;
}

/**
 * Same decision cloud-api `resolveClassroomReadScope` makes for classroom staff.
 * Does not invent a room, and does not fall back to the first assignment when
 * the pick is unauthorized.
 */
export function resolveClassroomScope(
  assignments: readonly ClassroomAssignment[],
  picked: string | null | undefined,
): ClassroomScopeDecision {
  const choices = classroomChoices(assignments);
  const requested = String(picked ?? '').trim();
  if (!requested) {
    if (choices.length === 1) {
      return { kind: 'scoped', classroomId: choices[0].classroomId };
    }
    if (choices.length === 0) return { kind: 'none' };
    return { kind: 'required', code: 'CLASSROOM_REQUIRED', status: 400 };
  }
  if (!choices.some((c) => c.classroomId === requested)) {
    return { kind: 'denied', code: 'CLASSROOM_DENIED', status: 403 };
  }
  return { kind: 'scoped', classroomId: requested };
}

/** DTO classroom only. Missing or blank stays hidden — no name/roster fill. */
export function classroomIdOfDismissal(dismissal: DismissalLike): string | null {
  const fromDto = dismissal.classroomId?.trim();
  return fromDto ? fromDto : null;
}

/**
 * Replace (never union) the visible board for the resolved authorized classroom.
 * `previousVisibleIds` is accepted only so callers can prove reconnect/switch
 * does not keep those rows; it is not merged into the result.
 */
export function projectClassroomBoard<T extends DismissalLike>(args: {
  dismissals: readonly T[];
  assignments: readonly ClassroomAssignment[];
  /** User pick. Null/empty lets a single assignment auto-scope. */
  pickedClassroomId?: string | null;
  previousVisibleIds?: readonly string[];
}): T[] {
  void args.previousVisibleIds;
  const decision = resolveClassroomScope(args.assignments, args.pickedClassroomId);
  if (decision.kind !== 'scoped') return [];
  const allowed = new Set(classroomChoices(args.assignments).map((a) => a.classroomId));
  const selected = decision.classroomId;
  if (!allowed.has(selected)) return [];
  return args.dismissals.filter((d) => {
    const classroomId = classroomIdOfDismissal(d);
    return classroomId === selected && allowed.has(classroomId);
  });
}

/** Snapshot/SSE reconnect: project the new payload only (drop the prior filter). */
export function boardAfterReconnect<T extends DismissalLike>(args: {
  previous: readonly T[];
  snapshot: readonly T[];
  assignments: readonly ClassroomAssignment[];
  pickedClassroomId?: string | null;
}): T[] {
  return projectClassroomBoard({
    dismissals: args.snapshot,
    assignments: args.assignments,
    pickedClassroomId: args.pickedClassroomId,
    previousVisibleIds: args.previous.map((d) => d.dismissalId),
  });
}
