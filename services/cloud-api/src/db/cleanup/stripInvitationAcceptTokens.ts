import type { DbClient } from '../types.js';

/**
 * P2-105 (Security NF-13) cleanup of rows written before the fix: POST /v1/invitations stored its
 * full 201 body, including the plaintext acceptToken, in idempotency_record.response_body.
 *
 * One idempotent UPDATE that removes only the `acceptToken` key from response_body, only on
 * route 'POST /v1/invitations'. No DELETE. No other column or JSON field changes. A re-run matches
 * and changes 0 rows. Acceptance is unaffected: guardian_invitation.accept_token_hash is separate.
 *   pg / PGlite (JSONB): response_body = response_body - 'acceptToken'
 *   sqlite (TEXT JSON):  response_body = json_remove(response_body, '$.acceptToken')
 * dryRun: only counts the matching rows.
 */
export const INVITATION_CREATE_ROUTE = 'POST /v1/invitations';

export interface StripResult {
  driver: string;
  dryRun: boolean;
  matched: number;
  updated: number;
}

function whereSql(db: DbClient): string {
  return db.driver === 'sqljs'
    ? `route = ? AND response_body IS NOT NULL
       AND (CASE WHEN json_valid(response_body) THEN json_type(response_body, '$.acceptToken') END) IS NOT NULL`
    : `route = ? AND response_body IS NOT NULL AND (response_body -> 'acceptToken') IS NOT NULL`;
}

export async function stripInvitationAcceptTokens(db: DbClient, opts: { dryRun: boolean }): Promise<StripResult> {
  const where = whereSql(db);
  const row = await db.get<{ n: number | string }>(
    `SELECT COUNT(*) AS n FROM idempotency_record WHERE ${where}`,
    [INVITATION_CREATE_ROUTE],
  );
  const matched = Number(row?.n ?? 0);
  if (opts.dryRun || matched === 0) return { driver: db.driver, dryRun: opts.dryRun, matched, updated: 0 };
  const set =
    db.driver === 'sqljs'
      ? `response_body = json_remove(response_body, '$.acceptToken')`
      : `response_body = response_body - 'acceptToken'`;
  const res = await db.run(`UPDATE idempotency_record SET ${set} WHERE ${where}`, [INVITATION_CREATE_ROUTE]);
  return { driver: db.driver, dryRun: false, matched, updated: Number(res.changes) };
}
