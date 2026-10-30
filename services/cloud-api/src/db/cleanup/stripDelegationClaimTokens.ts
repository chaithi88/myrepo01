import type { DbClient } from '../types.js';
import type { StripResult } from './stripInvitationAcceptTokens.js';

/**
 * P2-105b (Security NF-15) cleanup of rows written before the fix: POST /v1/delegations stored its
 * full 201 body, including the plaintext claimToken, in idempotency_record.response_body.
 *
 * One idempotent UPDATE that removes only the `claimToken` key from response_body, only on
 * route 'POST /v1/delegations'. No DELETE. No other column or JSON field changes (claimExpiresAt stays).
 * A re-run matches and changes 0 rows. Claims are unaffected: delegation_claim.token_hash is separate.
 *   pg / PGlite (JSONB): response_body = response_body - 'claimToken'
 *   sqlite (TEXT JSON):  response_body = json_remove(response_body, '$.claimToken')
 * dryRun: only counts the matching rows. Throwaway/synthetic DBs only unless an operator approves.
 */
export const DELEGATION_CREATE_ROUTE = 'POST /v1/delegations';

function whereSql(db: DbClient): string {
  return db.driver === 'sqljs'
    ? `route = ? AND response_body IS NOT NULL
       AND (CASE WHEN json_valid(response_body) THEN json_type(response_body, '$.claimToken') END) IS NOT NULL`
    : `route = ? AND response_body IS NOT NULL AND (response_body -> 'claimToken') IS NOT NULL`;
}

export async function stripDelegationClaimTokens(db: DbClient, opts: { dryRun: boolean }): Promise<StripResult> {
  const where = whereSql(db);
  const row = await db.get<{ n: number | string }>(
    `SELECT COUNT(*) AS n FROM idempotency_record WHERE ${where}`,
    [DELEGATION_CREATE_ROUTE],
  );
  const matched = Number(row?.n ?? 0);
  if (opts.dryRun || matched === 0) return { driver: db.driver, dryRun: opts.dryRun, matched, updated: 0 };
  const set =
    db.driver === 'sqljs'
      ? `response_body = json_remove(response_body, '$.claimToken')`
      : `response_body = response_body - 'claimToken'`;
  const res = await db.run(`UPDATE idempotency_record SET ${set} WHERE ${where}`, [DELEGATION_CREATE_ROUTE]);
  return { driver: db.driver, dryRun: false, matched, updated: Number(res.changes) };
}
