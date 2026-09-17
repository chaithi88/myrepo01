/**
 * SIMULATED signal controller with epoch fencing.
 * Distinguishes requested / acknowledged / observed phases.
 * Timeouts NEVER auto-green. Stale controller epoch rejects commands.
 * Missing feedback → unverified / failed path — not silent success.
 * Live actuation stays DISABLED — simulationMode: true only.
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

export type SignalPhaseListener = (event: {
  commandId: string;
  phase: SignalOutputPhase;
  controllerEpoch: number;
  idempotencyKey: string;
  expectedState: string;
  observedState?: string | null;
  code?: string;
  envelope: SignalCommandEnvelope;
}) => void;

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
  /**
   * Live actuation switch — MUST remain false for W1.
   * Even authorize_exit stays simulated; never claims hardware write.
   */
  actuationEnabled?: boolean;
  /** Optional phase hook (edge journal uses this) */
  onPhaseChange?: SignalPhaseListener;
}

interface TrackedCommand {
  envelope: SignalCommandEnvelope;
  phase: SignalOutputPhase;
  acknowledgedAt: string | null;
  observedAt: string | null;
  observedState: string | null;
  code?: string;
}

function envActuationEnabled(): boolean {
  const raw = process.env.SIGNAL_ACTUATION_ENABLED;
  if (raw === undefined || raw === '') return false;
  return raw === '1' || raw.toLowerCase() === 'true';
}

