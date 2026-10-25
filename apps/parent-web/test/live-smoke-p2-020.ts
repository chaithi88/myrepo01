/**
 * Live smoke: Avery→Jordan Parent APIs against tip cloud-api (P2-020).
 * Run: CLOUD_API_URL=http://127.0.0.1:4000 node --import tsx apps/parent-web/test/live-smoke-p2-020.ts
 */
import { CloudGuardianApi } from '../src/api/cloudClient.ts';
import { SEED_IDS, syntheticFixtureSchoolDate } from '../src/api/demoActors.ts';

async function main() {
  const baseUrl = process.env.CLOUD_API_URL ?? 'http://127.0.0.1:4000';
  const schoolId = SEED_IDS.schoolOak;
  const actorId = SEED_IDS.guardianAvery;
  const schoolDate = process.env.SCHOOL_DATE ?? syntheticFixtureSchoolDate();

  const api = new CloudGuardianApi({ baseUrl, actorId, schoolId, schoolDate });
  if (!(await api.health())) throw new Error('health failed');

  const me = await api.getMe();
  if (me.actorId !== actorId) throw new Error(`actor mismatch ${me.actorId}`);

  const snap = await api.getToday(schoolId, { schoolDate });
  if (!snap) throw new Error('today null');
  const jordan = snap.children.find((c) => c.studentId === SEED_IDS.studentJordan);
  if (!jordan) throw new Error('Jordan missing from Today');

  const plans = await api.listPickupPlans!({ schoolDate });
  if (!plans.plans.some((p) => p.studentId === SEED_IDS.studentJordan)) {
    throw new Error('Jordan pickup plan missing');
  }

  const change = await api.createPlanChangeRequest!(SEED_IDS.studentJordan, {
    toMethod: 'bus',
    schoolDate,
    reason: 'P2-020 live smoke bus→school review',
  });
  if (change.changeRequest.disposition !== 'pending_school_review') {
    throw new Error(`expected pending_school_review got ${change.changeRequest.disposition}`);
  }

  const dels = await api.listDelegations!({ schoolDate });
  const seeded = dels.delegations.find((d) => d.delegationId === SEED_IDS.delegationJordanActive);

  const created = await api.createDelegation!({
    studentId: SEED_IDS.studentJordan,
    schoolDate,
    windowStart: new Date().toISOString(),
    windowEnd: new Date(Date.now() + 3 * 3600_000).toISOString(),
    delegateName: 'Pat Delegate LiveSmoke',
    delegateContact: '+15555550222',
    consentAcknowledged: true,
  });
  if (!created.claimToken) throw new Error('create missing claimToken');
  if (created.parentStatus !== 'completed' || created.state !== 'active') {
    throw new Error(`unexpected create status state=${created.state} parent=${created.parentStatus}`);
  }

  const claimRes = await fetch(`${baseUrl}/v1/claims/${encodeURIComponent(created.claimToken)}`);
  if (!claimRes.ok) throw new Error(`claim resolve failed ${claimRes.status}`);
  const claimBody = (await claimRes.json()) as { outcome?: string };

  console.log(
    JSON.stringify(
      {
        me: me.displayName,
        schoolDate: snap.schoolDate,
        jordan: {
          dismissalState: jordan.dismissalState,
          dismissalLabel: jordan.dismissalLabel,
          broadStatus: jordan.broadStatus,
        },
        planCount: plans.plans.length,
        changeDisposition: change.changeRequest.disposition,
        seededDelegation: seeded && { state: seeded.state, parentStatus: seeded.parentStatus },
        created: {
          state: created.state,
          parentStatus: created.parentStatus,
          claimPrefix: created.claimToken.slice(0, 10),
        },
        claimOutcome: claimBody.outcome,
        delegatePath: `/d/${created.claimToken}`,
      },
      null,
      2,
    ),
  );
  console.log('PARENT_P2_020_LIVE_SMOKE_OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
