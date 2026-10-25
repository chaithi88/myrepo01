import { openCloudDb } from '../db/client.js';
import { stripInvitationAcceptTokens } from '../db/cleanup/stripInvitationAcceptTokens.js';

/**
 * P2-105 (NF-13): remove the plaintext acceptToken from stored POST /v1/invitations idempotency
 * response bodies (rows written before the fix). Dry run by default: prints the matching row count.
 * --apply runs the single UPDATE (idempotent; no DELETE; only the acceptToken key changes).
 * Not a migration; never auto-runs. Uses CLOUD_DB_DRIVER / CLOUD_DATABASE_URL like the API, with
 * migrate:false. Run against a real DB only with the operator's explicit approval.
 */
const apply = process.argv.includes('--apply');
const url = process.env.CLOUD_DATABASE_URL ?? '';
const redacted = url ? url.replace(/\/\/[^/?#]*@/, '//***@') : '(driver default)';

const db = await openCloudDb({ migrate: false });
try {
  const r = await stripInvitationAcceptTokens(db, { dryRun: !apply });
  console.log(JSON.stringify({ task: 'P2-105', target: redacted, ...r }));
  if (!apply) console.log(`dry run: ${r.matched} row(s) would be updated; re-run with --apply to write`);
} finally {
  await db.close();
}
