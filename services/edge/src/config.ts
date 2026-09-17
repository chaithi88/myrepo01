/**
 * SIMULATED edge host configuration (env-driven).
 * Seed IDs mirror cloud-api synthetic Oakridge fixture (read-only reference).
 */

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Oakridge synthetic IDs from services/cloud-api/src/db/ids.ts — duplicated as defaults only */
export const SIMULATED_SEED = {
  schoolOak: '22222222-2222-4222-8222-222222222201',
  userOakRcc: '33333333-3333-4333-8333-333333333301',
  tenant: '11111111-1111-4111-8111-111111111111',
} as const;

export interface EdgeConfig {
  simulationMode: true;
  dataDir: string;
  journalMaxBytes: number;
  queueMaxPending: number;
  cloudApiBaseUrl: string;
  schoolId: string;
  /** When empty, forwarder stays disabled until session is set */
  sessionId: string;
  bearerToken: string;
  host: string;
  port: number;
  forwardMaxRetries: number;
  forwardBackoffMs: number;
  /**
   * Live signal actuation — MUST remain false for W1 (SIGNAL_ACTUATION_ENABLED default false).
   * Even simulated authorize_exit never claims live hardware.
   */
  signalActuationEnabled: false;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function loadEdgeConfig(overrides: Partial<EdgeConfig> = {}): EdgeConfig {
  const defaultDataDir = join(__dirname, '..', 'data');
  return {
    simulationMode: true,
    dataDir: overrides.dataDir ?? process.env.EDGE_DATA_DIR ?? defaultDataDir,
    journalMaxBytes: overrides.journalMaxBytes ?? intEnv('EDGE_JOURNAL_MAX_BYTES', 10 * 1024 * 1024),
    queueMaxPending: overrides.queueMaxPending ?? intEnv('EDGE_QUEUE_MAX_PENDING', 1000),
    cloudApiBaseUrl:
      overrides.cloudApiBaseUrl ??
      process.env.CLOUD_API_BASE_URL ??
      'http://127.0.0.1:4000',
    schoolId: overrides.schoolId ?? process.env.EDGE_SCHOOL_ID ?? SIMULATED_SEED.schoolOak,
    sessionId: overrides.sessionId ?? process.env.EDGE_SESSION_ID ?? '',
    bearerToken:
      overrides.bearerToken ?? process.env.EDGE_BEARER_TOKEN ?? SIMULATED_SEED.userOakRcc,
    host: overrides.host ?? process.env.EDGE_HOST ?? '127.0.0.1',
    port: overrides.port ?? intEnv('EDGE_PORT', 4100),
    forwardMaxRetries: overrides.forwardMaxRetries ?? intEnv('EDGE_FORWARD_MAX_RETRIES', 3),
    forwardBackoffMs: overrides.forwardBackoffMs ?? intEnv('EDGE_FORWARD_BACKOFF_MS', 25),
    // SIGNAL_ACTUATION_ENABLED ignored for enablement — always false in W1
    signalActuationEnabled: false,
  };
}
