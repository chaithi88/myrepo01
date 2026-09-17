/**
 * Security-owned executable model of the *proposed* Enhanced QR
 * reservation → cloud commit → releaseCommitId → physical handoff protocol
 * (specs/05, ADR-008). Not the production cloud-api implementation (RG-011 TBD).
 *
 * Fail closed on replay, scope confusion, role escalation, and stale auth.
 * Synthetic identifiers only.
 */

export type GrantState = 'active' | 'revoked' | 'expired' | 'consumed';

export type Role =
  | 'pickup_staff'
  | 'enhanced_verifier'
  | 'classroom_staff'
  | 'rcc_operator'
  | 'guardian'
  | 'device_adapter'
  | 'temporary_delegate';

export interface Grant {
  grantId: string;
  studentId: string;
  schoolId: string;
  sessionId: string;
  authorizationRevision: number;
  state: GrantState;
  presentationTokenHash: string;
  presentationExpiresAtMs: number;
}

export interface Reservation {
  reservationId: string;
  grantId: string;
  visitId: string;
  schoolId: string;
  sessionId: string;
  authorizationRevision: number;
  edgeEpoch: number;
  idempotencyKey: string;
  expiresAtMs: number;
  consumedByCommitId: string | null;
}

export interface ReleaseCommit {
  releaseCommitId: string;
  reservationId: string;
  grantId: string;
  schoolId: string;
  idempotencyKey: string;
}

export interface ProtocolStore {
  grants: Map<string, Grant>;
  reservations: Map<string, Reservation>;
  commitsByIdempotency: Map<string, ReleaseCommit>;
  commits: Map<string, ReleaseCommit>;
  physicalHandoffs: Set<string>;
  clockMs: number;
  activeEdgeEpoch: number;
}

export type ProtocolResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: string; message: string };

const VALIDATE_ROLES: Role[] = ['enhanced_verifier', 'pickup_staff'];
const COMMIT_ROLES: Role[] = ['pickup_staff'];
const HANDOFF_ROLES: Role[] = ['pickup_staff'];

export function createStore(clockMs = 1_000_000, activeEdgeEpoch = 1): ProtocolStore {
  return {
    grants: new Map(),
    reservations: new Map(),
    commitsByIdempotency: new Map(),
    commits: new Map(),
    physicalHandoffs: new Set(),
    clockMs,
    activeEdgeEpoch,
  };
}

export function putGrant(store: ProtocolStore, grant: Grant): void {
  store.grants.set(grant.grantId, { ...grant });
}

function requireRole(role: Role, allowed: Role[]): ProtocolResult<true> {
  if (!allowed.includes(role)) {
    return {
      ok: false,
      code: 'ROLE_DENIED',
      message: `Role '${role}' is not permitted for this operation`,
    };
  }
  return { ok: true, value: true };
}

/** Staff scan: validate presentation. Does NOT consume. */
export function validatePresentation(
  store: ProtocolStore,
  args: {
    role: Role;
    tokenHash: string;
    schoolId: string;
    sessionId: string;
  },
): ProtocolResult<{ grantId: string; state: GrantState }> {
  const roleGate = requireRole(args.role, VALIDATE_ROLES);
  if (!roleGate.ok) return roleGate;

  const grant = [...store.grants.values()].find((g) => g.presentationTokenHash === args.tokenHash);
  if (!grant) {
    return { ok: false, code: 'QR_UNKNOWN', message: 'Unknown presentation token' };
  }
  if (grant.schoolId !== args.schoolId || grant.sessionId !== args.sessionId) {
    return { ok: false, code: 'WRONG_SCOPE', message: 'Grant school/session mismatch' };
  }
  if (store.clockMs > grant.presentationExpiresAtMs) {
    return { ok: false, code: 'QR_EXPIRED', message: 'Presentation expired' };
  }
  if (grant.state === 'revoked') {
    return { ok: false, code: 'GRANT_REVOKED', message: 'Grant revoked' };
  }
  if (grant.state === 'expired') {
    return { ok: false, code: 'GRANT_EXPIRED', message: 'Grant expired' };
  }
  if (grant.state === 'consumed') {
    return { ok: false, code: 'ALREADY_CONSUMED', message: 'Grant already consumed' };
  }
  return { ok: true, value: { grantId: grant.grantId, state: grant.state } };
}

/** Edge obtains short-lived reservation (not consumption). */
export function reserveRelease(
  store: ProtocolStore,
  args: {
    role: Role;
    grantId: string;
    visitId: string;
    schoolId: string;
    sessionId: string;
    authorizationRevision: number;
    edgeEpoch: number;
    idempotencyKey: string;
    ttlMs?: number;
  },
): ProtocolResult<Reservation> {
  const roleGate = requireRole(args.role, COMMIT_ROLES);
  if (!roleGate.ok) return roleGate;

  if (args.edgeEpoch !== store.activeEdgeEpoch) {
    return { ok: false, code: 'STALE_EPOCH', message: 'Edge epoch mismatch' };
  }

  const grant = store.grants.get(args.grantId);
  if (!grant) return { ok: false, code: 'GRANT_UNKNOWN', message: 'Unknown grant' };
  if (grant.schoolId !== args.schoolId || grant.sessionId !== args.sessionId) {
    return { ok: false, code: 'WRONG_SCOPE', message: 'Reservation scope mismatch' };
  }
  if (grant.authorizationRevision !== args.authorizationRevision) {
    return {
      ok: false,
      code: 'STALE_AUTHORIZATION',
      message: 'Authorization revision mismatch',
    };
  }
  if (grant.state !== 'active') {
    return {
      ok: false,
      code: grant.state === 'consumed' ? 'ALREADY_CONSUMED' : 'GRANT_NOT_ACTIVE',
      message: `Grant state is ${grant.state}`,
    };
  }

  const reservation: Reservation = {
    reservationId: `res-${args.idempotencyKey}`,
    grantId: grant.grantId,
    visitId: args.visitId,
    schoolId: args.schoolId,
    sessionId: args.sessionId,
    authorizationRevision: args.authorizationRevision,
    edgeEpoch: args.edgeEpoch,
    idempotencyKey: args.idempotencyKey,
    expiresAtMs: store.clockMs + (args.ttlMs ?? 30_000),
    consumedByCommitId: null,
  };
  store.reservations.set(reservation.reservationId, reservation);
  return { ok: true, value: reservation };
}

