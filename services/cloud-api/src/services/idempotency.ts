import type { DbClient } from '../db/client.js';
import { sha256 } from '../util/hash.js';
import { ApiError } from '../util/errors.js';

export interface IdempotentResult {
  replay: boolean;
  status: number;
  body: unknown;
}

export async function beginIdempotent(
  db: DbClient,
  opts: {
    actorId: string;
    route: string;
    target: string;
    key: string;
    requestBody: unknown;
  },
): Promise<IdempotentResult | null> {
  const requestHash = sha256(JSON.stringify(opts.requestBody ?? null));
  const existing = await db.get<{
    request_hash: string;
    response_status: number;
    response_body: string | null;
  }>(
    `SELECT request_hash, response_status, response_body FROM idempotency_record
     WHERE actor_id = ? AND route = ? AND target = ? AND key = ?`,
    [opts.actorId, opts.route, opts.target, opts.key],
  );

  if (!existing) return null;

  if (String(existing.request_hash) !== requestHash) {
    throw new ApiError(
      409,
      'IDEMPOTENCY_KEY_REUSE',
      'Idempotency-Key was reused with a different request body',
    );
  }

  return {
    replay: true,
    status: Number(existing.response_status),
    body: existing.response_body == null
      ? null
      : typeof existing.response_body === 'string'
        ? JSON.parse(existing.response_body)
        : existing.response_body,
  };
}

export async function completeIdempotent(
  db: DbClient,
  opts: {
    actorId: string;
    route: string;
    target: string;
    key: string;
    requestBody: unknown;
    status: number;
    body: unknown;
  },
): Promise<void> {
  const requestHash = sha256(JSON.stringify(opts.requestBody ?? null));
  await db.run(
    `INSERT INTO idempotency_record
      (actor_id, route, target, key, request_hash, response_status, response_body)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.actorId,
      opts.route,
      opts.target,
      opts.key,
      requestHash,
      opts.status,
      JSON.stringify(opts.body),
    ],
  );
}

/**
 * P2-088 NF-8: like completeIdempotent, but a concurrent request that already stored a record for the
 * same (actor, route, target, key) never becomes a 500. Same request hash → the stored body is returned
 * with replay:true (existing replay convention, beginIdempotent above); different hash → 409
 * IDEMPOTENCY_KEY_REUSE. Returns { status, body } to send.
 */
export async function completeIdempotentOrReplay(
  db: DbClient,
  opts: { actorId: string; route: string; target: string; key: string; requestBody: unknown; status: number; body: unknown },
): Promise<{ status: number; body: unknown }> {
  const requestHash = sha256(JSON.stringify(opts.requestBody ?? null));
  const res = await db.run(
    `INSERT INTO idempotency_record
      (actor_id, route, target, key, request_hash, response_status, response_body)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (actor_id, route, target, key) DO NOTHING`,
    [opts.actorId, opts.route, opts.target, opts.key, requestHash, opts.status, JSON.stringify(opts.body)],
  );
  if (Number(res.changes) === 1) return { status: opts.status, body: opts.body };
  const stored = await beginIdempotent(db, opts); // throws IDEMPOTENCY_KEY_REUSE on a different body
  if (!stored) return { status: opts.status, body: opts.body };
  const b = stored.body && typeof stored.body === 'object' && !Array.isArray(stored.body) && stored.status === 200
    ? { ...(stored.body as Record<string, unknown>), replay: true }
    : stored.body;
  return { status: stored.status, body: b };
}
