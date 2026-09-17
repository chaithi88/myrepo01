/**
 * SIMULATED association conflict detection.
 * RFID vs LPR disagree → flag for human; do NOT auto-authorize.
 * Plate/tag/RFID is NOT driver authorization.
 */

import type { AssociationConflict, NormalizedObservation } from './types.js';

export interface ConflictWindowOptions {
  /** Milliseconds association window (default 5000) */
  windowMs?: number;
}

/**
 * Detect RFID/LPR conflicts on the same lane within a time window.
 * When both types present with non-null identifiers that do not share an
 * expected pairing map, emit AssociationConflict for human resolution.
 */
export function detectAssociationConflicts(
  observations: NormalizedObservation[],
  options: ConflictWindowOptions = {},
  /**
   * Optional expected pairs: credentialRef -> plateNormalized.
   * If omitted, any RFID+LPR on same lane in window with both identifiers is a conflict
   * unless credentialRef equals a synthetic pairing convention `PAIR:<plate>`.
   */
  expectedPairs?: Map<string, string>,
): AssociationConflict[] {
  const windowMs = options.windowMs ?? 5000;
  const conflicts: AssociationConflict[] = [];
  const rfids = observations.filter((o) => o.observationType === 'rfid' && o.credentialRef);
  const lprs = observations.filter((o) => o.observationType === 'lpr' && o.plateNormalized);

  for (const rfid of rfids) {
    const rfidTime = Date.parse(rfid.observedAt);
    for (const lpr of lprs) {
      if (rfid.laneId !== lpr.laneId) continue;
      const lprTime = Date.parse(lpr.observedAt);
      if (!Number.isFinite(rfidTime) || !Number.isFinite(lprTime)) continue;
      if (Math.abs(rfidTime - lprTime) > windowMs) continue;

      const cred = rfid.credentialRef!;
      const plate = lpr.plateNormalized!;
      let matches = false;
      if (expectedPairs) {
        matches = expectedPairs.get(cred) === plate;
      } else {
        // Synthetic pairing convention used by fixtures: PAIR:<PLATE>
        matches = cred === `PAIR:${plate}`;
      }

      if (!matches) {
        const start = new Date(Math.min(rfidTime, lprTime)).toISOString();
        const end = new Date(Math.max(rfidTime, lprTime)).toISOString();
        conflicts.push({
          kind: 'rfid_lpr_mismatch',
          laneId: rfid.laneId,
          windowStart: start,
          windowEnd: end,
          rfidCredentialRef: cred,
          lprPlateNormalized: plate,
          rfidObservation: rfid,
          lprObservation: lpr,
          requiresHumanResolution: true,
          autoAuthorize: false,
          simulationMode: true,
          message:
            'SIMULATED: RFID credential and LPR plate disagree on same lane/window — human resolution required; do not auto-authorize (plate/tag is not driver authorization)',
        });
      }
    }
  }

  return conflicts;
}
