#!/usr/bin/env node
/**
 * TASK-W1-021 / P2-019 smoke: Oakridge path + hold/batches/snapshot + SSE.
 * Synthetic IDs only. Sends signed HS256 JWTs (P2-018), not raw actor UUIDs.
 * Does not start a browser. LOCAL DEMO ONLY.
 */
import { randomUUID } from 'node:crypto';
import { mintSyntheticToken } from '@rideguard/cloud-api/auth/syntheticToken';

const BASE = process.env.CLOUD_API_URL ?? 'http://127.0.0.1:4000';
const SCHOOL = '22222222-2222-4222-8222-222222222201';
const ACTOR = '33333333-3333-4333-8333-333333333301';
const TEACHER = '33333333-3333-4333-8333-333333333302';
const VEHICLE = '66666666-6666-4666-8666-666666666601';
const ALICE = '44444444-4444-4444-8444-444444444401';
const BOB = '44444444-4444-4444-8444-444444444402';

/** Cache minted JWTs per actor (LOCAL DEMO ONLY). */
const tokenByActor = new Map();
function bearerFor(actorId) {
  let t = tokenByActor.get(actorId);
  if (!t) {
    t = mintSyntheticToken(actorId);
    tokenByActor.set(actorId, t);
  }
  return t;
}

const results = [];

