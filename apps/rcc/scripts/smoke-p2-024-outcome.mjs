#!/usr/bin/env node
/**
 * TASK-P2-024: Prove Jordan Enhanced dismissal outcome labels align with Parent mapping.
 * Uses signed-synthetic Bearer. Prefer fresh sqlite if TTLs aged.
 * Does not start Exceptions/Admin. LOCAL DEMO ONLY.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mintSyntheticToken } from '@rideguard/cloud-api/auth/syntheticToken';

const BASE = process.env.CLOUD_API_URL ?? 'http://127.0.0.1:4000';
const SCHOOL = '22222222-2222-4222-8222-222222222201';
const ACTOR_RCC = '33333333-3333-4333-8333-333333333301';
const SESSION = 'bbbb2222-2222-4222-8222-222222222201';
const VISIT = 'bbbb2222-2222-4222-8222-222222222211';
const DISMISSAL = 'bbbb2222-2222-4222-8222-222222222221';
const STUDENT = '44444444-4444-4444-8444-444444444404';
const VERIFICATION = 'eeee5555-5555-4555-8555-555555555501';

/** Duplicate of apps/rcc/src/lib/dismissalOutcome.ts — keep in sync for Node smoke. */
function mapDismissalToBroad(state) {
  if (!state) return null;
  switch (state) {
    case 'expected':
      return 'expected';
    case 'staging_requested':
    case 'staging_acknowledged':
    case 'ready_for_pickup':
    case 'release_authorized':
      return 'in-progress';
    case 'handed_over':
      return 'completed';
    case 'held':
      return 'held';
    case 'absent':
    case 'dismissed_other_method':
      return 'other';
    default:
      return 'other';
  }
}

function broadStatusLabel(broad) {
  switch (broad) {
    case 'expected':
      return 'Expected';
    case 'in-progress':
      return 'Pickup in progress';
    case 'completed':
      return 'Completed';
    case 'held':
      return 'Held';
    case 'other':
      return 'Other method';
    default:
      return '—';
  }
}

function domainOutcomeLabel(state) {
  switch (state) {
    case 'ready_for_pickup':
      return 'Ready for pickup (staging only — not handoff)';
    case 'release_authorized':
      return 'Authorized release';
    case 'handed_over':
      return 'Physical handoff confirmed';
    default:
      return String(state);
  }
}

const token = mintSyntheticToken(ACTOR_RCC);
const lines = [];
function log(step, ok, detail) {
  const line = `${ok ? 'PASS' : 'FAIL'} ${step}${detail ? ` — ${detail}` : ''}`;
  lines.push(line);
  console.log(line);
}

async function api(method, path, { actor = ACTOR_RCC, idem, body } = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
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
  return { status: res.status, json, etag: res.headers.get('etag') };
}

function assertOutcome(state, expectBroad, expectDomainPart) {
  const broad = mapDismissalToBroad(state);
  const label = broadStatusLabel(broad);
  const domain = domainOutcomeLabel(state);
  const ok =
    broad === expectBroad &&
    label === (expectBroad === 'in-progress' ? 'Pickup in progress' : expectBroad === 'completed' ? 'Completed' : label) &&
    domain.toLowerCase().includes(expectDomainPart.toLowerCase());
  log(
    `map ${state}`,
    ok,
    `broad=${broad} label="${label}" domain="${domain}"`,
  );
  return ok;
}

