/**
 * Optional live smoke against cloud-api (P2-011).
 * Run: CLOUD_API_URL=http://127.0.0.1:4011 node --import tsx apps/delegate-web/test/live-smoke-p2-011.ts
 */
import { CloudClaimClient } from '../src/api/cloudClaimClient.ts';
import { SEED_IDS } from '../src/api/seedIds.ts';

async function main() {
  const baseUrl = process.env.CLOUD_API_URL ?? 'http://127.0.0.1:4000';
  const api = new CloudClaimClient({
    baseUrl,
    schoolId: SEED_IDS.schoolOak,
    guardianActorId: SEED_IDS.userOakGuardianAvery,
    presentationTtlMs: 60_000,
  });

  const ok = await api.health();
  console.log('health', ok);
  if (!ok) {
    console.error('cloud-api unreachable — skip live smoke');
    process.exit(2);
  }

  const snap = await api.resolveClaim('synth-claim-jordan');
  console.log(
    'resolve+mint',
    snap.outcome,
    snap.source,
    'mockMint=',
    snap.presentation?.mockMint,
    'hasOpaque=',
    Boolean(snap.presentation?.opaqueToken),
  );
  if (snap.outcome !== 'eligible' || !snap.presentation || snap.presentation.mockMint) {
    throw new Error('expected live eligible presentation with mockMint=false');
  }

  const approved = await api.approveAccessStep('synth-claim-jordan');
  console.log(
    'approve',
    'accessApproved=',
    approved.accessApproved,
    'childLabel=',
    approved.childLabel,
    'keptPresentation=',
    Boolean(approved.presentation),
  );
  if (!approved.accessApproved || !approved.presentation) {
    throw new Error('approve should keep presentation and set accessApproved');
  }

  const old = approved.presentation.opaqueToken;
  const renewed = await api.renewPresentation('synth-claim-jordan', old);
  console.log(
    'renew',
    'keyVersion=',
    renewed.presentation?.keyVersion,
    'rotated=',
    renewed.presentation?.opaqueToken !== old,
  );
  if (!renewed.presentation || renewed.presentation.opaqueToken === old) {
    throw new Error('renew must rotate opaque');
  }

  const v = await api.validatePresentation!(
    renewed.presentation.opaqueToken,
    SEED_IDS.visitOakEnhanced,
  );
  console.log('validate', 'valid=', v.valid, 'consumed=', v.consumed, 'reason=', v.reasonCode);
  if (!v.valid || v.consumed) {
    throw new Error('validate should succeed and not consume');
  }

  console.log('LIVE_SMOKE_OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
