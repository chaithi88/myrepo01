import assert from 'node:assert/strict';
import type { NormalizedObservation } from '@rideguard/device-adapters';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SIMULATED_SEED } from '../src/config.ts';

export function tempDataDir(prefix = 'rg-edge-'): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function simObs(
  partial: Partial<NormalizedObservation> &
    Pick<NormalizedObservation, 'deviceId' | 'deviceSequence' | 'laneId' | 'observationType'>,
): NormalizedObservation {
  return {
    observedAt: partial.observedAt ?? '2026-09-17T15:00:00.000Z',
    receivedAt: partial.receivedAt ?? '2026-09-17T15:00:00.050Z',
    credentialRef: partial.credentialRef ?? null,
    plateNormalized: partial.plateNormalized ?? null,
    plateJurisdiction: partial.plateJurisdiction ?? null,
    quality: partial.quality ?? 0.9,
    evidencePointer: partial.evidencePointer ?? null,
    simulationMode: true,
    ...partial,
  };
}

/** JWT Authorization header shape (3 compact segments); never raw seed UUID. */
export const JWT_BEARER_RE = /^Bearer [^\.\s]+\.[^\.\s]+\.[^\.\s]+$/;

export function assertBearerIsSignedJwt(
  authorization: string | undefined,
  actorId = SIMULATED_SEED.userOakRcc,
): void {
  assert.ok(authorization, 'authorization header required');
  assert.match(authorization, JWT_BEARER_RE);
  assert.notEqual(authorization, `Bearer ${actorId}`);
  assert.ok(
    !authorization.endsWith(actorId),
    'Authorization must not end with raw actor UUID',
  );
}
