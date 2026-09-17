import type { FastifyRequest } from 'fastify';
import type { SqliteDb } from '../db/client.js';
import { ApiError } from '../util/errors.js';

export interface ActorContext {
  actorId: string;
  tenantId: string;
  schoolId: string;
  roles: string[];
  displayName: string;
}

/**
 * Local synthetic auth: Authorization Bearer = app_user id.
 * School scope REQUIRED via X-School-Id (never inferred from body alone for mutations).
 */
export function resolveActor(db: SqliteDb, req: FastifyRequest): ActorContext {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Authorization Bearer token required');
  }
  const actorId = auth.slice('Bearer '.length).trim();
  if (!actorId) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Empty bearer token');
  }

  const schoolIdHeader = req.headers['x-school-id'];
  const schoolId = Array.isArray(schoolIdHeader) ? schoolIdHeader[0] : schoolIdHeader;
  if (!schoolId) {
    throw new ApiError(400, 'SCHOOL_SCOPE_REQUIRED', 'X-School-Id header is required');
  }

  const user = db.get<{ id: string; display_name: string; deactivated_at: string | null }>(
    `SELECT id, display_name, deactivated_at FROM app_user WHERE id = ?`,
    [actorId],
  );
  if (!user || user.deactivated_at) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Unknown or deactivated synthetic actor');
  }

  const membership = db.get<{
    tenant_id: string;
    school_id: string;
    roles_json: string;
    deactivated_at: string | null;
  }>(
    `SELECT tenant_id, school_id, roles_json, deactivated_at FROM membership WHERE user_id = ? AND school_id = ?`,
    [actorId, schoolId],
  );

  if (!membership || membership.deactivated_at) {
    throw new ApiError(
      403,
      'CROSS_SCHOOL_DENIED',
      'Actor has no active membership for the requested school',
    );
  }

  return {
    actorId,
    tenantId: String(membership.tenant_id),
    schoolId: String(membership.school_id),
    roles: JSON.parse(String(membership.roles_json)) as string[],
    displayName: String(user.display_name),
  };
}

export function requireIdempotencyKey(req: FastifyRequest): string {
  const keyHeader = req.headers['idempotency-key'];
  const key = Array.isArray(keyHeader) ? keyHeader[0] : keyHeader;
  if (!key) {
    throw new ApiError(400, 'IDEMPOTENCY_KEY_MISSING', 'Idempotency-Key header is required');
  }
  return key;
}

export function assertNoBayFields(body: unknown): void {
  if (!body || typeof body !== 'object') return;
  const o = body as Record<string, unknown>;
  if ('bayId' in o || 'pickupBay' in o || 'bayAssignment' in o) {
    throw new ApiError(400, 'BAY_FORBIDDEN', 'PRD-004: pickup-bay assignment fields are forbidden');
  }
}
