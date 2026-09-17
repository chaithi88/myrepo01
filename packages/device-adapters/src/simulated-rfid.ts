/**
 * SIMULATED RFID reader adapter.
 * Emits normalized observations. RFID/tag is NOT driver authorization.
 * simulationMode: true — not hardware verified.
 */

import { BaseSimulatedAdapter } from './base-simulated.js';
import type { AdapterCapabilities, NormalizedObservation } from './types.js';

export interface SimulatedRfidRead {
  laneId: string;
  credentialRef: string;
  observedAt?: string;
  quality?: number;
  evidencePointer?: string | null;
  /** Force a specific deviceSequence (for fixture replay) */
  deviceSequence?: number;
}

/** SIMULATED RFID adapter — synthetic reads only */
export class SimulatedRfidAdapter extends BaseSimulatedAdapter {
  capabilities(): AdapterCapabilities {
    return {
      observationTypes: ['rfid'],
      canDispatchCommand: false,
      canReadFeedback: false,
      simulationMode: true,
    };
  }

  /** Inject a synthetic RFID read (labeled SIMULATED) */
  emitRead(read: SimulatedRfidRead): NormalizedObservation {
    this.requireConnected();
    const obs = this.baseObs({
      observedAt: read.observedAt ?? new Date().toISOString(),
      laneId: read.laneId,
      observationType: 'rfid',
      credentialRef: read.credentialRef,
      plateNormalized: null,
      plateJurisdiction: null,
      quality: read.quality ?? 0.99,
      evidencePointer: read.evidencePointer ?? `sim://rfid/${this.deviceId}/${read.credentialRef}`,
      deviceSequence: read.deviceSequence,
      rawPayload: { label: 'SIMULATED', kind: 'rfid', credentialRef: read.credentialRef },
    });
    this.emit(obs);
    return obs;
  }
}
