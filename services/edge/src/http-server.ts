/**
 * Minimal SIMULATED Fastify edge HTTP host (matches cloud-api stack; Nest deferred).
 * GET /health — storage/inhibit + simulationMode + actuationEnabled:false
 * POST /v1/local/observations — pipeline → durable log → optional cloud forward
 * POST /v1/local/signals/dispatch — journaled simulated signal command
 * POST /v1/local/signals/feedback — inject observe / fail-missing feedback
 */

import Fastify, { type FastifyInstance } from 'fastify';
import type {
  NormalizedObservation,
  SignalCommandEnvelope,
} from '@rideguard/device-adapters';
import type { EdgeConfig } from './config.js';
import type { EventLogPort } from './event-log.js';
import { StorageInhibitError } from './event-log.js';
import type { ObservationPipeline } from './observation-pipeline.js';
import type { ObservationForwarder } from './observation-forwarder.js';
import type { EdgeHost } from './edge-host.js';
import type { SignalDispatcher } from './signal-dispatcher.js';

export interface EdgeHttpDeps {
  config: EdgeConfig;
  pipeline: ObservationPipeline;
  log: EventLogPort;
  forwarder?: ObservationForwarder;
  /** Optional device host for health device summary */
  host?: EdgeHost;
  /** Optional journaling signal dispatcher (W1-014) */
  signals?: SignalDispatcher;
}

