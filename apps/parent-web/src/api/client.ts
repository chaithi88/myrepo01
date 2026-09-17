import { CloudGuardianApi, defaultCloudConfigFromEnv } from './cloudClient.js';
import {
  defaultSyntheticConfig,
  SyntheticGuardianApi,
} from './syntheticAdapter.js';
import type { GuardianApiConfig, GuardianTodayApi } from './types.js';

export type ApiMode = 'synthetic' | 'cloud';

export function resolveApiMode(raw?: string | null): ApiMode {
  return raw === 'cloud' ? 'cloud' : 'synthetic';
}

/**
 * Factory: default SYNTHETIC mock (P2-000/P2-002 soft deps).
 * Set VITE_API_MODE=cloud to attempt provisional /v1/guardian/* against cloud-api.
 */
export function createGuardianApi(opts?: {
  mode?: ApiMode;
  config?: Partial<GuardianApiConfig>;
}): GuardianTodayApi {
  const mode = opts?.mode ?? resolveApiMode(import.meta.env.VITE_API_MODE);
  if (mode === 'cloud') {
    const base = defaultCloudConfigFromEnv();
    return new CloudGuardianApi({ ...base, ...opts?.config });
  }
  const base = defaultSyntheticConfig();
  return new SyntheticGuardianApi({ ...base, ...opts?.config });
}

export { CloudGuardianApi, SyntheticGuardianApi };
export type { GuardianTodayApi, GuardianApiConfig };
