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
import { InMemoryEventLog, type EventLogPort, type LoggedObservation } from './event-log.js';

export interface PipelineResult {
  accepted: NormalizedObservation[];
  duplicates: NormalizedObservation[];
  conflicts: AssociationConflict[];
  logged: LoggedObservation[];
  simulationMode: true;
}

export class ObservationPipeline {
  readonly simulationMode = true as const;
  readonly log: EventLogPort;
  private conflicts: AssociationConflict[] = [];

  constructor(log: EventLogPort = new InMemoryEventLog()) {
    this.log = log;
  }

  ingest(observations: NormalizedObservation[]): PipelineResult {
    const prior = this.log.accepted();
    const { accepted, duplicates } = dedupeObservations(observations, prior);
    const logged: LoggedObservation[] = [];

    for (const dup of duplicates) {
      logged.push(this.log.persist(dup, true));
    }
    for (const obs of accepted) {
      // Persist before any upstream ack / cloud forward
      logged.push(this.log.persist(obs, false));
    }

    const allAccepted = this.log.accepted();
    const newConflicts = detectAssociationConflicts(allAccepted);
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
      logged,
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
