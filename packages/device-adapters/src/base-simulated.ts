/**
 * Base helpers for SIMULATED adapters — never claim hardware verified.
 */

import type {
  AdapterCapabilities,
  AdapterHealth,
  DeviceAdapter,
  NormalizedObservation,
  ObservationListener,
  ObservationType,
} from './types.js';

export abstract class BaseSimulatedAdapter implements DeviceAdapter {
  readonly simulationMode = true as const;
  protected connected = false;
  protected sequence = 0;
  protected lastObservationAt: string | null = null;
  private listeners = new Set<ObservationListener>();

  constructor(readonly deviceId: string) {}

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  health(): AdapterHealth {
    return {
      deviceId: this.deviceId,
      status: this.connected ? 'healthy' : 'offline',
      simulationMode: true,
      lastObservationAt: this.lastObservationAt,
      detail: 'SIMULATED adapter — not hardware verified',
    };
  }

  abstract capabilities(): AdapterCapabilities;

  subscribeObservations(listener: ObservationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  protected emit(obs: NormalizedObservation): void {
    this.lastObservationAt = obs.receivedAt;
    for (const listener of this.listeners) {
      listener(obs);
    }
  }

  protected nextSequence(): number {
    const seq = this.sequence;
    this.sequence += 1;
    return seq;
  }

  protected baseObs(
    partial: Omit<NormalizedObservation, 'deviceId' | 'deviceSequence' | 'receivedAt' | 'simulationMode'> & {
      deviceSequence?: number;
      receivedAt?: string;
    },
  ): NormalizedObservation {
    const receivedAt = partial.receivedAt ?? new Date().toISOString();
    return {
      deviceId: this.deviceId,
      deviceSequence: partial.deviceSequence ?? this.nextSequence(),
      observedAt: partial.observedAt,
      receivedAt,
      laneId: partial.laneId,
      observationType: partial.observationType,
      credentialRef: partial.credentialRef ?? null,
      plateNormalized: partial.plateNormalized ?? null,
      plateJurisdiction: partial.plateJurisdiction ?? null,
      quality: partial.quality ?? 1,
      evidencePointer: partial.evidencePointer ?? null,
      simulationMode: true,
      loopOccupied: partial.loopOccupied,
      rawPayload: partial.rawPayload,
    };
  }

  protected requireConnected(): void {
    if (!this.connected) {
      throw new Error(`SIMULATED adapter ${this.deviceId} is not connected`);
    }
  }

  protected observationTypes(): ObservationType[] {
    return this.capabilities().observationTypes;
  }
}
