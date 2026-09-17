/**
 * SIMULATED signal controller with epoch fencing.
 * Distinguishes requested / acknowledged / observed phases.
 * Timeouts NEVER auto-green. Stale controller epoch rejects commands.
 * Missing feedback → unverified / failed path — not silent success.
 * simulationMode: true — not hardware verified / not commissioned.
 */

import { BaseSimulatedAdapter } from './base-simulated.js';
import type {
  AdapterCapabilities,
  CommandCapableAdapter,
  CommandDispatchResult,
  SignalCommandEnvelope,
  SignalFeedback,
  SignalOutputPhase,
} from './types.js';

export interface SimulatedSignalControllerOptions {
  deviceId: string;
  /** Active controller epoch — commands with other epochs are rejected (INV-09) */
  activeControllerEpoch: number;
  /**
   * When true, acknowledge succeeds but no physical feedback is ever produced
   * (missed exit feedback scenario → unverified).
   */
  suppressFeedback?: boolean;
  /** Wall-clock override for expiry checks (tests) */
  now?: () => Date;
}

interface TrackedCommand {
  envelope: SignalCommandEnvelope;
  phase: SignalOutputPhase;
  acknowledgedAt: string | null;
  observedAt: string | null;
  observedState: string | null;
}

/** SIMULATED signal controller — synthetic actuation only; never live hardware */
export class SimulatedSignalController
  extends BaseSimulatedAdapter
  implements CommandCapableAdapter
{
  private activeEpoch: number;
  private suppressFeedback: boolean;
  private now: () => Date;
  private commands = new Map<string, TrackedCommand>();
  /** Idempotency: same key returns prior result */
  private idempotency = new Map<string, CommandDispatchResult>();

  constructor(options: SimulatedSignalControllerOptions) {
    super(options.deviceId);
    this.activeEpoch = options.activeControllerEpoch;
    this.suppressFeedback = options.suppressFeedback ?? false;
    this.now = options.now ?? (() => new Date());
  }

  capabilities(): AdapterCapabilities {
    return {
      observationTypes: [],
      canDispatchCommand: true,
      canReadFeedback: true,
      simulationMode: true,
    };
  }

  getActiveEpoch(): number {
    return this.activeEpoch;
  }

  /** Simulate controller restart bumping epoch */
  bumpEpoch(): number {
    this.activeEpoch += 1;
    return this.activeEpoch;
  }

  setSuppressFeedback(value: boolean): void {
    this.suppressFeedback = value;
  }

  async dispatchCommand(cmd: SignalCommandEnvelope): Promise<CommandDispatchResult> {
    this.requireConnected();

    const prior = this.idempotency.get(cmd.idempotencyKey);
    if (prior) {
      return { ...prior };
    }

    // Expiry check (INV-10) — timeouts never auto-green; expired commands reject
    const expiresAt = Date.parse(cmd.expiresAt);
    const nowMs = this.now().getTime();
    if (Number.isFinite(expiresAt) && nowMs > expiresAt) {
      const result: CommandDispatchResult = {
        ok: false,
        phase: 'rejected',
        commandId: cmd.commandId,
        code: 'COMMAND_EXPIRED',
        message:
          'SIMULATED: Expired signal command rejected — timeouts never auto-green (INV-10)',
        simulationMode: true,
      };
      this.commands.set(cmd.commandId, {
        envelope: cmd,
        phase: 'rejected',
        acknowledgedAt: null,
        observedAt: null,
        observedState: null,
      });
      this.idempotency.set(cmd.idempotencyKey, result);
      return result;
    }

    // Epoch fencing (INV-09)
    if (cmd.controllerEpoch !== this.activeEpoch) {
      const result: CommandDispatchResult = {
        ok: false,
        phase: 'rejected',
        commandId: cmd.commandId,
        code: 'STALE_EPOCH',
        message: `SIMULATED: Stale controller epoch ${cmd.controllerEpoch} (active ${this.activeEpoch}) — reject (INV-09)`,
        simulationMode: true,
      };
      this.commands.set(cmd.commandId, {
        envelope: cmd,
        phase: 'rejected',
        acknowledgedAt: null,
        observedAt: null,
        observedState: null,
      });
      this.idempotency.set(cmd.idempotencyKey, result);
      return result;
    }

    // Desired movement authorize_exit is requested then acknowledged.
    // Physical observed state is separate — never infer from write success.
    const acknowledgedAt = this.now().toISOString();
    const tracked: TrackedCommand = {
      envelope: cmd,
      phase: 'acknowledged',
      acknowledgedAt,
      observedAt: null,
      observedState: null,
    };

    if (this.suppressFeedback) {
      // Missed exit feedback: acknowledged but observation feedback missing → unverified
      tracked.phase = 'unverified';
      const result: CommandDispatchResult = {
        ok: true,
        phase: 'unverified',
        commandId: cmd.commandId,
        code: 'FEEDBACK_MISSING',
        message:
          'SIMULATED: Command acknowledged but physical feedback missing — unverified (not silent success)',
        acknowledgedAt,
        feedbackPending: true,
        simulationMode: true,
      };
      this.commands.set(cmd.commandId, tracked);
      this.idempotency.set(cmd.idempotencyKey, result);
      return result;
    }

    // With feedback available: still only acknowledged until observeFeedback()
    const result: CommandDispatchResult = {
      ok: true,
      phase: 'acknowledged',
      commandId: cmd.commandId,
      acknowledgedAt,
      feedbackPending: true,
      message:
        'SIMULATED: Command acknowledged — physical observation not yet confirmed',
      simulationMode: true,
    };
    this.commands.set(cmd.commandId, tracked);
    this.idempotency.set(cmd.idempotencyKey, result);
    return result;
  }

  /**
   * Inject physical feedback observation for a previously acknowledged command.
   * Without this call, phase stays acknowledged/unverified — never auto-green.
   */
  observeFeedback(commandId: string, observedState: string): SignalFeedback | null {
    const tracked = this.commands.get(commandId);
    if (!tracked) return null;
    if (tracked.phase === 'rejected' || tracked.phase === 'failed') {
      return this.toFeedback(tracked);
    }
    if (this.suppressFeedback) {
      tracked.phase = 'unverified';
      return this.toFeedback(tracked);
    }

    const matches = observedState === tracked.envelope.expectedState;
    tracked.observedAt = this.now().toISOString();
    tracked.observedState = observedState;
    tracked.phase = matches ? 'observed' : 'failed';

    const prior = this.idempotency.get(tracked.envelope.idempotencyKey);
    if (prior) {
      prior.phase = tracked.phase;
      prior.feedbackPending = false;
      if (!matches) {
        prior.ok = false;
        prior.code = 'FEEDBACK_MISMATCH';
        prior.message = 'SIMULATED: Observed signal state does not match expected';
      }
    }

    return this.toFeedback(tracked);
  }

  /** Mark unverified command as failed path when feedback wait times out (never auto-green) */
  failMissingFeedback(commandId: string): SignalFeedback | null {
    const tracked = this.commands.get(commandId);
    if (!tracked) return null;
    if (tracked.phase === 'acknowledged' || tracked.phase === 'unverified') {
      tracked.phase = 'failed';
      const prior = this.idempotency.get(tracked.envelope.idempotencyKey);
      if (prior) {
        prior.ok = false;
        prior.phase = 'failed';
        prior.code = 'FEEDBACK_TIMEOUT';
        prior.message =
          'SIMULATED: Feedback timeout — failed path (timeouts never auto-green)';
        prior.feedbackPending = false;
      }
    }
    return this.toFeedback(tracked);
  }

  async readFeedback(commandId: string): Promise<SignalFeedback | null> {
    const tracked = this.commands.get(commandId);
    if (!tracked) return null;
    return this.toFeedback(tracked);
  }

  private toFeedback(tracked: TrackedCommand): SignalFeedback {
    return {
      commandId: tracked.envelope.commandId,
      phase: tracked.phase,
      observedAt: tracked.observedAt,
      expectedState: tracked.envelope.expectedState,
      observedState: tracked.observedState,
      simulationMode: true,
    };
  }
}
