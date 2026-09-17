/**
 * Minimal SIMULATED edge host (Fastify HTTP optional; no Nest, no RCC streams yet).
 */

import {
  SimulatedLprAdapter,
  SimulatedLoopAdapter,
  SimulatedRfidAdapter,
  SimulatedSignalController,
  type NormalizedObservation,
} from '@rideguard/device-adapters';
import { DeviceRegistry } from './device-registry.js';
import { ObservationPipeline } from './observation-pipeline.js';
import { InMemoryEventLog, type EventLogPort } from './event-log.js';

export interface EdgeHostOptions {
  controllerEpoch?: number;
  suppressSignalFeedback?: boolean;
  /** Inject durable or in-memory log (default InMemoryEventLog) */
  eventLog?: EventLogPort;
}

/** Two-lane SIMULATED edge host: L1/L2 conceptually at points P1/P2 */
export class EdgeHost {
  readonly simulationMode = true as const;
  readonly registry = new DeviceRegistry();
  readonly pipeline: ObservationPipeline;
  readonly rfid: SimulatedRfidAdapter;
  readonly lpr: SimulatedLprAdapter;
  readonly loop: SimulatedLoopAdapter;
  readonly controller: SimulatedSignalController;
  private buffer: NormalizedObservation[] = [];

  constructor(options: EdgeHostOptions = {}) {
    this.pipeline = new ObservationPipeline(options.eventLog ?? new InMemoryEventLog());
    this.rfid = new SimulatedRfidAdapter('sim-rfid-p1p2');
    this.lpr = new SimulatedLprAdapter('sim-lpr-p1p2');
    this.loop = new SimulatedLoopAdapter('sim-loop-l1l2');
    this.controller = new SimulatedSignalController({
      deviceId: 'sim-signal-ctrl-1',
      activeControllerEpoch: options.controllerEpoch ?? 1,
      suppressFeedback: options.suppressSignalFeedback ?? false,
    });

    this.registry.register(this.rfid);
    this.registry.register(this.lpr);
    this.registry.register(this.loop);
    this.registry.register(this.controller);
  }

  async start(): Promise<void> {
    await this.registry.connectAll();
    this.registry.subscribeAll((obs) => {
      this.buffer.push(obs);
    });
  }

  async stop(): Promise<void> {
    await this.registry.disconnectAll();
  }

  /** Flush buffered adapter emissions through dedupe/conflict pipeline */
  flush(): ReturnType<ObservationPipeline['ingest']> {
    const batch = this.buffer.splice(0, this.buffer.length);
    return this.pipeline.ingest(batch);
  }

  health() {
    const pressure = this.pipeline.log.diskPressure();
    return {
      ...this.registry.healthSummary(),
      logAccepted: this.pipeline.log.accepted().length,
      conflicts: this.pipeline.getConflicts().length,
      storage: pressure,
      inhibitCritical: pressure.inhibitCritical,
      pendingForward: this.pipeline.log.pendingForwardEventIds().length,
      label: 'SIMULATED edge host — not commissioned',
    };
  }
}
