/**
 * RCC role gates for Exceptions / Admin (TASK-P2-031).
 * Strings match docs/security/ROLE_PERMISSIONS.md and cloud-api auth/roles.ts.
 * UI visibility is not authorization — callers must still send the signed actor
 * and honor server 403. These gates only stop the client from attempting a
 * mutation the signed membership cannot perform.
 */

export const Roles = {
  schoolAdmin: 'school_admin',
  rccOperator: 'rcc_operator',
  classroomStaff: 'classroom_staff',
  pickupStaff: 'pickup_staff',
  enhancedVerifier: 'enhanced_verifier',
  exceptionOperator: 'exception_operator',
  guardian: 'guardian',
} as const;

/** Specs/18 + access-matrix: only exception_operator resolves typed exceptions. */
export const EXCEPTION_RESOLVE_ROLES: readonly string[] = [Roles.exceptionOperator];

/** Who may see restriction detail (not merely "release blocked"). */
export const RESTRICTION_DETAIL_ROLES: readonly string[] = [
  Roles.exceptionOperator,
  Roles.schoolAdmin,
];

/** School admin manages staff memberships. RCC cannot assign roles. */
export const ROLE_ASSIGN_ROLES: readonly string[] = [Roles.schoolAdmin];

export interface MembershipLike {
  schoolId: string;
  roles: string[];
}

export interface MeLike {
  actorId: string;
  displayName?: string;
  memberships: MembershipLike[];
}

export function schoolRoles(me: MeLike | null | undefined, schoolId: string): string[] {
  if (!me) return [];
  const row = me.memberships.find((m) => m.schoolId === schoolId);
  return row ? [...row.roles] : [];
}

export function hasAnyRole(roles: readonly string[], allowed: readonly string[]): boolean {
  return roles.some((role) => allowed.includes(role));
}

export function canResolveExceptions(roles: readonly string[]): boolean {
  return hasAnyRole(roles, EXCEPTION_RESOLVE_ROLES);
}

export function canSeeRestrictionDetail(roles: readonly string[]): boolean {
  return hasAnyRole(roles, RESTRICTION_DETAIL_ROLES);
}

export function canAssignRoles(roles: readonly string[]): boolean {
  return hasAnyRole(roles, ROLE_ASSIGN_ROLES);
}
