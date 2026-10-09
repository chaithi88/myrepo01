/**
 * Staff roles aligned to docs/security/access-matrix.csv + ROLE_PERMISSIONS.md.
 * Membership proves school presence; requireRole proves operation permission (SEC-001).
 */
export const Roles = {
  schoolAdmin: 'school_admin',
  rccOperator: 'rcc_operator',
  classroomStaff: 'classroom_staff',
  pickupStaff: 'pickup_staff',
  enhancedVerifier: 'enhanced_verifier',
  exceptionOperator: 'exception_operator',
  deviceAdapter: 'device_adapter',
  guardian: 'guardian',
} as const;

export type StaffRole = (typeof Roles)[keyof typeof Roles];

/** Session create / start — school_admin or RCC (delegated ops). Close is not included. */
export const SESSION_MUTATION_ROLES: readonly string[] = [
  Roles.schoolAdmin,
  Roles.rccOperator,
];

/**
 * P2-042 session close and reopen. school_admin only.
 * Delegated RCC close stays disabled. exception_operator cannot close.
 */
export const SESSION_CLOSE_ROLES: readonly string[] = [Roles.schoolAdmin];

/** Authenticated secondary reviewer. Naming a user is not this role check. */
export const EXCEPTION_REVIEW_ROLES: readonly string[] = [
  Roles.exceptionOperator,
  Roles.schoolAdmin,
];

/** Visit create + batch lock/stage/exit/hold — RCC. */
export const RCC_OPS_ROLES: readonly string[] = [Roles.rccOperator];

/** Visit resolve — RCC or exception operator. */
export const VISIT_RESOLVE_ROLES: readonly string[] = [
  Roles.rccOperator,
  Roles.exceptionOperator,
];

/** Classroom staging ack / mark ready. */
export const CLASSROOM_STAGING_ROLES: readonly string[] = [Roles.classroomStaff];

/** Physical handoff / authorize-release electronic. */
export const HANDOFF_ROLES: readonly string[] = [Roles.pickupStaff];

/** Dismissal hold/retain — pickup or RCC. */
export const DISMISSAL_HOLD_RETAIN_ROLES: readonly string[] = [
  Roles.pickupStaff,
  Roles.rccOperator,
];

/** Enhanced driver verification write — enhanced_verifier only (not RCC/pickup by default). */
export const VERIFICATION_WRITE_ROLES: readonly string[] = [Roles.enhancedVerifier];

/** Guardian reads: relationships + ParentView Today (linked children only). */
export const GUARDIAN_READ_ROLES: readonly string[] = [Roles.guardian];

/** School-issued invitation create / approve / deny — school_admin only (matrix). */
export const INVITATION_MUTATION_ROLES: readonly string[] = [Roles.schoolAdmin];

/** Pending invitation/relationship list for school — school_admin or RCC (read). */
export const INVITATION_PENDING_LIST_ROLES: readonly string[] = [
  Roles.schoolAdmin,
  Roles.rccOperator,
];

/** Synthetic CSV roster/guardian import create/preview/commit — school_admin only (SEC-005). */
export const IMPORT_MUTATION_ROLES: readonly string[] = [Roles.schoolAdmin];

/** P2-029 cancel — guardian (own request) or school_admin. Not rcc_operator. */
export const PICKUP_PLAN_CANCEL_ROLES: readonly string[] = [
  Roles.guardian,
  Roles.schoolAdmin,
];

/** P2-029 staff queue and history, including cancelled. */
export const PICKUP_PLAN_STAFF_READ_ROLES: readonly string[] = [
  Roles.schoolAdmin,
  Roles.rccOperator,
];

/** Import job read / preview — school_admin or RCC (ops visibility). */
export const IMPORT_READ_ROLES: readonly string[] = [
  Roles.schoolAdmin,
  Roles.rccOperator,
];

/**
 * Live session aggregate read (SSE events + snapshot) — staff live-board ops only (SEC-008 / P2-021b).
 * Excludes guardian (family-scoped Parent APIs) and device_adapter (observation ingest only).
 */
export const LIVE_SESSION_READ_ROLES: readonly string[] = [
  Roles.schoolAdmin,
  Roles.rccOperator,
  Roles.classroomStaff,
  Roles.pickupStaff,
  Roles.enhancedVerifier,
  Roles.exceptionOperator,
];

/** QR validate — enhanced_verifier or pickup_staff (validation ≠ consumption). */
export const QR_VALIDATE_ROLES: readonly string[] = [
  Roles.enhancedVerifier,
  Roles.pickupStaff,
];

/** Enhanced reserve/commit consumption — pickup_staff (cloud linearization). */
export const RELEASE_COMMIT_ROLES: readonly string[] = [Roles.pickupStaff];

/** Guardian create/revoke delegation for linked students. */
export const DELEGATION_MUTATION_ROLES: readonly string[] = [Roles.guardian];

/** Guardian list/get own delegations. */
export const DELEGATION_READ_ROLES: readonly string[] = [Roles.guardian];

/**
 * P2-031b exception/audit read and create.
 * Other staff roles are denied unless they also hold one of these.
 */
export const EXCEPTION_READ_ROLES: readonly string[] = [
  Roles.exceptionOperator,
  Roles.rccOperator,
  Roles.schoolAdmin,
];

export const EXCEPTION_CREATE_ROLES: readonly string[] = EXCEPTION_READ_ROLES;

/** Resolve is exception_operator only. rcc_operator must not resolve. */
export const EXCEPTION_RESOLVE_ROLES: readonly string[] = [Roles.exceptionOperator];

/** P2-048b: exception owner assign/reassign. school_admin or exception_operator only. */
export const EXCEPTION_OWNER_ASSIGN_ROLES: readonly string[] = [
  Roles.schoolAdmin,
  Roles.exceptionOperator,
];

export const AUDIT_READ_ROLES: readonly string[] = EXCEPTION_READ_ROLES;

/** Staff membership role writes are school_admin only. */
export const MEMBERSHIP_WRITE_ROLES: readonly string[] = [Roles.schoolAdmin];

