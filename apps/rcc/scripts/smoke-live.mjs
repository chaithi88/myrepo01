#!/usr/bin/env node
/**
 * TASK-W1-008 smoke: drive real cloud-api Oakridge happy path + conflict + denial.
 * Synthetic IDs only. Does not start a browser.
 */
import { randomUUID } from 'node:crypto';

const BASE = process.env.CLOUD_API_URL ?? 'http://127.0.0.1:4000';
const SCHOOL = '22222222-2222-4222-8222-222222222201';
const ACTOR = '33333333-3333-4333-8333-333333333301';
const TEACHER = '33333333-3333-4333-8333-333333333302';
const VEHICLE = '66666666-6666-4666-8666-666666666601';
const ALICE = '44444444-4444-4444-8444-444444444401';

const results = [];

function log(step, ok, detail) {
  const line = `${ok ? 'PASS' : 'FAIL'} ${step}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

async function api(method, path, { actor = ACTOR, idem, body } = {}) {
  const headers = {
    Authorization: `Bearer ${actor}`,
    'X-School-Id': SCHOOL,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (idem) headers['Idempotency-Key'] = idem;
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
  return { status: res.status, json, text };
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
  console.log(`smoke-live against ${BASE}`);
  const health = await api('GET', '/health');
  log('GET /health', health.status === 200 && health.json?.ok === true, JSON.stringify(health.json));

  const me = await api('GET', '/v1/me');
  log('GET /v1/me Oak RCC', me.status === 200 && me.json?.actorId === ACTOR, me.json?.displayName);

  const denied = await fetch(`${BASE}/v1/me`, {
    headers: {
      Authorization: `Bearer ${ACTOR}`,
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

  const ack = await api('POST', `/v1/dismissals/${d.dismissalId}/acknowledge-staging`, {
    actor: TEACHER,
    idem: `smoke-ack-${randomUUID()}`,
    body: { expectedVersion: d.version },
  });
  log('ack staging (teacher)', ack.status === 200, ack.json?.state);
  d = ack.json;

  const ready = await api('POST', `/v1/dismissals/${d.dismissalId}/ready`, {
    actor: TEACHER,
    idem: `smoke-ready-${randomUUID()}`,
    body: { expectedVersion: d.version },
  });
  log('mark ready', ready.status === 200, ready.json?.state);
  d = ready.json;

  const handoff = await api('POST', `/v1/dismissals/${d.dismissalId}/handoff`, {
    actor: TEACHER,
    idem: `smoke-handoff-${randomUUID()}`,
    body: { expectedVersion: d.version, visitId },
  });
  log('handoff authorize', handoff.status === 200 && Boolean(handoff.json?.releaseCommitId));
  d = handoff.json;

  const phys = await api('POST', `/v1/dismissals/${d.dismissalId}/confirm-physical-handoff`, {
    actor: TEACHER,
    idem: `smoke-phys-${randomUUID()}`,
    body: { expectedVersion: d.version, releaseCommitId: d.releaseCommitId },
  });
  log('physical handoff', phys.status === 200 && phys.json?.state === 'handed_over');

  const exit = await api('POST', `/v1/batches/${batchId}/authorize-exit`, {
    idem: `smoke-exit-${randomUUID()}`,
    body: { expectedVersion: stage.json.batch.version, staffMovementConfirmation: true },
  });
  log(
    'authorize-exit (simulated signal proposed)',
    exit.status === 200 &&
      exit.json?.batch?.state === 'exit_authorized' &&
      exit.json?.signalCommand?.state === 'proposed',
    exit.json?.signalCommand?.commandId,
  );

  const listV = await api('GET', `/v1/visits?sessionId=${sessionId}`);
  const listD = await api('GET', `/v1/dismissals?sessionId=${sessionId}`);
  log(
    'refresh reconstructs visits+dismissals',
    listV.status === 200 && listD.status === 200 && listD.json.dismissals.length >= 1,
    `visits=${listV.json.visits.length} dismissals=${listD.json.dismissals.length}`,
  );

  const failed = results.some((r) => r.startsWith('FAIL'));
  console.log(failed ? '\nSMOKE FAILED' : '\nSMOKE PASSED');
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
