/**
 * SIMULATED signal dispatch + durable phase journal (W1-014).
 * Persist phase changes before returning; never auto-replay actuators on restart.
 * Live actuation stays DISABLED (SIGNAL_ACTUATION_ENABLED default false).
 */

import {
  SimulatedSignalController,
  type CommandDispatchResult,
  type SignalCommandEnvelope,
  type SignalFeedback,
} from '@rideguard/device-adapters';
import type { SignalJournalPort, SignalPhaseRecord } from './signal-journal.js';

export interface SignalDispatcherOptions {
  controller: SimulatedSignalController;
  journal: SignalJournalPort;
  /** Always false in W1; exposed for health / callers */
  actuationEnabled?: boolean;
}

/**
 * Thin edge wrapper: journals requested → terminal phases around SimulatedSignalController.
 * On restart, hydrate journal into controller memory without re-actuating.
 */
export class SignalDispatcher {
  readonly simulationMode = true as const;
  readonly actuationEnabled: false = false;
  private readonly controller: SimulatedSignalController;
  private readonly journal: SignalJournalPort;
  private dispatchCount = 0;

  constructor(options: SignalDispatcherOptions) {
    this.controller = options.controller;
    this.journal = options.journal;
    // Force disabled regardless of options / env
    void options.actuationEnabled;
    this.controller.setPhaseListener((event) => {
      this.journal.appendSignalPhase({
        commandId: event.commandId,
        phase: event.phase,
        controllerEpoch: event.controllerEpoch,
        idempotencyKey: event.idempotencyKey,
        expectedState: event.expectedState,
        observedState: event.observedState,
        code: event.code,
        desiredMovement: event.envelope.desiredMovement,
        envelope: event.envelope,
      });
    });
  }

  getController(): SimulatedSignalController {
    return this.controller;
  }

  /**
   * Reload journaled phases into controller for read/history only.
   * Does NOT auto-replay expired or stale-epoch commands to actuators.
   */
  hydrateFromJournal(): {
    hydratedCommands: number;
    skippedReplay: true;
    note: string;
  } {
    const phases = this.journal.signalPhases();
    // Take latest envelope-bearing record per command for hydrate
    const byCommand = new Map<string, SignalPhaseRecord>();
    for (const p of phases) {
      byCommand.set(p.commandId, p);
    }
    const records = [...byCommand.values()].map((p) => ({
      commandId: p.commandId,
      phase: p.phase,
      controllerEpoch: p.controllerEpoch,
      idempotencyKey: p.idempotencyKey,
      expectedState: p.expectedState,
      observedState: p.observedState,
      code: p.code,
      envelope: p.envelope,
    }));
    this.controller.hydrateFromJournal(records);
    return {
      hydratedCommands: records.length,
      skippedReplay: true,
      note: 'SIMULATED: journal reloaded — expired/stale commands NOT auto-replayed to actuators',
    };
  }

  async dispatch(cmd: SignalCommandEnvelope): Promise<CommandDispatchResult> {
    this.dispatchCount += 1;
    // Controller emits requested then terminal phase; listener persists each before return path
    const result = await this.controller.dispatchCommand(cmd);
    return {
      ...result,
      simulationMode: true,
      message:
        result.message ??
        'SIMULATED: signal dispatch (actuationEnabled=false; acknowledged≠observed)',
    };
  }

  observeFeedback(commandId: string, observedState: string): SignalFeedback | null {
    return this.controller.observeFeedback(commandId, observedState);
  }

  failMissingFeedback(commandId: string): SignalFeedback | null {
    return this.controller.failMissingFeedback(commandId);
  }

  async readFeedback(commandId: string): Promise<SignalFeedback | null> {
    return this.controller.readFeedback(commandId);
  }

  journalPhases(commandId?: string): readonly SignalPhaseRecord[] {
    return this.journal.signalPhases(commandId);
  }

  stats() {
    return {
      dispatchCount: this.dispatchCount,
      actuationEnabled: false as const,
      simulationMode: true as const,
      tracked: this.controller.listTrackedCommands().length,
      journaledPhases: this.journal.signalPhases().length,
    };
  }
}
