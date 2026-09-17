/**
 * @rideguard/device-adapters — SIMULATED adapters only (W1-003 / RG-007).
 * Not hardware verified. Not bench/field commissioned.
 */

export type {
  ObservationType,
  NormalizedObservation,
  AdapterHealthStatus,
  AdapterHealth,
  AdapterCapabilities,
  ObservationListener,
  DeviceAdapter,
  DesiredMovement,
  SignalOutputPhase,
  SignalCommandEnvelope,
  CommandDispatchResult,
  SignalFeedback,
  CommandCapableAdapter,
  AssociationConflict,
  DedupeResult,
} from './types.js';

export { dedupeObservations } from './dedupe.js';
export type { DedupeOptions } from './dedupe.js';

export { detectAssociationConflicts } from './conflict.js';
export type { ConflictWindowOptions } from './conflict.js';

export { BaseSimulatedAdapter } from './base-simulated.js';

export { SimulatedRfidAdapter } from './simulated-rfid.js';
export type { SimulatedRfidRead } from './simulated-rfid.js';

export { SimulatedLprAdapter } from './simulated-lpr.js';
export type { SimulatedLprRead } from './simulated-lpr.js';

export { SimulatedLoopAdapter } from './simulated-loop.js';
export type { SimulatedLoopEvent } from './simulated-loop.js';

export { SimulatedSignalController } from './simulated-signal-controller.js';
export type { SimulatedSignalControllerOptions } from './simulated-signal-controller.js';

export type { SignalPhaseListener } from './simulated-signal-controller.js';