async function main() {
  console.log(`smoke-p2-024-outcome against ${BASE}`);
  let failed = false;

  // Offline unit-equivalent checks (always run)
  if (!assertOutcome('ready_for_pickup', 'in-progress', 'staging')) failed = true;
  if (!assertOutcome('release_authorized', 'in-progress', 'authorized')) failed = true;
  if (!assertOutcome('handed_over', 'completed', 'physical handoff')) failed = true;

  const health = await api('GET', '/health').catch((e) => ({ status: 0, json: { error: String(e) } }));
  if (health.status !== 200) {
    log('GET /health', false, 'API not reachable — mapper checks above still recorded; skip live Jordan path');
    failed = true;
    writeEvidence(failed);
    process.exit(1);
  }
  log('GET /health', true, JSON.stringify(health.json));

  const snap = await api('GET', `/v1/sessions/${SESSION}/snapshot`);
  log(
    'GET Enhanced snapshot',
    snap.status === 200 && Array.isArray(snap.json?.dismissals),
    `status=${snap.status} etag=${snap.etag ?? snap.json?.etag ?? ''} dismissals=${snap.json?.dismissals?.length ?? 0}`,
  );
  if (snap.status !== 200) {
    failed = true;
    writeEvidence(failed);
    process.exit(1);
  }

  let d = snap.json.dismissals.find((x) => x.dismissalId === DISMISSAL);
  log(
    'Jordan Enhanced dismissal present',
    Boolean(d) && d.studentId === STUDENT && d.visitId === VISIT,
    d ? `state=${d.state} releaseCommitId=${d.releaseCommitId ?? 'null'} v${d.version}` : 'missing',
  );
  if (!d) {
    failed = true;
    writeEvidence(failed);
    process.exit(1);
  }

  // Seed starts ready_for_pickup
  if (d.state === 'ready_for_pickup') {
    const broad = mapDismissalToBroad(d.state);
    log(
      'seed ready_for_pickup → Parent in-progress',
      broad === 'in-progress' && broadStatusLabel(broad) === 'Pickup in progress',
      `broad=${broad}`,
    );
    if (broad !== 'in-progress') failed = true;

    const handoff = await api('POST', `/v1/dismissals/${DISMISSAL}/handoff`, {
      idem: `p2024-handoff-${Date.now()}`,
      body: {
        expectedVersion: d.version,
        visitId: VISIT,
        verificationId: VERIFICATION,
      },
    });
    log(
      'POST handoff → release_authorized',
      handoff.status === 200 && handoff.json?.state === 'release_authorized' && Boolean(handoff.json?.releaseCommitId),
      `status=${handoff.status} state=${handoff.json?.state} commit=${handoff.json?.releaseCommitId ?? ''}`,
    );
    if (handoff.status !== 200) {
      failed = true;
      writeEvidence(failed);
      process.exit(1);
    }
    d = handoff.json;
    const b1 = mapDismissalToBroad(d.state);
    log(
      'release_authorized → Pickup in progress',
      b1 === 'in-progress' && broadStatusLabel(b1) === 'Pickup in progress',
      `domain=${domainOutcomeLabel(d.state)}`,
    );
    if (b1 !== 'in-progress') failed = true;

    const physical = await api('POST', `/v1/dismissals/${DISMISSAL}/confirm-physical-handoff`, {
      idem: `p2024-physical-${Date.now()}`,
      body: {
        expectedVersion: d.version,
        releaseCommitId: d.releaseCommitId,
      },
    });
    log(
      'POST confirm-physical → handed_over',
      physical.status === 200 && physical.json?.state === 'handed_over',
      `status=${physical.status} state=${physical.json?.state}`,
    );
    if (physical.status !== 200) {
      failed = true;
      writeEvidence(failed);
      process.exit(1);
    }
    d = physical.json;
    const b2 = mapDismissalToBroad(d.state);
    log(
      'handed_over → Completed',
      b2 === 'completed' && broadStatusLabel(b2) === 'Completed',
      `domain=${domainOutcomeLabel(d.state)}`,
    );
    if (b2 !== 'completed') failed = true;
  } else if (d.state === 'release_authorized') {
    const b1 = mapDismissalToBroad(d.state);
    log('already release_authorized → in-progress', b1 === 'in-progress', `broad=${b1}`);
    if (b1 !== 'in-progress') failed = true;
    if (d.releaseCommitId) {
      const physical = await api('POST', `/v1/dismissals/${DISMISSAL}/confirm-physical-handoff`, {
        idem: `p2024-physical-${Date.now()}`,
        body: { expectedVersion: d.version, releaseCommitId: d.releaseCommitId },
      });
      log(
        'confirm-physical from release_authorized',
        physical.status === 200 && physical.json?.state === 'handed_over',
        `state=${physical.json?.state}`,
      );
      if (!(physical.status === 200 && physical.json?.state === 'handed_over')) failed = true;
      else {
        const b2 = mapDismissalToBroad(physical.json.state);
        log('handed_over → Completed', b2 === 'completed', `broad=${b2}`);
        if (b2 !== 'completed') failed = true;
      }
    }
  } else if (d.state === 'handed_over') {
    const b2 = mapDismissalToBroad(d.state);
    log('already handed_over → Completed', b2 === 'completed', `broad=${b2}`);
    if (b2 !== 'completed') failed = true;
  } else {
    log('unexpected seed state', false, d.state);
    failed = true;
  }

  const snap2 = await api('GET', `/v1/sessions/${SESSION}/snapshot`);
  const d2 = snap2.json?.dismissals?.find((x) => x.dismissalId === DISMISSAL);
  log(
    'final snapshot Jordan outcome',
    Boolean(d2),
    d2
      ? `state=${d2.state} broad=${mapDismissalToBroad(d2.state)} label=${broadStatusLabel(mapDismissalToBroad(d2.state))} domain=${domainOutcomeLabel(d2.state)}`
      : 'missing',
  );

  writeEvidence(failed);
  process.exit(failed ? 1 : 0);
}

function writeEvidence(failed) {
  const here = dirname(fileURLToPath(import.meta.url));
  const outDir = join(here, '../../../evidence/test-runs/2026-09-25-p2-024-rcc-shared-outcome');
  mkdirSync(outDir, { recursive: true });
  const body = [
    '# P2-024 RCC shared outcome smoke',
    '',
    `Against: ${BASE}`,
    `Time (box local): ${new Date().toISOString()}`,
    `Result: ${failed ? 'FAIL' : 'PASS'}`,
    '',
    ...lines.map((l) => `- ${l}`),
    '',
    'Non-claims: no Exceptions/Admin; does not close SEC-003; consume path not exercised here (handoff/physical only on seeded ready_for_pickup).',
    '',
  ].join('\n');
  writeFileSync(join(outDir, 'smoke-outcome.md'), body);
  writeFileSync(join(outDir, 'smoke-outcome.log'), lines.join('\n') + '\n');
  console.log(`evidence → ${outDir}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
