import type { FastifyRequest } from 'fastify';
import type { DbClient } from '../db/client.js';
import { ApiError } from '../util/errors.js';
import { getAuthMode, resolveBearerSubject } from './syntheticToken.js';

export interface ActorContext {
  actorId: string;
  tenantId: string;
  schoolId: string;
  roles: string[];
  displayName: string;
  /** Membership row version. Published on GET /v1/me as expectedVersion. */
  membershipVersion: number;
}

/**
 * Local synthetic auth (TASK-P2-018 / SEC-003 hardening).
 *
 * Default AUTH_MODE=signed-synthetic: Authorization Bearer must be an HS256
 * compact JWT (sub=app_user.id, aud, exp) signed with SYNTHETIC_AUTH_HMAC_SECRET.
 * Raw user-id Bearer is rejected (UNSIGNED_TOKEN_REJECTED).
 *
 * AUTH_MODE=legacy-user-id: emergency local debug only — accepts raw app_user.id.
 *
 * School scope REQUIRED via X-School-Id (never inferred from body alone for mutations).
 * Not production OIDC (ADR-006 remains proposed). Does not close SEC-003 for networked/pilot.
 */
export async function resolveActor(
  db: DbClient, req: FastifyRequest): Promise<ActorContext>  {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Authorization Bearer token required');
  }
  const rawBearer = auth.slice('Bearer '.length).trim();
  if (!rawBearer) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Empty bearer token');
  }

  const actorId = resolveBearerSubject(rawBearer);

  const schoolIdHeader = req.headers['x-school-id'];
  const schoolId = Array.isArray(schoolIdHeader) ? schoolIdHeader[0] : schoolIdHeader;
  if (!schoolId) {
    throw new ApiError(400, 'SCHOOL_SCOPE_REQUIRED', 'X-School-Id header is required');
  }

  const user = await db.get<{ id: string; display_name: string; deactivated_at: string | null }>(
    `SELECT id, display_name, deactivated_at FROM app_user WHERE id = ?`,
    [actorId],
  );
  if (!user || user.deactivated_at) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Unknown or deactivated synthetic actor');
  }

  // E17: malformed scope is the same opaque denial as an unknown school, not a pg uuid-cast 500.
  // Keep actor resolution/deactivation first; no role or membership semantics are changed.
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(schoolId)){
    throw new ApiError(403,'CROSS_SCHOOL_DENIED','Actor has no active membership for the requested school');
  }

  const membership = await db.get<{
    tenant_id: string;
    school_id: string;
    roles_json: string;
    deactivated_at: string | null;
    version: number | string | null;
  }>(
    `SELECT tenant_id, school_id, roles_json, deactivated_at, version FROM membership WHERE user_id = ? AND school_id = ?`,
    [actorId, schoolId],
  );

  if (!membership || membership.deactivated_at) {
    throw new ApiError(
      403,
      'CROSS_SCHOOL_DENIED',
      'Actor has no active membership for the requested school',
    );
  }

  const membershipVersion = Number(membership.version);
  if (!Number.isInteger(membershipVersion) || membershipVersion < 1) {
    throw new ApiError(500, 'INTERNAL', 'Membership row is missing a version');
  }

  return {
    actorId,
    tenantId: String(membership.tenant_id),
    schoolId: String(membership.school_id),
    roles: parseRoles(membership.roles_json),
    displayName: String(user.display_name),
    membershipVersion,
  };
}

/** Exported for logging / diagnostics — current auth mode label. */
export function describeAuthMode(): string {
  return getAuthMode();
}

function parseRoles(raw: unknown): string[]  {
  if (Array.isArray(raw)) return raw.map(String);
  if (raw == null) return [];
  const s = String(raw);
  try {
    const parsed = JSON.parse(s);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    /* PG text[] sometimes stringifies oddly */
  }
  // Postgres array literal: {a,b}
  if (s.startsWith('{') && s.endsWith('}')) {
    return s.slice(1, -1).split(',').map((x) => x.replace(/^"|"$/g, '').trim()).filter(Boolean);
  }
  return [];
}

export function requireIdempotencyKey(req: FastifyRequest): string  {
  const keyHeader = req.headers['idempotency-key'];
  const key = Array.isArray(keyHeader) ? keyHeader[0] : keyHeader;
  if (!key) {
    throw new ApiError(400, 'IDEMPOTENCY_KEY_MISSING', 'Idempotency-Key header is required');
  }
  return key;
}

export function assertNoBayFields(body: unknown): void  {
  if (!body || typeof body !== 'object') return;
  const o = body as Record<string, unknown>;
  if ('bayId' in o || 'pickupBay' in o || 'bayAssignment' in o) {
    throw new ApiError(400, 'BAY_FORBIDDEN', 'PRD-004: pickup-bay assignment fields are forbidden');
  }
}

/** E1 custody-text keys refused on write routes (same set as exceptions and session close/reopen). */
const CUSTODY_TEXT_KEYS = [
  'restrictionDetail',
  'custodyNarrative',
  'custodyText',
  'custodyDetail',
  'narrative',
] as const;

/** P2-056 (4a): reject custody text with 422 RESTRICTION_DETAIL_FORBIDDEN before any write. */
export function assertNoCustodyText(body: unknown): void {
  if (!body || typeof body !== 'object') return;
  const o = body as Record<string, unknown>;
  for (const key of CUSTODY_TEXT_KEYS) {
    if (key in o) {
      throw new ApiError(422, 'RESTRICTION_DETAIL_FORBIDDEN', 'Clients must not send custody text');
    }
  }
}

/**
 * Deny unless the actor holds at least one of the allowed roles (SEC-001).
 * Call after resolveActor; does not replace school-scope checks.
 */
export function requireRole(actor: ActorContext, allowed: readonly string[]): void {
  const have = new Set(actor.roles.map(String));
  if (allowed.some((r) => have.has(r))) return;
  throw new ApiError(
    403,
    'ROLE_DENIED',
    `Actor roles [${actor.roles.join(', ') || 'none'}] lack required role(s): ${allowed.join(' | ')}`,
  );
}
