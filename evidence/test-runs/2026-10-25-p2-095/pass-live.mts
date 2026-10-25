import { mapCloudSnapshot } from '/workspace/rideguard-wt-parent-p2095/apps/delegate-web/src/api/cloudClaimClient.ts';
import { passTimes } from '/workspace/rideguard-wt-parent-p2095/apps/delegate-web/src/lib/passTimes.ts';
const out: Record<string, unknown> = {};
for (const tok of ['synth-claim-jordan', 'definitely-not-a-claim']) {
  const res = await fetch(`http://127.0.0.1:${process.env.API_PORT ?? '4195'}/v1/claims/${tok}`);
  const raw = await res.json();
  const snap = mapCloudSnapshot(raw);
  out[tok] = {
    http: res.status,
    rawKeys: Object.keys(raw),
    rawTimezone: raw.timezone ?? '(absent)',
    rawSchoolDate: raw.schoolDate, rawWindowStart: raw.windowStart, rawWindowEnd: raw.windowEnd,
    outcome: snap.outcome,
    display: passTimes(snap),
  };
}
console.log(JSON.stringify(out, null, 2));
