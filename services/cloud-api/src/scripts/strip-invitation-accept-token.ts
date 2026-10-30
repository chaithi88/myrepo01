import { openCloudDb } from '../db/client.js';
import { stripInvitationAcceptTokens } from '../db/cleanup/stripInvitationAcceptTokens.js';
import { stripDelegationClaimTokens } from '../db/cleanup/stripDelegationClaimTokens.js';

/**
 * P2-105 (NF-13) + P2-105b (NF-15): remove plaintext secrets from stored idempotency response bodies
 * written before the fixes:
 *   - acceptToken on POST /v1/invitations rows
 *   - claimToken  on POST /v1/delegations rows
 * Dry run by default: prints the matching row counts. --apply runs the two UPDATEs (idempotent; no DELETE;
 * only that one key changes on that one route). Not a migration; never auto-runs. Uses CLOUD_DB_DRIVER /
 * CLOUD_DATABASE_URL like the API, with migrate:false. Never run it on the demo or a real DB without the
 * operator's explicit approval.
 */
const apply = process.argv.includes('--apply');
const url = process.env.CLOUD_DATABASE_URL ?? '';
const redacted = url ? url.replace(/\/\/[^/?#]*@/, '//***@') : '(driver default)';

const db = await openCloudDb({ migrate: false });
try {
  const inv = await stripInvitationAcceptTokens(db, { dryRun: !apply });
  console.log(JSON.stringify({ task: 'P2-105', field: 'acceptToken', route: 'POST /v1/invitations', target: redacted, ...inv }));
  const del = await stripDelegationClaimTokens(db, { dryRun: !apply });
  console.log(JSON.stringify({ task: 'P2-105b', field: 'claimToken', route: 'POST /v1/delegations', target: redacted, ...del }));
  if (!apply) {
    console.log(`dry run: ${inv.matched + del.matched} row(s) would be updated; re-run with --apply to write`);
  }
} finally {
  await db.close();
}
