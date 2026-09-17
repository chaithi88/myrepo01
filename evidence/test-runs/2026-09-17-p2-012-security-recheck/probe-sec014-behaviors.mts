/**
 * Independent Security probe — P2-012 / SEC-014 re-check.
 * Synthetic Fastify inject only. No G1.
 */
import { openCloudDb } from '/workspace/rideguard-wt-security-sec014-final/services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture } from '/workspace/rideguard-wt-security-sec014-final/services/cloud-api/src/db/seed.ts';
import { IDS } from '/workspace/rideguard-wt-security-sec014-final/services/cloud-api/src/db/ids.ts';
import { buildApp } from '/workspace/rideguard-wt-security-sec014-final/services/cloud-api/src/app.ts';
import { claimsRateLimiter } from '/workspace/rideguard-wt-security-sec014-final/services/cloud-api/src/util/claimsRateLimit.ts';

const results: Record<string, unknown> = {};

async function main() {
  const db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  const app = await buildApp(db);
  await app.ready();

  process.env.CLAIMS_RATE_LIMIT_WINDOW_MS = '1000';
  process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM = '3';
  process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '100';
  delete process.env.CLAIMS_RATE_LIMIT_DISABLED;
  claimsRateLimiter.reset();
  let fakeNow = 5_000_000;
  claimsRateLimiter.setNow(() => fakeNow);

  const claimUrl = `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}`;
  const burst: number[] = [];
  for (let i = 0; i < 3; i++) {
    burst.push((await app.inject({ method: 'GET', url: claimUrl })).statusCode);
  }
  const limited = await app.inject({ method: 'GET', url: claimUrl });
  results.rateLimit = {
    burstStatuses: burst,
    limitedStatus: limited.statusCode,
    limitedCode: (limited.json() as { code?: string })?.code,
    retryAfter: limited.headers['retry-after'],
    pass:
      burst.every((s) => s === 200) &&
      limited.statusCode === 429 &&
      (limited.json() as { code?: string })?.code === 'RATE_LIMITED' &&
      Number(limited.headers['retry-after']) >= 1,
  };

  fakeNow += 1001;
  const recovered = await app.inject({ method: 'GET', url: claimUrl });
  results.rateLimitRecovery = {
    status: recovered.statusCode,
    pass: recovered.statusCode === 200,
  };

  claimsRateLimiter.reset();
  process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM = '200';
  process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '200';
  await db.run(`UPDATE delegation_claim SET access_approved_at = NULL WHERE id = ?`, [
    IDS.claimJordanLive,
  ]);

  const denied = await app.inject({
    method: 'POST',
    url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
    headers: { 'content-type': 'application/json' },
    payload: {},
  });
  results.possessionDenied = {
    status: denied.statusCode,
    code: (denied.json() as { code?: string })?.code,
    pass:
      denied.statusCode === 403 &&
      (denied.json() as { code?: string })?.code === 'ACCESS_NOT_APPROVED',
  };

  const approve = await app.inject({
    method: 'POST',
    url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
  });
  const mint = await app.inject({
    method: 'POST',
    url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
    headers: { 'content-type': 'application/json' },
    payload: {},
  });
  const minted = mint.json() as {
    presentation?: { mockMint?: boolean; opaqueToken?: string } | null;
  };
  results.approveThenMint = {
    approveStatus: approve.statusCode,
    accessApproved: (approve.json() as { accessApproved?: boolean })?.accessApproved,
    mintStatus: mint.statusCode,
    mockMint: minted?.presentation?.mockMint,
    pass:
      approve.statusCode === 200 &&
      (approve.json() as { accessApproved?: boolean })?.accessApproved === true &&
      mint.statusCode === 200 &&
      minted?.presentation?.mockMint === false,
  };

  results.claimInUrlPath = {
    routePattern: '/v1/claims/:claimToken',
    acceptedResidual: true,
    note: 'Credential remains path segment; mitigated by Referrer-Policy no-referrer on /d/*',
  };

  const { createDelegateApi } = await import(
    '/workspace/rideguard-wt-security-sec014-final/apps/delegate-web/src/api/client.ts'
  );
  const { CloudClaimClient } = await import(
    '/workspace/rideguard-wt-security-sec014-final/apps/delegate-web/src/api/cloudClaimClient.ts'
  );
  const forced = await createDelegateApi('cloud');
  results.liveClientSpotCheck = {
    resolvedMode: forced.resolvedMode,
    isCloudClaimClient: forced.api instanceof CloudClaimClient,
    resolveMintsBeforeApprove:
      'CloudClaimClient.resolveClaim still calls mintPresentation after eligible GET (client order residual; Backend returns 403 until approve)',
    pass: forced.resolvedMode === 'cloud' && forced.api instanceof CloudClaimClient,
  };

  const rl = results.rateLimit as { pass: boolean };
  const rlr = results.rateLimitRecovery as { pass: boolean };
  const pd = results.possessionDenied as { pass: boolean };
  const atm = results.approveThenMint as { pass: boolean };
  const lc = results.liveClientSpotCheck as { pass: boolean };
  const allPass = rl.pass && rlr.pass && pd.pass && atm.pass && lc.pass;

  results.overall = allPass ? 'PASS' : 'FAIL';
  console.log(JSON.stringify(results, null, 2));

  await app.close();
  await db.close();
  process.exit(allPass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
