/**
 * Live smoke: parent-web CloudGuardianApi against tip cloud-api signed-synthetic (P2-019).
 * Run: CLOUD_API_URL=http://127.0.0.1:4019 node --import tsx apps/parent-web/test/live-smoke-p2-019.ts
 */
import { mintSyntheticToken } from '@rideguard/api-client';
import { CloudGuardianApi } from '../src/api/cloudClient.ts';
import { SEED_IDS } from '../src/api/demoActors.ts';

async function main() {
  const baseUrl = process.env.CLOUD_API_URL ?? 'http://127.0.0.1:4000';
  const schoolId = SEED_IDS.schoolOak;
  const actorId = SEED_IDS.guardianAvery;

  // Negative: raw still rejected on this host
  const raw = await fetch(`${baseUrl}/v1/me`, {
    headers: {
      Authorization: `Bearer ${actorId}`,
      'X-School-Id': schoolId,
    },
  });
  const rawBody = (await raw.json()) as { code?: string };
  if (raw.status !== 401 || rawBody.code !== 'UNSIGNED_TOKEN_REJECTED') {
    throw new Error(`expected UNSIGNED_TOKEN_REJECTED, got ${raw.status} ${JSON.stringify(rawBody)}`);
  }
  console.log('raw_reject_ok', rawBody.code);

  const helperToken = mintSyntheticToken(actorId);
  const helperMe = await fetch(`${baseUrl}/v1/me`, {
    headers: {
      Authorization: `Bearer ${helperToken}`,
      'X-School-Id': schoolId,
    },
  });
  if (!helperMe.ok) throw new Error(`helper me failed ${helperMe.status}`);
  console.log('helper_me_ok', await helperMe.json());

  const api = new CloudGuardianApi({
    baseUrl,
    actorId,
    schoolId,
    schoolDate: SEED_IDS.seedSchoolDate,
  });
  if (!(await api.health())) throw new Error('health failed');
  const me = await api.getMe();
  if (me.actorId !== actorId) throw new Error(`actor mismatch ${me.actorId}`);
  const snap = await api.getToday(schoolId, { schoolDate: SEED_IDS.seedSchoolDate });
  if (!snap) throw new Error('today null');
  console.log('cloud_client_ok', {
    displayName: me.displayName,
    schoolDate: snap.schoolDate,
    children: snap.children.map((c) => c.displayName),
    dataSource: snap.dataSource,
  });
  console.log('PARENT_LIVE_SMOKE_OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
