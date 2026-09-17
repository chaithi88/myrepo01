/**
 * @rideguard/edge — SIMULATED local edge host (W1-003).
 * Not a full Nest workflow host. No RCC. No live hardware.
 */

export { InMemoryEventLog } from './event-log.js';
export type { LoggedObservation } from './event-log.js';
export { DeviceRegistry } from './device-registry.js';
export { ObservationPipeline } from './observation-pipeline.js';
export type { PipelineResult } from './observation-pipeline.js';
export { EdgeHost } from './edge-host.js';
export type { EdgeHostOptions } from './edge-host.js';
export { runScenario, runFixtureFile } from './scenario-runner.js';
export type { ScenarioFixture, ScenarioReport, FixtureEvent } from './scenario-runner.js';
