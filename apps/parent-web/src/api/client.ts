import { CloudGuardianApi, defaultCloudConfigFromEnv } from './cloudClient';
import { SyntheticGuardianApi } from './syntheticAdapter';
import { SEED_IDS } from './demoActors';
import type { ApiMode, GuardianApiConfig, GuardianTodayApi } from './types';

export type { ApiMode };

export function resolveApiMode(raw?: string | null): ApiMode {
  if (raw === 'cloud' || raw === 'synthetic') return raw;
  return 'auto';
}

export async function createGuardianApi(opts?: {
  mode?: ApiMode;
  config?: Partial<GuardianApiConfig>;
}): Promise<{ api: GuardianTodayApi; resolvedMode: 'cloud' | 'synthetic'; autoFellBack: boolean }> {
  const mode = opts?.mode ?? resolveApiMode(process.env.NEXT_PUBLIC_API_MODE);
  const base = defaultCloudConfigFromEnv();
  const config: GuardianApiConfig = { ...base, ...opts?.config };

  if (mode === 'synthetic') {
    return { api: new SyntheticGuardianApi(config), resolvedMode: 'synthetic', autoFellBack: false };
  }

  const cloud = new CloudGuardianApi(config);
  if (mode === 'cloud') {
    return { api: cloud, resolvedMode: 'cloud', autoFellBack: false };
  }

  // auto: prefer live cloud-api when /health ok
  const healthy = await cloud.health();
  if (healthy) {
    return { api: cloud, resolvedMode: 'cloud', autoFellBack: false };
  }
  return {
    api: new SyntheticGuardianApi(config),
    resolvedMode: 'synthetic',
    autoFellBack: true,
  };
}

export { CloudGuardianApi, SyntheticGuardianApi, SEED_IDS, defaultCloudConfigFromEnv };