export async function buildEdgeHttpApp(deps: EdgeHttpDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.LOG_LEVEL ? { level: process.env.LOG_LEVEL } : false,
    genReqId: () => `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
  });

  const signals = (): SignalDispatcher | undefined => deps.signals ?? deps.host?.signals;

  app.get('/health', async () => {
    const pressure = deps.log.diskPressure();
    const deviceHealth = deps.host?.registry.healthSummary();
    const dispatcher = signals();
    return {
      ok: !pressure.inhibitCritical,
      service: 'edge',
      simulationMode: true as const,
      label: 'SIMULATED edge host - not commissioned; live actuation DISABLED',
      actuationEnabled: false as const,
      signalActuationEnabled: deps.config.signalActuationEnabled,
      storage: pressure,
      inhibitCritical: pressure.inhibitCritical,
      pendingForward: deps.log.pendingForwardEventIds().length,
      logAccepted: deps.log.accepted().length,
      signalJournalPhases: dispatcher?.journalPhases().length ?? 0,
      cloudApiBaseUrl: deps.config.cloudApiBaseUrl,
      schoolId: deps.config.schoolId,
      sessionConfigured: Boolean(deps.config.sessionId || deps.forwarder?.getSessionId()),
      devices: deviceHealth?.devices ?? [],
    };
  });

  app.post<{
    Body: NormalizedObservation | { observations: NormalizedObservation[] };
  }>('/v1/local/observations', async (req, reply) => {
    const body = req.body;
    const observations: NormalizedObservation[] = Array.isArray(
      (body as { observations?: NormalizedObservation[] }).observations,
    )
      ? (body as { observations: NormalizedObservation[] }).observations
      : [body as NormalizedObservation];

    for (const obs of observations) {
      if (obs.simulationMode !== true) {
        return reply.status(400).send({
          code: 'SIMULATION_REQUIRED',
          message: 'SIMULATED edge host rejects observations without simulationMode:true',
          simulationMode: true,
        });
      }
    }

    let result;
    try {
      result = deps.pipeline.ingest(observations);
    } catch (err) {
      if (err instanceof StorageInhibitError) {
        return reply.status(503).send({
          code: err.code,
          message: err.message,
          storage: err.pressure,
          simulationMode: true,
        });
      }
      throw err;
    }

    const forwardResults = [];
    if (deps.forwarder && deps.forwarder.getSessionId()) {
      const toForward = result.logged.filter((e) => !e.duplicate);
      // Local persist already done; forward without re-acking adapters
      if (toForward.length === 1) {
        forwardResults.push(await deps.forwarder.forwardLogged(toForward[0]!));
      } else if (toForward.length > 1) {
        const batch = await deps.forwarder.forwardBatch(toForward);
        forwardResults.push(batch);
      }
    }

    return reply.status(202).send({
      simulationMode: true,
      accepted: result.accepted.length,
      duplicates: result.duplicates.length,
      conflicts: result.conflicts.length,
      inhibitCritical: deps.log.diskPressure().inhibitCritical,
      forward: forwardResults,
      note: 'Plate/tag evidence is not driver authorization; acknowledged!=observed for signals',
    });
  });

  app.post<{ Body: SignalCommandEnvelope }>('/v1/local/signals/dispatch', async (req, reply) => {
    const dispatcher = signals();
    if (!dispatcher) {
      return reply.status(503).send({
        code: 'SIGNAL_DISPATCHER_UNAVAILABLE',
        message: 'SIMULATED: signal dispatcher not wired',
        simulationMode: true,
        actuationEnabled: false,
      });
    }
    const cmd = req.body;
    if (!cmd?.commandId || !cmd?.idempotencyKey || !cmd?.expiresAt) {
      return reply.status(400).send({
        code: 'INVALID_SIGNAL_COMMAND',
        message: 'SIMULATED: commandId, idempotencyKey, expiresAt required',
        simulationMode: true,
        actuationEnabled: false,
      });
    }
    const result = await dispatcher.dispatch(cmd);
    const phases = dispatcher.journalPhases(cmd.commandId);
    return reply.status(result.ok ? 202 : 409).send({
      ...result,
      actuationEnabled: false,
      simulationMode: true,
      journaledPhases: phases.map((p) => ({
        phase: p.phase,
        code: p.code,
        persistedAt: p.persistedAt,
      })),
      note: 'SIMULATED: acknowledged!=observed; live actuation DISABLED',
    });
  });

  app.post<{
    Body: {
      commandId: string;
      kind: 'observe' | 'fail_missing';
      observedState?: string;
    };
  }>('/v1/local/signals/feedback', async (req, reply) => {
    const dispatcher = signals();
    if (!dispatcher) {
      return reply.status(503).send({
        code: 'SIGNAL_DISPATCHER_UNAVAILABLE',
        message: 'SIMULATED: signal dispatcher not wired',
        simulationMode: true,
        actuationEnabled: false,
      });
    }
    const { commandId, kind, observedState } = req.body ?? {};
    if (!commandId || (kind !== 'observe' && kind !== 'fail_missing')) {
      return reply.status(400).send({
        code: 'INVALID_FEEDBACK',
        message: 'SIMULATED: commandId and kind=observe|fail_missing required',
        simulationMode: true,
        actuationEnabled: false,
      });
    }
    let fb;
    if (kind === 'observe') {
      if (!observedState) {
        return reply.status(400).send({
          code: 'OBSERVED_STATE_REQUIRED',
          message: 'SIMULATED: observedState required for kind=observe',
          simulationMode: true,
          actuationEnabled: false,
        });
      }
      fb = dispatcher.observeFeedback(commandId, observedState);
    } else {
      fb = dispatcher.failMissingFeedback(commandId);
    }
    if (!fb) {
      return reply.status(404).send({
        code: 'COMMAND_NOT_FOUND',
        message: 'SIMULATED: unknown commandId',
        simulationMode: true,
        actuationEnabled: false,
      });
    }
    const phases = dispatcher.journalPhases(commandId);
    const code =
      fb.phase === 'failed'
        ? kind === 'fail_missing'
          ? 'FEEDBACK_TIMEOUT'
          : 'FEEDBACK_MISMATCH'
        : undefined;
    return reply.status(200).send({
      ...fb,
      ok: fb.phase === 'observed',
      code,
      actuationEnabled: false,
      journaledPhases: phases.map((p) => ({
        phase: p.phase,
        code: p.code,
        persistedAt: p.persistedAt,
      })),
      note: 'SIMULATED: feedback path - timeouts never auto-green',
    });
  });

  app.get<{ Params: { commandId: string } }>(
    '/v1/local/signals/:commandId',
    async (req) => {
      const dispatcher = signals();
      if (!dispatcher) {
        return {
          code: 'SIGNAL_DISPATCHER_UNAVAILABLE',
          simulationMode: true as const,
          actuationEnabled: false as const,
        };
      }
      const phases = dispatcher.journalPhases(req.params.commandId);
      const feedback = await dispatcher.readFeedback(req.params.commandId);
      return {
        commandId: req.params.commandId,
        feedback,
        phases,
        actuationEnabled: false as const,
        simulationMode: true as const,
      };
    },
  );

  return app;
}

export async function startEdgeHttpServer(
  deps: EdgeHttpDeps,
): Promise<{ app: FastifyInstance; address: string }> {
  const app = await buildEdgeHttpApp(deps);
  const address = await app.listen({
    host: deps.config.host,
    port: deps.config.port,
  });
  return { app, address };
}