/**
 * Cloud commit: linearization point. Serializes consume against revoke.
 * Idempotent on idempotencyKey.
 */
export function commitRelease(
  store: ProtocolStore,
  args: {
    role: Role;
    reservationId: string;
    schoolId: string;
    idempotencyKey: string;
  },
): ProtocolResult<ReleaseCommit> {
  const roleGate = requireRole(args.role, COMMIT_ROLES);
  if (!roleGate.ok) return roleGate;

  const existing = store.commitsByIdempotency.get(args.idempotencyKey);
  if (existing) {
    return { ok: true, value: existing };
  }

  const reservation = store.reservations.get(args.reservationId);
  if (!reservation) {
    return { ok: false, code: 'RESERVATION_UNKNOWN', message: 'Unknown reservation' };
  }
  if (reservation.schoolId !== args.schoolId) {
    return { ok: false, code: 'WRONG_SCOPE', message: 'Commit school mismatch' };
  }
  if (store.clockMs > reservation.expiresAtMs) {
    return { ok: false, code: 'RESERVATION_EXPIRED', message: 'Reservation expired' };
  }
  if (reservation.consumedByCommitId) {
    return { ok: false, code: 'ALREADY_CONSUMED', message: 'Reservation already committed' };
  }

  const grant = store.grants.get(reservation.grantId);
  if (!grant) return { ok: false, code: 'GRANT_UNKNOWN', message: 'Unknown grant' };
  if (grant.state === 'revoked') {
    return { ok: false, code: 'GRANT_REVOKED', message: 'Revocation won before commit' };
  }
  if (grant.state === 'consumed') {
    return { ok: false, code: 'ALREADY_CONSUMED', message: 'Grant already consumed' };
  }
  if (grant.state !== 'active') {
    return { ok: false, code: 'GRANT_NOT_ACTIVE', message: `Grant state ${grant.state}` };
  }
  if (grant.authorizationRevision !== reservation.authorizationRevision) {
    return { ok: false, code: 'STALE_AUTHORIZATION', message: 'Revision changed before commit' };
  }

  // Linearization: consume grant + bind reservation
  grant.state = 'consumed';
  const commit: ReleaseCommit = {
    releaseCommitId: `commit-${args.idempotencyKey}`,
    reservationId: reservation.reservationId,
    grantId: grant.grantId,
    schoolId: args.schoolId,
    idempotencyKey: args.idempotencyKey,
  };
  reservation.consumedByCommitId = commit.releaseCommitId;
  store.commits.set(commit.releaseCommitId, commit);
  store.commitsByIdempotency.set(args.idempotencyKey, commit);
  return { ok: true, value: commit };
}

export function revokeGrant(store: ProtocolStore, grantId: string): ProtocolResult<Grant> {
  const grant = store.grants.get(grantId);
  if (!grant) return { ok: false, code: 'GRANT_UNKNOWN', message: 'Unknown grant' };
  if (grant.state === 'consumed') {
    return {
      ok: false,
      code: 'ALREADY_COMMITTED',
      message: 'Cannot revoke after release commit; alert staff if handoff pending',
    };
  }
  grant.state = 'revoked';
  return { ok: true, value: grant };
}

/** Physical handoff is separate from electronic authorization (INV-06). */
export function confirmPhysicalHandoff(
  store: ProtocolStore,
  args: { role: Role; releaseCommitId: string; schoolId: string },
): ProtocolResult<{ releaseCommitId: string }> {
  const roleGate = requireRole(args.role, HANDOFF_ROLES);
  if (!roleGate.ok) return roleGate;

  const commit = store.commits.get(args.releaseCommitId);
  if (!commit) {
    return { ok: false, code: 'RELEASE_COMMIT_UNKNOWN', message: 'Unknown releaseCommitId' };
  }
  if (commit.schoolId !== args.schoolId) {
    return { ok: false, code: 'WRONG_SCOPE', message: 'Handoff school mismatch' };
  }
  if (store.physicalHandoffs.has(args.releaseCommitId)) {
    return { ok: true, value: { releaseCommitId: args.releaseCommitId } }; // idempotent
  }
  store.physicalHandoffs.add(args.releaseCommitId);
  return { ok: true, value: { releaseCommitId: args.releaseCommitId } };
}

export function advanceClock(store: ProtocolStore, byMs: number): void {
  store.clockMs += byMs;
}
