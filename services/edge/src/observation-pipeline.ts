/**
 * SIMULATED observation normalizer + persist-before-ack pipeline.
 * Dedupes and detects RFID/LPR conflicts. Does not auto-authorize.
 */

import {
  dedupeObservations,
  detectAssociationConflicts,
  type AssociationConflict,
  type NormalizedObservation,
} from '@rideguard/device-adapters';
import { InMemoryEventLog } from './event-log.js';

export interface PipelineResult {
  accepted: NormalizedObservation[];
  duplicates: NormalizedObservation[];
  conflicts: AssociationConflict[];
  simulationMode: true;
}

export class ObservationPipeline {
  readonly simulationMode = true as const;
  readonly log = new InMemoryEventLog();
  private conflicts: AssociationConflict[] = [];

  ingest(observations: NormalizedObservation[]): PipelineResult {
    const prior = this.log.accepted();
    const { accepted, duplicates } = dedupeObservations(observations, prior);

    for (const dup of duplicates) {
      this.log.persist(dup, true);
    }
    for (const obs of accepted) {
      // Persist before any upstream ack
      this.log.persist(obs, false);
    }

    const allAccepted = this.log.accepted();
    const newConflicts = detectAssociationConflicts(allAccepted);
    // Keep unique by lane+cred+plate
    for (const c of newConflicts) {
      const key = `${c.laneId}|${c.rfidCredentialRef}|${c.lprPlateNormalized}`;
      if (
        !this.conflicts.some(
          (x) => `${x.laneId}|${x.rfidCredentialRef}|${x.lprPlateNormalized}` === key,
        )
      ) {
        this.conflicts.push(c);
      }
    }

    return {
      accepted,
      duplicates,
      conflicts: [...this.conflicts],
      simulationMode: true,
    };
  }

  getConflicts(): AssociationConflict[] {
    return [...this.conflicts];
  }

  reset(): void {
    this.log.clear();
    this.conflicts = [];
  }
}
