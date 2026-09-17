/**
 * SIMULATED inductive loop / occupancy sensor adapter.
 * simulationMode: true — not hardware verified.
 */

import { BaseSimulatedAdapter } from './base-simulated.js';
import type { AdapterCapabilities, NormalizedObservation } from './types.js';

export interface SimulatedLoopEvent {
  laneId: string;
  occupied: boolean;
  observedAt?: string;
  quality?: number;
  evidencePointer?: string | null;
  deviceSequence?: number;
}

/** SIMULATED loop adapter — synthetic occupancy only */
export class SimulatedLoopAdapter extends BaseSimulatedAdapter {
  capabilities(): AdapterCapabilities {
    return {
      observationTypes: ['loop'],
      canDispatchCommand: false,
      canReadFeedback: false,
      simulationMode: true,
    };
  }

  /** Inject a synthetic loop occupancy event (labeled SIMULATED) */
  emitEvent(event: SimulatedLoopEvent): NormalizedObservation {
    this.requireConnected();
    const obs = this.baseObs({
      observedAt: event.observedAt ?? new Date().toISOString(),
      laneId: event.laneId,
      observationType: 'loop',
      credentialRef: null,
      plateNormalized: null,
      plateJurisdiction: null,
      quality: event.quality ?? 1,
      evidencePointer:
        event.evidencePointer ?? `sim://loop/${this.deviceId}/${event.occupied ? 'occ' : 'clr'}`,
      deviceSequence: event.deviceSequence,
      loopOccupied: event.occupied,
      rawPayload: { label: 'SIMULATED', kind: 'loop', occupied: event.occupied },
    });
    this.emit(obs);
    return obs;
  }
}
