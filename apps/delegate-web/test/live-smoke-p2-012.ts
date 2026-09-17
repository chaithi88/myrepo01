/**
 * Live smoke against cloud-api (P2-012 approve-before-mint).
 * Run: CLOUD_API_URL=http://127.0.0.1:4012 node --import tsx apps/delegate-web/test/live-smoke-p2-012.ts
 */
import { CloudClaimClient } from '../src/api/cloudClaimClient.ts';
import { DelegateApiError } from '../src/api/errors.ts';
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
    'resolve',
    snap.outcome,
    snap.source,
    'presentation=',
    snap.presentation,
    'accessApproved=',
    snap.accessApproved,
  );
  if (snap.outcome !== 'eligible') {
    throw new Error('expected eligible resolve');
  }
  if (snap.presentation) {
    throw new Error('resolve must NOT mint — presentation should be null');
  }

  // Raw mint without approve → 403 ACCESS_NOT_APPROVED (when seed not yet approved)
  if (!snap.accessApproved) {
    try {
      await api.mintPresentationRaw('synth-claim-jordan');
      throw new Error('mint without approve should have failed');
    } catch (err) {
      if (!(err instanceof DelegateApiError) || err.code !== 'ACCESS_NOT_APPROVED') {
        throw err;
      }
      console.log('mint-without-approve', 'ACCESS_NOT_APPROVED', 'ok');
    }
  } else {
    console.log(
      'mint-without-approve',
      'skipped',
      '(server already has access_approved_at on seed)',
    );
  }

  const approved = snap.presentation
    ? snap
    : await api.approveAccessStep('synth-claim-jordan');
  console.log(
    'approve+mint',
    'accessApproved=',
    approved.accessApproved,
    'mockMint=',
    approved.presentation?.mockMint,
    'hasOpaque=',
    Boolean(approved.presentation?.opaqueToken),
    'childLabel=',
    approved.childLabel,
  );
  if (
    !approved.accessApproved ||
    !approved.presentation ||
    approved.presentation.mockMint
  ) {
    throw new Error('approve should mint live presentation with mockMint=false');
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
