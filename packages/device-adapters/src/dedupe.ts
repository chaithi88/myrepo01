/**
 * SIMULATED observation deduplication helper.
 * Keyed by deviceId+deviceSequence and/or short time window for identical credential/plate.
 */

import type { DedupeResult, NormalizedObservation } from './types.js';

export interface DedupeOptions {
  /** Milliseconds window for identical credential/plate re-reads (default 2000) */
  windowMs?: number;
}

function identityKey(obs: NormalizedObservation): string | null {
  if (obs.observationType === 'rfid' && obs.credentialRef) {
    return `rfid:${obs.laneId}:${obs.credentialRef}`;
  }
  if (obs.observationType === 'lpr' && obs.plateNormalized) {
    const jur = obs.plateJurisdiction ?? '';
    return `lpr:${obs.laneId}:${jur}:${obs.plateNormalized}`;
  }
  if (obs.observationType === 'loop') {
    return `loop:${obs.laneId}:${obs.loopOccupied === true ? '1' : '0'}`;
  }
  return null;
}

/**
 * Deduplicate a batch (and optional prior accepted set) of normalized observations.
 * Sequence-key duplicates and rapid identical credential/plate re-reads are marked duplicate.
 */
export function dedupeObservations(
  incoming: NormalizedObservation[],
  priorAccepted: NormalizedObservation[] = [],
  options: DedupeOptions = {},
): DedupeResult {
  const windowMs = options.windowMs ?? 2000;
  const accepted: NormalizedObservation[] = [...priorAccepted];
  const duplicates: NormalizedObservation[] = [];
  const seqSeen = new Set(priorAccepted.map((o) => `${o.deviceId}:${o.deviceSequence}`));

  for (const obs of incoming) {
    const seqKey = `${obs.deviceId}:${obs.deviceSequence}`;
    if (seqSeen.has(seqKey)) {
      duplicates.push(obs);
      continue;
    }

    const idKey = identityKey(obs);
    const obsTime = Date.parse(obs.observedAt);
    let isDup = false;
    if (idKey && Number.isFinite(obsTime)) {
      for (let i = accepted.length - 1; i >= 0; i--) {
        const prev = accepted[i]!;
        const prevKey = identityKey(prev);
        if (prevKey !== idKey) continue;
        const prevTime = Date.parse(prev.observedAt);
        if (!Number.isFinite(prevTime)) continue;
        if (Math.abs(obsTime - prevTime) <= windowMs) {
          isDup = true;
          break;
        }
      }
    }

    if (isDup) {
      duplicates.push(obs);
      continue;
    }

    seqSeen.add(seqKey);
    accepted.push(obs);
  }

  return {
    accepted: accepted.slice(priorAccepted.length),
    duplicates,
  };
}
