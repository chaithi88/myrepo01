/**
 * Live cloud-api guardian client (P2-002 / P2-019).
 * Auth: Authorization Bearer <signed-synthetic HS256 JWT> + X-School-Id
 * (local synthetic demo only — SEC-003/016). Mint via @rideguard/api-client or
 * `npm run mint-token -w @rideguard/cloud-api`. Do NOT send raw app_user.id
 * (UNSIGNED_TOKEN_REJECTED under AUTH_MODE=signed-synthetic).
 */

import { resolveLocalSyntheticBearer } from '@rideguard/api-client';
import { GuardianApiError, sanitizeErrorMessage } from './errors';
import { mapParentTodayToSnapshot } from './mapParentToday';
import { SEED_IDS } from './demoActors';
import type {
  ApiErrorBody,
  GuardianApiConfig,
  GuardianMe,
  GuardianTodayApi,
  MeResponse,
  ParentTodayResponse,
  RelationshipDto,
  TodaySnapshot,
} from './types';

export class CloudGuardianApi implements GuardianTodayApi {
  readonly mode = 'cloud' as const;
  /** Cached signed synthetic Bearer — never log (SEC-015). */
  private readonly bearerToken: string;

  constructor(private readonly config: GuardianApiConfig) {
    this.bearerToken = resolveLocalSyntheticBearer(config.actorId, {
      bearerToken: config.bearerToken,
    });
  }

  get baseUrl(): string {
    return this.config.baseUrl.replace(/\/$/, '');
  }

  private headers(): HeadersInit {
    // Signed synthetic JWT for local demo — never log this header value (SEC-015/016).
    return {
      Authorization: `Bearer ${this.bearerToken}`,
      'X-School-Id': this.config.schoolId,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
  }

  private async request<T>(
    method: string,
    path: string,
    opts?: { signal?: AbortSignal },
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: this.headers(),
        signal: opts?.signal,
        cache: 'no-store',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new GuardianApiError(0, { code: 'OFFLINE', message: sanitizeErrorMessage(message) }, message);
    }

    const text = await res.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { message: text.slice(0, 200) };
      }
    }

    if (!res.ok) {
      throw new GuardianApiError(res.status, (json as ApiErrorBody) ?? {}, res.statusText);
    }
    return json as T;
  }

  async health(signal?: AbortSignal): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/health`, { signal, cache: 'no-store' });
      if (!res.ok) return false;
      const body = (await res.json()) as { ok?: boolean };
      return Boolean(body.ok);
    } catch {
      return false;
    }
  }

  async getMe(signal?: AbortSignal): Promise<GuardianMe> {
    const me = await this.request<MeResponse>('GET', '/v1/me', { signal });
    const membership = me.memberships[0];
    const schoolId = membership?.schoolId ?? this.config.schoolId;
    const schoolName =
      schoolId === SEED_IDS.schoolPine
        ? 'Pinecrest Elementary (synthetic)'
        : 'Oakridge Elementary (synthetic)';
    return {
      actorId: me.actorId,
      displayName: me.displayName,
      roles: membership?.roles ?? [],
      schools: [
        {
          schoolId,
          schoolName,
          timezone: 'America/Chicago',
          operatingMode: 'STANDARD',
        },
      ],
      synthetic: false,
    };
  }

  async getRelationships(
    signal?: AbortSignal,
  ): Promise<{ relationships: RelationshipDto[] }> {
    return this.request('GET', '/v1/relationships', { signal });
  }

  async getToday(
    schoolId: string,
    opts?: { etag?: string | null; signal?: AbortSignal; schoolDate?: string | null },
  ): Promise<TodaySnapshot | null> {
    // schoolId is enforced via X-School-Id header (config); path uses query schoolDate only.
    void schoolId;
    const date =
      opts?.schoolDate ?? this.config.schoolDate ?? SEED_IDS.seedSchoolDate;
    const q = date ? `?schoolDate=${encodeURIComponent(date)}` : '';
    const dto = await this.request<ParentTodayResponse>('GET', `/v1/parent/today${q}`, {
      signal: opts?.signal,
    });
    const snap = mapParentTodayToSnapshot(dto, { operatingMode: 'STANDARD', synthetic: false });
    if (opts?.etag && opts.etag === snap.etag) return null;
    return snap;
  }
}

export function defaultCloudConfigFromEnv(): GuardianApiConfig {
  return {
    baseUrl:
      process.env.NEXT_PUBLIC_CLOUD_API_URL ??
      'http://127.0.0.1:4000',
    actorId:
      process.env.NEXT_PUBLIC_ACTOR_ID ?? SEED_IDS.guardianAvery,
    schoolId:
      process.env.NEXT_PUBLIC_SCHOOL_ID ?? SEED_IDS.schoolOak,
    schoolDate: process.env.NEXT_PUBLIC_SCHOOL_DATE ?? SEED_IDS.seedSchoolDate,
    bearerToken: process.env.NEXT_PUBLIC_SYNTHETIC_BEARER ?? null,
  };
}
