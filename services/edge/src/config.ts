/**
 * SIMULATED edge host configuration (env-driven).
 * Seed IDs mirror cloud-api synthetic Oakridge fixture (read-only reference).
 *
 * Auth (TASK-P2-019d / P2-018 / SEC-003 client follow-up):
 * cloud-api default AUTH_MODE=signed-synthetic rejects raw
 * `Authorization: Bearer <app_user.id>` with UNSIGNED_TOKEN_REJECTED.
 * loadEdgeConfig therefore mints a compact HS256 JWT via @rideguard/api-client
 * unless EDGE_BEARER_TOKEN is already a 3-segment JWT.
 *
 * LOCAL DEMO ONLY — not OIDC / not a production IdP (ADR-006 remains proposed).
 * Do NOT set AUTH_MODE=legacy-user-id except emergency local debug. Prefer mint.
 * Does not close SEC-004. No G1.
 */

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import {
  mintSyntheticToken,
  resolveLocalSyntheticBearer,
} from '@rideguard/api-client';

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
  /**
   * Synthetic actor (app_user.id) used as JWT `sub` when minting.
   * Env: EDGE_ACTOR_ID (default Oakridge RCC seed).
   */
  actorId: string;
  /**
   * Signed synthetic HS256 JWT (LOCAL DEMO ONLY).
   * Never a raw app_user.id — loadEdgeConfig mints when EDGE_BEARER_TOKEN is
   * missing or is not a compact JWT (3 dot-separated segments).
   */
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

/** True when value looks like a compact JWT (three non-empty dot-separated segments). */
export function looksLikeCompactJwt(token: string): boolean {
  const parts = String(token ?? '').trim().split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

/**
 * Resolve Authorization Bearer for edge → cloud-api.
 * Prefer a pre-minted compact JWT; otherwise mint for actorId.
 * Never returns a raw UUID. LOCAL DEMO ONLY — not OIDC.
 *
 * Uses resolveLocalSyntheticBearer / mintSyntheticToken from @rideguard/api-client
 * (do not fork the mint algorithm). Align SYNTHETIC_AUTH_HMAC_SECRET /
 * SYNTHETIC_AUTH_AUD / SYNTHETIC_AUTH_TTL_SEC with cloud-api.
 */
export function resolveEdgeBearer(actorId: string, candidate?: string | null): string {
  const trimmed = candidate?.trim();
  if (trimmed && looksLikeCompactJwt(trimmed)) {
    return trimmed;
  }
  const resolved = resolveLocalSyntheticBearer(actorId);
  if (looksLikeCompactJwt(resolved)) {
    return resolved;
  }
  // SYNTHETIC_BEARER / explicit helper input was a raw UUID — mint instead.
  return mintSyntheticToken(actorId);
}

export function loadEdgeConfig(overrides: Partial<EdgeConfig> = {}): EdgeConfig {
  const defaultDataDir = join(__dirname, '..', 'data');
  const actorId =
    overrides.actorId?.trim() ||
    process.env.EDGE_ACTOR_ID?.trim() ||
    SIMULATED_SEED.userOakRcc;
  const candidate = overrides.bearerToken ?? process.env.EDGE_BEARER_TOKEN;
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
    actorId,
    bearerToken: resolveEdgeBearer(actorId, candidate),
    host: overrides.host ?? process.env.EDGE_HOST ?? '127.0.0.1',
    port: overrides.port ?? intEnv('EDGE_PORT', 4100),
    forwardMaxRetries: overrides.forwardMaxRetries ?? intEnv('EDGE_FORWARD_MAX_RETRIES', 3),
    forwardBackoffMs: overrides.forwardBackoffMs ?? intEnv('EDGE_FORWARD_BACKOFF_MS', 25),
    // SIGNAL_ACTUATION_ENABLED ignored for enablement — always false in W1
    signalActuationEnabled: false,
  };
}