/** SIMULATED signal controller — synthetic actuation only; never live hardware */
export class SimulatedSignalController
  extends BaseSimulatedAdapter
  implements CommandCapableAdapter
{
  private activeEpoch: number;
  private suppressFeedback: boolean;
  private now: () => Date;
  private actuationEnabled: boolean;
  private onPhaseChange?: SignalPhaseListener;
  private commands = new Map<string, TrackedCommand>();
  /** Idempotency: same key returns prior result */
  private idempotency = new Map<string, CommandDispatchResult>();

  constructor(options: SimulatedSignalControllerOptions) {
    super(options.deviceId);
    this.activeEpoch = options.activeControllerEpoch;
    this.suppressFeedback = options.suppressFeedback ?? false;
    this.now = options.now ?? (() => new Date());
    // Default false; env default false; never treat as live even if caller passes true in W1
    this.actuationEnabled = false;
    if (options.actuationEnabled === true || envActuationEnabled()) {
      // Keep disabled — W1 product boundary: no live actuation
      this.actuationEnabled = false;
    }
    this.onPhaseChange = options.onPhaseChange;
  }

  capabilities(): AdapterCapabilities {
    return {
      observationTypes: [],
      canDispatchCommand: true,
      canReadFeedback: true,
      simulationMode: true,
    };
  }

  isActuationEnabled(): boolean {
    return this.actuationEnabled;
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

  setPhaseListener(listener: SignalPhaseListener | undefined): void {
    this.onPhaseChange = listener;
  }

  /** Inspect tracked commands (tests / journal reload inspection) */
  listTrackedCommands(): ReadonlyArray<{
    commandId: string;
    phase: SignalOutputPhase;
    controllerEpoch: number;
    expiresAt: string;
    idempotencyKey: string;
    expectedState: string;
    observedState: string | null;
    code?: string;
  }> {
    return [...this.commands.values()].map((t) => ({
      commandId: t.envelope.commandId,
      phase: t.phase,
      controllerEpoch: t.envelope.controllerEpoch,
      expiresAt: t.envelope.expiresAt,
      idempotencyKey: t.envelope.idempotencyKey,
      expectedState: t.envelope.expectedState,
      observedState: t.observedState,
      code: t.code,
    }));
  }

  /**
   * Reload journaled phases into memory for read/history ONLY.
   * Does NOT dispatch or actuate — expired/stale commands are never auto-replayed.
   */
  hydrateFromJournal(
    records: ReadonlyArray<{
      commandId: string;
      phase: SignalOutputPhase;
      controllerEpoch: number;
      idempotencyKey: string;
      expectedState: string;
      observedState?: string | null;
      code?: string;
      envelope?: SignalCommandEnvelope;
    }>,
  ): void {
    for (const rec of records) {
      const existing = this.commands.get(rec.commandId);
      const envelope: SignalCommandEnvelope =
        rec.envelope ??
        existing?.envelope ??
        ({
          tenantId: 'hydrated',
          schoolId: 'hydrated',
          sessionId: 'hydrated',
          commandId: rec.commandId,
          batchId: 'hydrated',
          controllerEpoch: rec.controllerEpoch,
          desiredMovement: 'authorize_exit',
          expectedState: rec.expectedState,
          interlockEvidenceRef: 'sim://hydrated',
          expiresAt: '1970-01-01T00:00:00.000Z',
          issuer: 'journal-hydrate',
          idempotencyKey: rec.idempotencyKey,
        } satisfies SignalCommandEnvelope);

      const tracked: TrackedCommand = {
        envelope,
        phase: rec.phase,
        acknowledgedAt:
          rec.phase === 'acknowledged' ||
          rec.phase === 'unverified' ||
          rec.phase === 'observed' ||
          rec.phase === 'failed'
            ? this.now().toISOString()
            : null,
        observedAt: rec.phase === 'observed' || rec.phase === 'failed' ? this.now().toISOString() : null,
        observedState: rec.observedState ?? null,
        code: rec.code,
      };
      this.commands.set(rec.commandId, tracked);

      // Restore idempotency snapshot without re-dispatch
      const result: CommandDispatchResult = {
        ok:
          rec.phase === 'acknowledged' ||
          rec.phase === 'observed' ||
          rec.phase === 'unverified' ||
          rec.phase === 'requested',
        phase: rec.phase,
        commandId: rec.commandId,
        code: rec.code,
        feedbackPending:
          rec.phase === 'acknowledged' ||
          rec.phase === 'unverified' ||
          rec.phase === 'requested',
        simulationMode: true,
        message: 'SIMULATED: hydrated from journal — not re-actuated',
      };
      if (rec.phase === 'failed' || rec.phase === 'rejected') {
        result.ok = false;
      }
      this.idempotency.set(rec.idempotencyKey, result);
    }
  }

  private emitPhase(
    tracked: TrackedCommand,
    phase: SignalOutputPhase,
    code?: string,
  ): void {
    tracked.phase = phase;
    if (code) tracked.code = code;
    this.onPhaseChange?.({
      commandId: tracked.envelope.commandId,
      phase,
      controllerEpoch: tracked.envelope.controllerEpoch,
      idempotencyKey: tracked.envelope.idempotencyKey,
      expectedState: tracked.envelope.expectedState,
      observedState: tracked.observedState,
      code: code ?? tracked.code,
      envelope: tracked.envelope,
    });
  }

  async dispatchCommand(cmd: SignalCommandEnvelope): Promise<CommandDispatchResult> {
    this.requireConnected();

    const prior = this.idempotency.get(cmd.idempotencyKey);
    if (prior) {
      return { ...prior };
    }

    // Explicit requested phase BEFORE acknowledge/reject (persist hook fires here)
    const tracked: TrackedCommand = {
      envelope: cmd,
      phase: 'requested',
      acknowledgedAt: null,
      observedAt: null,
      observedState: null,
    };
    this.commands.set(cmd.commandId, tracked);
    this.emitPhase(tracked, 'requested');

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
      this.emitPhase(tracked, 'rejected', 'COMMAND_EXPIRED');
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
      this.emitPhase(tracked, 'rejected', 'STALE_EPOCH');
      this.idempotency.set(cmd.idempotencyKey, result);
      return result;
    }

    // Desired movement authorize_exit is requested then acknowledged.
    // Physical observed state is separate — never infer from write success.
    // actuationEnabled is always false — simulation labels only.
    const acknowledgedAt = this.now().toISOString();
    tracked.acknowledgedAt = acknowledgedAt;

    if (this.suppressFeedback) {
      // Missed exit feedback: acknowledged then unverified — not silent success
      this.emitPhase(tracked, 'acknowledged');
      this.emitPhase(tracked, 'unverified', 'FEEDBACK_MISSING');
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
      this.idempotency.set(cmd.idempotencyKey, result);
      return result;
    }

    this.emitPhase(tracked, 'acknowledged');
    const result: CommandDispatchResult = {
      ok: true,
      phase: 'acknowledged',
      commandId: cmd.commandId,
      acknowledgedAt,
      feedbackPending: true,
      message:
        'SIMULATED: Command acknowledged — physical observation not yet confirmed (actuationEnabled=false)',
      simulationMode: true,
    };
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
      this.emitPhase(tracked, 'unverified', 'FEEDBACK_MISSING');
      return this.toFeedback(tracked);
    }

    const matches = observedState === tracked.envelope.expectedState;
    tracked.observedAt = this.now().toISOString();
    tracked.observedState = observedState;
    const phase: SignalOutputPhase = matches ? 'observed' : 'failed';
    const code = matches ? undefined : 'FEEDBACK_MISMATCH';
    this.emitPhase(tracked, phase, code);

    const prior = this.idempotency.get(tracked.envelope.idempotencyKey);
    if (prior) {
      prior.phase = tracked.phase;
      prior.feedbackPending = false;
      if (!matches) {
        prior.ok = false;
        prior.code = 'FEEDBACK_MISMATCH';
        prior.message = 'SIMULATED: Observed signal state does not match expected (FEEDBACK_MISMATCH)';
      }
    }

    return this.toFeedback(tracked);
  }

  /** Mark unverified command as failed path when feedback wait times out (never auto-green) */
  failMissingFeedback(commandId: string): SignalFeedback | null {
    const tracked = this.commands.get(commandId);
    if (!tracked) return null;
    if (tracked.phase === 'acknowledged' || tracked.phase === 'unverified' || tracked.phase === 'requested') {
      this.emitPhase(tracked, 'failed', 'FEEDBACK_TIMEOUT');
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
