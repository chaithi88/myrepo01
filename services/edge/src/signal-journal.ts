/**
 * SIMULATED signal-command phase journal types (W1-014).
 * Distinguishes requested → acknowledged → observed (or unverified/failed/rejected).
 * Persist-before-return; never auto-green on timeout; no live actuation.
 */

import type {
  DesiredMovement,
  SignalCommandEnvelope,
  SignalOutputPhase,
} from '@rideguard/device-adapters';

export interface SignalPhaseAppendInput {
  commandId: string;
  phase: SignalOutputPhase;
  controllerEpoch: number;
  idempotencyKey: string;
  expectedState: string;
  observedState?: string | null;
  code?: string;
  desiredMovement?: DesiredMovement;
  /** Optional full envelope for hydrate-on-restart (read-only; never auto-replay) */
  envelope?: SignalCommandEnvelope;
}

export interface SignalPhaseRecord {
  kind: 'signal_phase';
  commandId: string;
  phase: SignalOutputPhase;
  controllerEpoch: number;
  idempotencyKey: string;
  expectedState: string;
  observedState: string | null;
  code?: string;
  desiredMovement?: DesiredMovement;
  envelope?: SignalCommandEnvelope;
  persistedAt: string;
  /** Always false in W1 — live actuation disabled */
  actuationEnabled: false;
  simulationMode: true;
}

export interface SignalJournalPort {
  appendSignalPhase(input: SignalPhaseAppendInput): SignalPhaseRecord;
  signalPhases(commandId?: string): readonly SignalPhaseRecord[];
  /** Latest phase per commandId (in append order) */
  latestSignalPhaseByCommand(): Map<string, SignalPhaseRecord>;
}

/** In-memory signal journal for unit tests / EdgeHost without disk */
export class InMemorySignalJournal implements SignalJournalPort {
  readonly simulationMode = true as const;
  private phases: SignalPhaseRecord[] = [];

  appendSignalPhase(input: SignalPhaseAppendInput): SignalPhaseRecord {
    const record: SignalPhaseRecord = {
      kind: 'signal_phase',
      commandId: input.commandId,
      phase: input.phase,
      controllerEpoch: input.controllerEpoch,
      idempotencyKey: input.idempotencyKey,
      expectedState: input.expectedState,
      observedState: input.observedState ?? null,
      code: input.code,
      desiredMovement: input.desiredMovement,
      envelope: input.envelope,
      persistedAt: new Date().toISOString(),
      actuationEnabled: false,
      simulationMode: true,
    };
    this.phases.push(record);
    return record;
  }

  signalPhases(commandId?: string): readonly SignalPhaseRecord[] {
    if (!commandId) return this.phases;
    return this.phases.filter((p) => p.commandId === commandId);
  }

  latestSignalPhaseByCommand(): Map<string, SignalPhaseRecord> {
    const map = new Map<string, SignalPhaseRecord>();
    for (const p of this.phases) {
      map.set(p.commandId, p);
    }
    return map;
  }

  clear(): void {
    this.phases = [];
  }
}
