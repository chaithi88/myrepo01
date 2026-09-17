/**
 * SIMULATED LPR (license plate recognition) camera adapter.
 * Plate text is evidence only — NOT driver authorization.
 * simulationMode: true — not hardware verified.
 */

import { BaseSimulatedAdapter } from './base-simulated.js';
import type { AdapterCapabilities, NormalizedObservation } from './types.js';

export interface SimulatedLprRead {
  laneId: string;
  plateNormalized: string;
  plateJurisdiction?: string | null;
  observedAt?: string;
  quality?: number;
  evidencePointer?: string | null;
  deviceSequence?: number;
}

/** SIMULATED LPR adapter — synthetic plate reads only */
export class SimulatedLprAdapter extends BaseSimulatedAdapter {
  capabilities(): AdapterCapabilities {
    return {
      observationTypes: ['lpr'],
      canDispatchCommand: false,
      canReadFeedback: false,
      simulationMode: true,
    };
  }

  /** Inject a synthetic LPR read (labeled SIMULATED) */
  emitRead(read: SimulatedLprRead): NormalizedObservation {
    this.requireConnected();
    const plate = read.plateNormalized.toUpperCase().replace(/\s+/g, '');
    const obs = this.baseObs({
      observedAt: read.observedAt ?? new Date().toISOString(),
      laneId: read.laneId,
      observationType: 'lpr',
      credentialRef: null,
      plateNormalized: plate,
      plateJurisdiction: read.plateJurisdiction ?? null,
      quality: read.quality ?? 0.92,
      evidencePointer:
        read.evidencePointer ?? `sim://lpr/${this.deviceId}/${plate}`,
      deviceSequence: read.deviceSequence,
      rawPayload: { label: 'SIMULATED', kind: 'lpr', plateNormalized: plate },
    });
    this.emit(obs);
    return obs;
  }
}
