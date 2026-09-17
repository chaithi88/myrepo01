/**
 * Minimal SIMULATED Fastify edge HTTP host (matches cloud-api stack; Nest deferred).
 * GET /health — storage/inhibit + simulationMode
 * POST /v1/local/observations — pipeline → durable log → optional cloud forward
 */

import Fastify, { type FastifyInstance } from 'fastify';
import type { NormalizedObservation } from '@rideguard/device-adapters';
import type { EdgeConfig } from './config.js';
import type { EventLogPort } from './event-log.js';
import { StorageInhibitError } from './event-log.js';
import type { ObservationPipeline } from './observation-pipeline.js';
import type { ObservationForwarder } from './observation-forwarder.js';
import type { EdgeHost } from './edge-host.js';

export interface EdgeHttpDeps {
  config: EdgeConfig;
  pipeline: ObservationPipeline;
  log: EventLogPort;
  forwarder?: ObservationForwarder;
  /** Optional device host for health device summary */
  host?: EdgeHost;
}

export async function buildEdgeHttpApp(deps: EdgeHttpDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.LOG_LEVEL ? { level: process.env.LOG_LEVEL } : false,
    genReqId: () => `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
  });

  app.get('/health', async () => {
    const pressure = deps.log.diskPressure();
    const deviceHealth = deps.host?.registry.healthSummary();
    return {
      ok: !pressure.inhibitCritical,
      service: 'edge',
      simulationMode: true as const,
      label: 'SIMULATED edge host — not commissioned',
      storage: pressure,
      inhibitCritical: pressure.inhibitCritical,
      pendingForward: deps.log.pendingForwardEventIds().length,
      logAccepted: deps.log.accepted().length,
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
      note: 'Plate/tag evidence is not driver authorization; acknowledged≠observed for signals',
    });
  });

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