function log(step, ok, detail) {
  const line = `${ok ? 'PASS' : 'FAIL'} ${step}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

async function api(method, path, { actor = ACTOR, idem, body, ifNoneMatch } = {}) {
  const headers = {
    Authorization: `Bearer ${bearerFor(actor)}`,
    'X-School-Id': SCHOOL,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (idem) headers['Idempotency-Key'] = idem;
  if (ifNoneMatch) headers['If-None-Match'] = ifNoneMatch;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, text, etag: res.headers.get('etag') };
}

function schoolDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function main() {
  console.log(`smoke-live (W1-021/P2-019 signed-synthetic) against ${BASE}`);
  const health = await api('GET', '/health');
  log('GET /health', health.status === 200 && health.json?.ok === true, JSON.stringify(health.json));

  const me = await api('GET', '/v1/me');
  log('GET /v1/me Oak RCC', me.status === 200 && me.json?.actorId === ACTOR, me.json?.displayName);

  const rawReject = await fetch(`${BASE}/v1/me`, {
    headers: {
      Authorization: `Bearer ${ACTOR}`,
      'X-School-Id': SCHOOL,
    },
  });
  let rawCode = null;
  try {
    rawCode = JSON.parse(await rawReject.text())?.code;
  } catch {
    /* ignore */
  }
  log(
    'raw Bearer UUID → UNSIGNED_TOKEN_REJECTED',
    rawReject.status === 401 && rawCode === 'UNSIGNED_TOKEN_REJECTED',
    `status=${rawReject.status} code=${rawCode}`,
  );

  const denied = await fetch(`${BASE}/v1/me`, {
    headers: {
      Authorization: `Bearer ${bearerFor(ACTOR)}`,
      'X-School-Id': '22222222-2222-4222-8222-222222222202',
    },
  });
  log('cross-school denial', denied.status === 403, `status=${denied.status}`);

  const create = await api('POST', '/v1/sessions', {
    idem: `smoke-sess-${randomUUID()}`,
    body: {
      schoolId: SCHOOL,
      schoolDate: schoolDate(),
      mode: 'STANDARD',
      policyRevision: 1,
    },
  });
  log('POST /v1/sessions', create.status === 201, `status=${create.status}`);
  if (create.status !== 201) {
    console.error(create.text);
    process.exit(1);
  }
  const sessionId = create.json.sessionId;

  const start = await api('POST', `/v1/sessions/${sessionId}/start`, {
    idem: `smoke-start-${randomUUID()}`,
    body: { expectedVersion: create.json.version },
  });
  log('POST start session', start.status === 200 && start.json?.status === 'active');

  const visit = await api('POST', '/v1/visits', {
    idem: `smoke-visit-${randomUUID()}`,
    body: {
      sessionId,
      laneId: 'lane-1',
      vehicleId: VEHICLE,
      studentIds: [ALICE],
      queueImmediately: true,
    },
  });
  log('POST visit queued', visit.status === 201 && visit.json?.state === 'queued', visit.json?.visitId);
  const visitId = visit.json.visitId;

  const batch = await api('POST', '/v1/batches', {
    idem: `smoke-batch-${randomUUID()}`,
    body: { sessionId, laneId: 'lane-1', visitIds: [visitId] },
  });
  log('POST batch create', batch.status === 201 && batch.json?.state === 'forming');
  const batchId = batch.json.batchId;

  const lock = await api('POST', `/v1/batches/${batchId}/lock`, {
    idem: `smoke-lock-${randomUUID()}`,
    body: { expectedVersion: batch.json.version, physicalOrderConfirmed: true },
  });
  log('POST batch lock', lock.status === 200 && lock.json?.state === 'locked');

  const listBatches = await api('GET', `/v1/batches?sessionId=${sessionId}`);
  log(
    'GET /v1/batches?sessionId=',
    listBatches.status === 200 &&
      Array.isArray(listBatches.json?.batches) &&
      listBatches.json.batches.some((b) => b.batchId === batchId),
    `count=${listBatches.json?.batches?.length}`,
  );

  const snap1 = await api('GET', `/v1/sessions/${sessionId}/snapshot`);
  log(
    'GET snapshot',
    snap1.status === 200 &&
      snap1.json?.etag &&
      snap1.json?.batches?.length >= 1 &&
      snap1.etag === snap1.json.etag,
    `etag=${snap1.json?.etag?.slice(0, 24)}…`,
  );

  const snap304 = await api('GET', `/v1/sessions/${sessionId}/snapshot`, {
    ifNoneMatch: snap1.json.etag,
  });
  log('snapshot If-None-Match → 304', snap304.status === 304, `status=${snap304.status}`);

  const stale = await api('POST', `/v1/batches/${batchId}/lock`, {
    idem: `smoke-stale-${randomUUID()}`,
    body: { expectedVersion: 0, physicalOrderConfirmed: true },
  });
  log('stale version conflict', stale.status === 409, stale.json?.code);

  const stage = await api('POST', `/v1/batches/${batchId}/stage`, {
    idem: `smoke-stage-${randomUUID()}`,
    body: { expectedVersion: lock.json.version, studentIds: [ALICE] },
  });
  log('POST stage', stage.status === 200 && stage.json?.batch?.state === 'staging');
  const dismissal = stage.json.dismissals[0];
  let d = dismissal;

  // Hold student (W1-012) then continue path on a second visit for exit happy-path
  const holdStudent = await api('POST', `/v1/dismissals/${d.dismissalId}/hold`, {
    idem: `smoke-hold-d-${randomUUID()}`,
    body: { expectedVersion: d.version, reason: 'smoke hold' },
  });
  log(
    'POST dismissal hold',
    holdStudent.status === 200 && holdStudent.json?.state === 'held',
    holdStudent.json?.state,
  );

  // Second visit+batch for authorize-exit happy path (Alice held on first)
  const visit2 = await api('POST', '/v1/visits', {
    idem: `smoke-visit2-${randomUUID()}`,
    body: {
      sessionId,
      laneId: 'lane-1',
      vehicleId: VEHICLE,
      studentIds: [BOB],
      queueImmediately: true,
    },
  });
  log('POST visit2 (Bob)', visit2.status === 201, visit2.json?.visitId);
  const visit2Id = visit2.json.visitId;

  const batch2 = await api('POST', '/v1/batches', {
    idem: `smoke-batch2-${randomUUID()}`,
    body: { sessionId, laneId: 'lane-1', visitIds: [visit2Id] },
  });
  const lock2 = await api('POST', `/v1/batches/${batch2.json.batchId}/lock`, {
    idem: `smoke-lock2-${randomUUID()}`,
    body: { expectedVersion: batch2.json.version, physicalOrderConfirmed: true },
  });
  log('batch2 lock', lock2.status === 200 && lock2.json?.state === 'locked');

  const holdBatch = await api('POST', `/v1/batches/${batch2.json.batchId}/hold`, {
    idem: `smoke-hold-b-${randomUUID()}`,
    body: { expectedVersion: lock2.json.version, reason: 'smoke batch hold' },
  });
  log(
    'POST batch hold',
    holdBatch.status === 200 && holdBatch.json?.state === 'held',
    holdBatch.json?.state,
  );

  // Separate synthetic-dated session for full handoff + authorize-exit path
  const createB = await api('POST', '/v1/sessions', {
    idem: `smoke-sessB-${randomUUID()}`,
    body: {
      schoolId: SCHOOL,
      schoolDate: '2099-01-03',
      mode: 'STANDARD',
      policyRevision: 1,
    },
  });
  log('POST exit-path session', createB.status === 201, `status=${createB.status}`);
  if (createB.status !== 201) {
    console.error(createB.text);
    process.exit(1);
  }
  const sessionB = createB.json;

  const startB = await api('POST', `/v1/sessions/${sessionB.sessionId}/start`, {
    idem: `smoke-startB-${randomUUID()}`,
    body: { expectedVersion: sessionB.version },
  });
  log('start exit-path session', startB.status === 200);

  const visitB = await api('POST', '/v1/visits', {
    idem: `smoke-visitB-${randomUUID()}`,
    body: {
      sessionId: sessionB.sessionId,
      laneId: 'lane-1',
      vehicleId: VEHICLE,
      studentIds: [ALICE],
      queueImmediately: true,
    },
  });
  const batchB = await api('POST', '/v1/batches', {
    idem: `smoke-batchB-${randomUUID()}`,
    body: { sessionId: sessionB.sessionId, laneId: 'lane-1', visitIds: [visitB.json.visitId] },
  });
  const lockB = await api('POST', `/v1/batches/${batchB.json.batchId}/lock`, {
    idem: `smoke-lockB-${randomUUID()}`,
    body: { expectedVersion: batchB.json.version, physicalOrderConfirmed: true },
  });
  const stageB = await api('POST', `/v1/batches/${batchB.json.batchId}/stage`, {
    idem: `smoke-stageB-${randomUUID()}`,
    body: { expectedVersion: lockB.json.version, studentIds: [ALICE] },
  });
  log('exit-path stage', stageB.status === 200, stageB.json?.batch?.state);
  let dB = stageB.json.dismissals[0];

  const ack = await api('POST', `/v1/dismissals/${dB.dismissalId}/acknowledge-staging`, {
    actor: TEACHER,
    idem: `smoke-ack-${randomUUID()}`,
    body: { expectedVersion: dB.version },
  });
  log('ack staging (teacher)', ack.status === 200, ack.json?.state);
  dB = ack.json;

  const ready = await api('POST', `/v1/dismissals/${dB.dismissalId}/ready`, {
    actor: TEACHER,
    idem: `smoke-ready-${randomUUID()}`,
    body: { expectedVersion: dB.version },
  });
  log('mark ready', ready.status === 200, ready.json?.state);
  dB = ready.json;

  // Handoff requires pickup_staff (SEC-001); Oak RCC has it — teacher is classroom_staff only.
  const handoff = await api('POST', `/v1/dismissals/${dB.dismissalId}/handoff`, {
    actor: ACTOR,
    idem: `smoke-handoff-${randomUUID()}`,
    body: { expectedVersion: dB.version, visitId: visitB.json.visitId },
  });
  log('handoff authorize', handoff.status === 200 && Boolean(handoff.json?.releaseCommitId));
  dB = handoff.json;

  const phys = await api('POST', `/v1/dismissals/${dB.dismissalId}/confirm-physical-handoff`, {
    actor: ACTOR,
    idem: `smoke-phys-${randomUUID()}`,
    body: { expectedVersion: dB.version, releaseCommitId: dB.releaseCommitId },
  });
  log('physical handoff', phys.status === 200 && phys.json?.state === 'handed_over');

  const exit = await api('POST', `/v1/batches/${batchB.json.batchId}/authorize-exit`, {
    idem: `smoke-exit-${randomUUID()}`,
    body: { expectedVersion: stageB.json.batch.version, staffMovementConfirmation: true },
  });
  log(
    'authorize-exit (simulated signal proposed)',
    exit.status === 200 &&
      exit.json?.batch?.state === 'exit_authorized' &&
      exit.json?.signalCommand?.state === 'proposed',
    exit.json?.signalCommand?.commandId,
  );


  // --- W1-017 / W1-021 SSE (bounded with maxDurationMs; Bearer + X-School-Id headers) ---
  {
    const ctrl = new AbortController();
    const url = `${BASE}/v1/sessions/${sessionId}/events?heartbeatMs=200&pollMs=100&maxDurationMs=800`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${bearerFor(ACTOR)}`,
        'X-School-Id': SCHOOL,
        Accept: 'text/event-stream',
      },
      signal: ctrl.signal,
    });
    log('SSE open', res.status === 200 && (res.headers.get('content-type') || '').includes('text/event-stream'), `status=${res.status} ct=${res.headers.get('content-type')}`);
    if (res.ok && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      const seen = new Set();
      const deadline = Date.now() + 2500;
      while (Date.now() < deadline) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (const block of buf.split('\n\n')) {
          const m = /^event:\s*(\w+)/m.exec(block);
          if (m) seen.add(m[1]);
        }
        if (seen.has('hello') && seen.has('snapshot')) break;
      }
      try { ctrl.abort(); } catch { /* ignore */ }
      try { await reader.cancel(); } catch { /* ignore */ }
      log(
        'SSE hello+snapshot',
        seen.has('hello') && seen.has('snapshot'),
        `events=${[...seen].join(',')}`,
      );
      const hasFresh =
        snap1.json?.generatedAt &&
        typeof snap1.json?.recommendedStaleAfterMs === 'number';
      log(
        'snapshot freshness fields',
        Boolean(hasFresh) && snap1.json.recommendedStaleAfterMs === 10000,
        `generatedAt=${snap1.json?.generatedAt} staleAfter=${snap1.json?.recommendedStaleAfterMs}`,
      );
    } else {
      log('SSE hello+snapshot', false, 'no body');
      log('snapshot freshness fields', false, 'skipped');
    }
  }

  const snap2 = await api('GET', `/v1/sessions/${sessionId}/snapshot`);
  log(
    'snapshot after holds includes batches',
    snap2.status === 200 && snap2.json?.batches?.length >= 1,
    `batches=${snap2.json?.batches?.length} dismissals=${snap2.json?.dismissals?.length}`,
  );

  const failed = results.some((r) => r.startsWith('FAIL'));
  console.log(failed ? '\nSMOKE FAILED' : '\nSMOKE PASSED');
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
