/**
 * SIMULATED edge process entry — Fastify host + durable journal.
 * Label: SIMULATED — not commissioned / not live hardware.
 */

import { loadEdgeConfig } from './config.js';
import { DurableEventLog, ensureEdgeDataDir } from './durable-event-log.js';
import { ObservationPipeline } from './observation-pipeline.js';
import { ObservationForwarder } from './observation-forwarder.js';
import { EdgeHost } from './edge-host.js';
import { startEdgeHttpServer } from './http-server.js';

async function main(): Promise<void> {
  const config = loadEdgeConfig();
  ensureEdgeDataDir(config.dataDir);
  const log = new DurableEventLog({
    dataDir: config.dataDir,
    journalMaxBytes: config.journalMaxBytes,
    queueMaxPending: config.queueMaxPending,
  });
  const pipeline = new ObservationPipeline(log);
  const host = new EdgeHost({ eventLog: log });
  await host.start();

  const forwarder = config.sessionId
    ? new ObservationForwarder({
        baseUrl: config.cloudApiBaseUrl,
        schoolId: config.schoolId,
        sessionId: config.sessionId,
        bearerToken: config.bearerToken,
        maxRetries: config.forwardMaxRetries,
        backoffMs: config.forwardBackoffMs,
        log,
      })
    : undefined;

  const { address } = await startEdgeHttpServer({
    config,
    pipeline,
    log,
    forwarder,
    host,
  });

  console.log(
    JSON.stringify({
      msg: 'SIMULATED edge listening',
      address,
      dataDir: config.dataDir,
      cloudApiBaseUrl: config.cloudApiBaseUrl,
      sessionConfigured: Boolean(config.sessionId),
      simulationMode: true,
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
