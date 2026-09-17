/**
 * SYNTHETIC mock adapter for ParentView Today.
 * Labeled mock — UI and handoff must say synthetic. Swap to cloud client when
 * P2-002 guardian/Today routes exist (same GuardianTodayApi shape).
 */

import { GuardianApiError } from './errors.js';
import {
  isDeniedActor,
  SYNTHETIC_IDS,
  syntheticMeFor,
  syntheticTodayFor,
} from './syntheticSeed.js';
import type { GuardianApiConfig, GuardianMe, GuardianTodayApi, TodaySnapshot } from './types.js';

export class SyntheticGuardianApi implements GuardianTodayApi {
  readonly mode = 'synthetic' as const;
  private latencyMs: number;

  constructor(
    private readonly config: GuardianApiConfig,
    opts?: { latencyMs?: number },
  ) {
    this.latencyMs = opts?.latencyMs ?? 80;
  }

  get actorId(): string {
    return this.config.actorId;
  }

  get schoolId(): string {
    return this.config.schoolId;
  }

  private async delay(signal?: AbortSignal): Promise<void> {
    if (this.latencyMs <= 0) return;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, this.latencyMs);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(new GuardianApiError(0, { code: 'ABORTED', message: 'Aborted' }, 'Aborted'));
        },
        { once: true },
      );
    });
  }

  async getMe(signal?: AbortSignal): Promise<GuardianMe> {
    await this.delay(signal);
    return syntheticMeFor(this.config.actorId);
  }

  async getToday(
    schoolId: string,
    opts?: { etag?: string | null; signal?: AbortSignal },
  ): Promise<TodaySnapshot | null> {
    await this.delay(opts?.signal);

    if (isDeniedActor(this.config.actorId, schoolId)) {
      throw new GuardianApiError(
        403,
        {
          code: 'RELATIONSHIP_DENIED',
          message:
            'No authorized relationship for this school. Access is unavailable.',
        },
        'Denied',
      );
    }

    const snap = syntheticTodayFor(
      this.config.actorId,
      schoolId,
      new Date().toISOString(),
    );

    if (opts?.etag && opts.etag === snap.etag) {
      return null; // 304 Not Modified semantics
    }
    return snap;
  }
}

export function defaultSyntheticConfig(): GuardianApiConfig {
  return {
    baseUrl: 'synthetic://local',
    actorId: import.meta.env.VITE_ACTOR_ID ?? SYNTHETIC_IDS.guardianAvery,
    schoolId: import.meta.env.VITE_SCHOOL_ID ?? SYNTHETIC_IDS.schoolHarbor,
  };
}
