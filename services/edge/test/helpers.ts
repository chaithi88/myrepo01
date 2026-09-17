import type { NormalizedObservation } from '@rideguard/device-adapters';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
