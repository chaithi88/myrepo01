/**
 * SIMULATED device-adapter types aligned to packages/contracts/commands/observation.schema.json
 * and signal-command.schema.json. Not hardware verified.
 */

export type ObservationType = 'rfid' | 'lpr' | 'loop' | 'manual';

/** Normalized observation matching IngestObservation (+ receivedAt, simulation label). */
export interface NormalizedObservation {
  deviceId: string;
  deviceSequence: number;
  observedAt: string; // date-time UTC
  receivedAt: string; // date-time UTC when adapter received/emitted
  laneId: string;
  observationType: ObservationType;
  credentialRef: string | null;
  plateNormalized: string | null;
  plateJurisdiction: string | null;
  quality: number; // 0..1
  evidencePointer: string | null;
  /** Always true for simulator adapters — never claim hardware verified */
  simulationMode: true;
  /** Optional loop occupancy hint for loop adapters */
  loopOccupied?: boolean;
  /** Raw vendor payload retained briefly (synthetic only) */
  rawPayload?: unknown;
}

export type AdapterHealthStatus = 'healthy' | 'degraded' | 'offline' | 'unknown';

export interface AdapterHealth {
  deviceId: string;
  status: AdapterHealthStatus;
  simulationMode: true;
  lastObservationAt: string | null;
  detail?: string;
}

export interface AdapterCapabilities {
  observationTypes: ObservationType[];
  canDispatchCommand: boolean;
  canReadFeedback: boolean;
  simulationMode: true;
}

export type ObservationListener = (obs: NormalizedObservation) => void;

/**
 * Core adapter interface (spec 06).
 * SIMULATED implementations only in this package for W1-003.
 */
export interface DeviceAdapter {
  readonly deviceId: string;
  readonly simulationMode: true;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  health(): AdapterHealth;
  capabilities(): AdapterCapabilities;
  subscribeObservations(listener: ObservationListener): () => void;
}

/** Desired movement from signal-command.schema.json */
export type DesiredMovement = 'hold' | 'authorize_exit';

/**
 * Distinguishes requested / acknowledged / observed — never infer physical
 * light state from API write success alone.
 */
export type SignalOutputPhase =
  | 'idle'
  | 'requested'
  | 'acknowledged'
  | 'observed'
  | 'unverified'
  | 'failed'
  | 'rejected';

export interface SignalCommandEnvelope {
  tenantId: string;
  schoolId: string;
  sessionId: string;
  commandId: string;
  batchId: string;
  controllerEpoch: number;
  desiredMovement: DesiredMovement;
  expectedState: string;
  interlockEvidenceRef: string;
  expiresAt: string;
  issuer: string;
  idempotencyKey: string;
}

export interface CommandDispatchResult {
  ok: boolean;
  phase: SignalOutputPhase;
  commandId: string;
  code?: string;
  message?: string;
  acknowledgedAt?: string;
  /** True when write succeeded but physical feedback is missing */
  feedbackPending?: boolean;
  simulationMode: true;
}

export interface SignalFeedback {
  commandId: string;
  phase: SignalOutputPhase;
  observedAt: string | null;
  expectedState: string;
  observedState: string | null;
  simulationMode: true;
}

export interface CommandCapableAdapter extends DeviceAdapter {
  dispatchCommand(cmd: SignalCommandEnvelope): Promise<CommandDispatchResult>;
  readFeedback(commandId: string): Promise<SignalFeedback | null>;
}

/** RFID vs LPR disagreement on same lane/window — flag for human, do not auto-authorize */
export interface AssociationConflict {
  kind: 'rfid_lpr_mismatch';
  laneId: string;
  windowStart: string;
  windowEnd: string;
  rfidCredentialRef: string | null;
  lprPlateNormalized: string | null;
  rfidObservation: NormalizedObservation;
  lprObservation: NormalizedObservation;
  /** Explicit: plate/tag is NOT driver authorization */
  requiresHumanResolution: true;
  autoAuthorize: false;
  simulationMode: true;
  message: string;
}

export interface DedupeResult {
  accepted: NormalizedObservation[];
  duplicates: NormalizedObservation[];
}
