/**
 * Cloud-api guardian client — provisional path shapes pending Architect P2-000.
 * When P2-002 lands, align paths with OpenAPI. Until then, calls are expected to
 * 404; prefer VITE_API_MODE=synthetic for local demo.
 *
 * Auth mirrors RCC: Authorization: Bearer <app_user.id>, X-School-Id.
 */

import { GuardianApiError } from './errors.js';
import type {
  ApiErrorBody,
  GuardianApiConfig,
  GuardianMe,
  GuardianTodayApi,
  TodaySnapshot,
} from './types.js';

export class CloudGuardianApi implements GuardianTodayApi {
  readonly mode = 'cloud' as const;

  constructor(private readonly config: GuardianApiConfig) {}

  get baseUrl(): string {
    return this.config.baseUrl.replace(/\/$/, '');
  }

  private headers(opts?: { ifNoneMatch?: string }): HeadersInit {
    const h: Record<string, string> = {
      Authorization: `Bearer ${this.config.actorId}`,
      'X-School-Id': this.config.schoolId,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (opts?.ifNoneMatch) h['If-None-Match'] = opts.ifNoneMatch;
    return h;
  }

  private async request<T>(
    method: string,
    path: string,
    opts?: { ifNoneMatch?: string; signal?: AbortSignal; allowNotModified?: boolean },
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: this.headers({ ifNoneMatch: opts?.ifNoneMatch }),
        signal: opts?.signal,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new GuardianApiError(0, { code: 'OFFLINE', message }, message);
    }

    if (res.status === 304 && opts?.allowNotModified) {
      return null as T;
    }

    const text = await res.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { message: text };
      }
    }

    if (!res.ok) {
      throw new GuardianApiError(res.status, (json as ApiErrorBody) ?? {}, res.statusText);
    }
    return json as T;
  }

  /** Provisional: GET /v1/guardian/me — may 404 until P2-002. */
  getMe(signal?: AbortSignal): Promise<GuardianMe> {
    return this.request('GET', '/v1/guardian/me', { signal });
  }

  /**
   * Provisional: GET /v1/guardian/today?schoolId=
   * Returns null on 304 when etag matches.
   */
  getToday(
    schoolId: string,
    opts?: { etag?: string | null; signal?: AbortSignal },
  ): Promise<TodaySnapshot | null> {
    const q = encodeURIComponent(schoolId);
    return this.request<TodaySnapshot | null>('GET', `/v1/guardian/today?schoolId=${q}`, {
      ifNoneMatch: opts?.etag ?? undefined,
      signal: opts?.signal,
      allowNotModified: true,
    });
  }
}

export function defaultCloudConfigFromEnv(): GuardianApiConfig {
  return {
    baseUrl: import.meta.env.VITE_CLOUD_API_URL ?? 'http://127.0.0.1:4000',
    actorId: import.meta.env.VITE_ACTOR_ID ?? '33333333-3333-4333-8333-333333333310',
    schoolId: import.meta.env.VITE_SCHOOL_ID ?? '22222222-2222-4222-8222-222222222210',
  };
}
