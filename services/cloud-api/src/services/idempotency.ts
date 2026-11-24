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
  opts: { actorId: string; route: string; target: string; key: string; requestBody: unknown; status: number; body: unknown; beforeReplay?: (body:unknown)=>Promise<void> },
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
  if(opts.beforeReplay)await opts.beforeReplay(stored.body);
  const b = stored.body && typeof stored.body === 'object' && !Array.isArray(stored.body) && stored.status === 200
    ? { ...(stored.body as Record<string, unknown>), replay: true }
    : stored.body;
  return { status: stored.status, body: b };
}

/** P2-110: internal signal that another request already stored a record for this key (rolls the create back). */
class IdempotencyKeyTaken extends Error {}

/** pg 23505 / sqlite UNIQUE — a domain unique or the idempotency primary key, never an ApiError. */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (!e) return false;
  if (String(e.code ?? '') === '23505') return true;
  return /UNIQUE constraint failed|duplicate key value violates unique constraint/i.test(String(e.message ?? ''));
}

async function waitForPriorIdempotency(
  db: DbClient,
  opts: { actorId: string; route: string; target: string; key: string; requestBody: unknown },
): Promise<{ status: number; body: unknown } | null> {
  const delays = [0, 10, 25, 50, 80, 120, 200, 300];
  let prior: { status: number; body: unknown } | null = null;
  for (const ms of delays) {
    if (ms) await new Promise((r) => setTimeout(r, ms));
    prior = await beginIdempotent(db, opts); // throws 409 IDEMPOTENCY_KEY_REUSE on a different body
    if (prior) return prior;
  }
  return prior;
}

/**
 * P2-110: run a create and store its idempotency record in ONE transaction. The record is inserted with
 * ON CONFLICT DO NOTHING after the create's writes; if another request with the same (actor, route, target, key)
 * stored a record first (pg: this insert waits for that transaction and then matches 0 rows; sqlite/PGlite:
 * transactions are serialized), this request's writes are rolled back and it returns what that record says:
 * same request body -> the stored status/body (the existing replay convention, beginIdempotent); different body
 * -> 409 IDEMPOTENCY_KEY_REUSE. So same-key concurrency creates exactly one row set and never surfaces the
 * primary-key violation as a 5xx. `toStored` maps the response to what may be persisted (e.g. strip secrets).
 */
export async function createIdempotentInTx<T>(
  db: DbClient,
  opts: { actorId: string; route: string; target: string; key: string; requestBody: unknown; status: number; beforeReplay?: (body:unknown)=>Promise<void> },
  create: () => Promise<T>,
  toStored: (created: T) => unknown,
): Promise<{ status: number; body: unknown; replay: boolean }> {
  const requestHash = sha256(JSON.stringify(opts.requestBody ?? null));
  try {
    const created = await db.transaction(async () => {
      const result = await create();
      const res = await db.run(
        `INSERT INTO idempotency_record
          (actor_id, route, target, key, request_hash, response_status, response_body)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (actor_id, route, target, key) DO NOTHING`,
        [opts.actorId, opts.route, opts.target, opts.key, requestHash, opts.status, JSON.stringify(toStored(result))],
      );
      if (Number(res.changes) !== 1) throw new IdempotencyKeyTaken();
      return result;
    });
    return { status: opts.status, body: created, replay: false };
  } catch (err) {
    // P2-123l NF-24 residual: the loser can hit a domain unique (invitation one-open, dismissal
    // per student/session) before the idempotency ON CONFLICT, which used to surface as 500.
    // Roll back (already aborted), wait for the winner's record, and replay it. A unique with
    // no record for this key is left as-is (different-key conflict). No new advisory lock, so
    // NF-20 student-lock-first ordering is unchanged.
    if (!(err instanceof IdempotencyKeyTaken) && !isUniqueViolation(err)) throw err;
    const prior = await waitForPriorIdempotency(db, opts);
    if (!prior) {
      if (err instanceof IdempotencyKeyTaken) {
        throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'A concurrent request with this Idempotency-Key did not complete; retry');
      }
      throw err;
    }
    if(opts.beforeReplay)await opts.beforeReplay(prior.body);
    return { status: prior.status, body: prior.body, replay: true };
  }
}
