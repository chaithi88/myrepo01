import type { SqliteDb } from '../db/client.js';
import { sha256 } from '../util/hash.js';
import { ApiError } from '../util/errors.js';

export interface IdempotentResult {
  replay: boolean;
  status: number;
  body: unknown;
}

export function beginIdempotent(
  db: SqliteDb,
  opts: {
    actorId: string;
    route: string;
    target: string;
    key: string;
    requestBody: unknown;
  },
): IdempotentResult | null {
  const requestHash = sha256(JSON.stringify(opts.requestBody ?? null));
  const existing = db.get<{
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
    body: existing.response_body ? JSON.parse(String(existing.response_body)) : null,
  };
}

export function completeIdempotent(
  db: SqliteDb,
  opts: {
    actorId: string;
    route: string;
    target: string;
    key: string;
    requestBody: unknown;
    status: number;
    body: unknown;
  },
): void {
  const requestHash = sha256(JSON.stringify(opts.requestBody ?? null));
  db.run(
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
