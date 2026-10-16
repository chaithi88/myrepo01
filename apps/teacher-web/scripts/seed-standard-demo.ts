/**
 * Seeds a Standard Mode session → visit → batch stage so TeacherView can demo
 * acknowledge → ready → handoff against live cloud-api.
 * Label: SYNTHETIC. Requires an explicit target (P2-085v): --base-url=<url> or
 * NEXT_PUBLIC_API_BASE_URL. No :4000 fallback. Demo targets (:4000/:3002 on loopback)
 * are refused unless RIDEGUARD_ALLOW_DEMO_SEED=1 or --allow-demo-seed.
 */
import { SYNTHETIC_IDS } from '../src/lib/actors';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import { resolveSeedTarget } from '../src/lib/apiTargetGuard';

// P2-085v: resolve + guard BEFORE any network call; exit 2 on refusal.
let BASE: string;
try {
  const target = resolveSeedTarget(process.env, process.argv.slice(2));
  BASE = target.base;
  if (target.allowDemo) console.warn(`WARNING: demo seed opt-in is set (target ${BASE}).`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
const schoolId = SYNTHETIC_IDS.schoolOak;
const rcc = SYNTHETIC_IDS.userOakRcc;

let cachedToken: string | null = null;

async function rccToken(): Promise<string> {
  if (!cachedToken) cachedToken = await mintDemoToken(rcc);
  return cachedToken;
}

async function headers(idem: string): Promise<Record<string, string>> {
  return {
    authorization: `Bearer ${await rccToken()}`,
    'x-school-id': schoolId,
    'content-type': 'application/json',
    'idempotency-key': idem,
  };
}

async function req(method: string, path: string, idem: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: await headers(idem),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(`${method} ${path} → ${res.status} ${text}`);
  }
  return json;
}

async function main() {
  console.log(`Seeding Standard demo against ${BASE}`);
  const health = await fetch(`${BASE}/health`).then((r) => r.json());
  console.log('health', health);

  const date = new Date().toISOString().slice(0, 10);
  const session = await req('POST', '/v1/sessions', `tv-seed-sess-${date}-${Date.now()}`, {
    schoolId,
    schoolDate: date,
    mode: 'STANDARD',
    policyRevision: 1,
  });
  console.log('session', session.sessionId, session.mode, session.status);

  const started = await req(
    'POST',
    `/v1/sessions/${session.sessionId}/start`,
    `tv-seed-start-${session.sessionId}`,
    { expectedVersion: session.version },
  );
  console.log('started', started.status, 'v', started.version);

  const visit = await req('POST', '/v1/visits', `tv-seed-visit-${session.sessionId}`, {
    sessionId: session.sessionId,
    laneId: 'lane-1',
    vehicleId: SYNTHETIC_IDS.vehicleOak,
    studentIds: [SYNTHETIC_IDS.studentAlice],
    queueImmediately: true,
  });
  console.log('visit', visit.visitId, visit.state);

  const batch = await req('POST', '/v1/batches', `tv-seed-batch-${session.sessionId}`, {
    sessionId: session.sessionId,
    laneId: 'lane-1',
    visitIds: [visit.visitId],
  });
  console.log('batch', batch.batchId, batch.state);

  const locked = await req(
    'POST',
    `/v1/batches/${batch.batchId}/lock`,
    `tv-seed-lock-${batch.batchId}`,
    { expectedVersion: batch.version, physicalOrderConfirmed: true },
  );
  console.log('locked', locked.state, 'v', locked.version);

  const staged = await req(
    'POST',
    `/v1/batches/${batch.batchId}/stage`,
    `tv-seed-stage-${batch.batchId}`,
    { expectedVersion: locked.version, studentIds: [SYNTHETIC_IDS.studentAlice] },
  );
  const dismissal = staged.dismissals?.[0];
  console.log('staged dismissal', dismissal?.dismissalId, dismissal?.state);
  console.log('\nDemo ready.');
  console.log('  Session:', session.sessionId);
  console.log('  Classroom actor:', SYNTHETIC_IDS.userOakTeacher);
  console.log('  Pickup actor:', SYNTHETIC_IDS.userOakRcc);
  console.log('  School:', schoolId);
  console.log('  Auth: signed synthetic JWT (mintDemoToken / AUTH_MODE=signed-synthetic)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
