/**
 * @rideguard/edge — SIMULATED local edge host (W1-003 + W1-007 durable ingest + W1-014 signal journal).
 * Fastify HTTP host (Nest deferred). No RCC. No live hardware.
 */

export {
  InMemoryEventLog,
  StorageInhibitError,
} from './event-log.js';
export type { LoggedObservation, EventLogPort, DiskPressure } from './event-log.js';
export { DurableEventLog, ensureEdgeDataDir, journalRelativePath } from './durable-event-log.js';
export type { DurableEventLogOptions, JournalRecord } from './durable-event-log.js';
export { DeviceRegistry } from './device-registry.js';
export { ObservationPipeline } from './observation-pipeline.js';
export type { PipelineResult } from './observation-pipeline.js';
export { EdgeHost } from './edge-host.js';
export type { EdgeHostOptions } from './edge-host.js';
export { runScenario, runFixtureFile } from './scenario-runner.js';
export type { ScenarioFixture, ScenarioReport, FixtureEvent } from './scenario-runner.js';
export {
  loadEdgeConfig,
  SIMULATED_SEED,
  looksLikeCompactJwt,
  resolveEdgeBearer,
} from './config.js';
export type { EdgeConfig } from './config.js';
export { ObservationForwarder } from './observation-forwarder.js';
export type {
  ObservationRequest,
  ForwardResult,
  ForwardSuccess,
  ForwardFailure,
  BatchForwardResult,
  BatchForwardSuccess,
  BatchForwardFailure,
  ObservationForwarderOptions,
} from './observation-forwarder.js';
export { buildEdgeHttpApp, startEdgeHttpServer } from './http-server.js';
export type { EdgeHttpDeps } from './http-server.js';

export {
  InMemorySignalJournal,
} from './signal-journal.js';
export type {
  SignalPhaseAppendInput,
  SignalPhaseRecord,
  SignalJournalPort,
} from './signal-journal.js';
export { SignalDispatcher } from './signal-dispatcher.js';
export type { SignalDispatcherOptions } from './signal-dispatcher.js';

