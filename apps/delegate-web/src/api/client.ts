import { CloudClaimClient } from './cloudClaimClient';
import { MockClaimClient } from './mockClaimClient';
import type { ApiMode, DelegateApiConfig, DelegatePassApi } from './types';

export function readConfigFromEnv(): DelegateApiConfig {
  const ttlRaw = process.env.NEXT_PUBLIC_PRESENTATION_TTL_MS;
  const ttl = ttlRaw ? Number(ttlRaw) : 60_000;
  return {
    baseUrl: process.env.NEXT_PUBLIC_CLOUD_API_URL ?? 'http://127.0.0.1:4000',
    schoolId:
      process.env.NEXT_PUBLIC_SCHOOL_ID ??
      '22222222-2222-4222-8222-222222222201',
    guardianActorId:
      process.env.NEXT_PUBLIC_GUARDIAN_ACTOR_ID ??
      '33333333-3333-4333-8333-333333333306',
    presentationTtlMs: Number.isFinite(ttl) && ttl > 0 ? ttl : 60_000,
    staffBearerToken: process.env.NEXT_PUBLIC_SYNTHETIC_BEARER ?? null,
  };
}

export function readApiMode(): ApiMode {
  const raw = (process.env.NEXT_PUBLIC_API_MODE ?? 'auto').toLowerCase();
  if (raw === 'cloud' || raw === 'synthetic' || raw === 'auto') return raw;
  return 'auto';
}

export async function createDelegateApi(
  mode: ApiMode = readApiMode(),
  config: DelegateApiConfig = readConfigFromEnv(),
): Promise<{ api: DelegatePassApi; resolvedMode: 'cloud' | 'synthetic'; banner: string | null }> {
  if (mode === 'synthetic') {
    return {
      api: new MockClaimClient(config),
      resolvedMode: 'synthetic',
      banner:
        'SYNTHETIC mock fallback — resolve then approve-before-mint (NEXT_PUBLIC_API_MODE=synthetic)',
    };
  }

  const cloud = new CloudClaimClient(config);
  if (mode === 'cloud') {
    return {
      api: cloud,
      resolvedMode: 'cloud',
      banner:
        'Live cloud (P2-012): resolve=GET only; approve-access then mint; renew needs prior approve',
    };
  }

  // auto: prefer live APIs when cloud-api is reachable
  const ok = await cloud.health();
  if (ok) {
    return {
      api: cloud,
      resolvedMode: 'cloud',
      banner:
        'Auto→cloud (P2-012): eligible resolve does not mint; confirm possession then mint/renew',
    };
  }
  return {
    api: new MockClaimClient(config),
    resolvedMode: 'synthetic',
    banner: 'Auto→SYNTHETIC fallback (cloud-api unreachable)',
  };
}
