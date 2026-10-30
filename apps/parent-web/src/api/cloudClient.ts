/**
 * Live cloud-api guardian client (P2-002 / P2-019 / P2-020).
 * Auth: Authorization Bearer <signed-synthetic HS256 JWT> + X-School-Id
 * (local synthetic demo only — SEC-003/016). Mint via @rideguard/api-client or
 * `npm run mint-token -w @rideguard/cloud-api`. Do NOT send raw app_user.id
 * (UNSIGNED_TOKEN_REJECTED under AUTH_MODE=signed-synthetic).
 *
 * Mutations send Idempotency-Key (CSRF-safe for cookie-less Bearer demos).
 * Bearer is never written to sessionStorage (SEC-016) — only actorId/schoolId.
 */

import { resolveLocalSyntheticBearer } from '@rideguard/api-client';
import { GuardianApiError, sanitizeErrorMessage } from './errors';
import { cancelPlanChangeBody } from '../lib/planChangeCancel';
import { mapParentTodayToSnapshot } from './mapParentToday';
import { SEED_IDS } from './demoActors';
import type {
  AcceptInvitationResult,
  ApiErrorBody,
  CreateDelegationInput,
  DelegationDto,
  GuardianApiConfig,
  GuardianMe,
  GuardianTodayApi,
  InvitationDto,
  MeResponse,
  ParentTodayResponse,
  RelationshipDto,
  RevokeDelegationResult,
  TodaySnapshot,
  PickupPlanDto,
  PickupPlanChangeRequestDto,
  CreatePlanChangeInput,
  CreatePlanChangeResult,
  CancelPlanChangeInput,
  CancelPlanChangeResult,
} from './types';
import { isValidTimeZone } from '../lib/dateDisplay';
// pickup-plan types used below

function newIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${rand}`;
}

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

  private headers(extra?: HeadersInit): HeadersInit {
    // Signed synthetic JWT for local demo — never log this header value (SEC-015/016).
    return {
      Authorization: `Bearer ${this.bearerToken}`,
      'X-School-Id': this.config.schoolId,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  private async request<T>(
    method: string,
    path: string,
    opts?: {
      signal?: AbortSignal;
      body?: unknown;
      idempotencyKey?: string;
    },
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers = this.headers(
      opts?.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : undefined,
    );
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers,
        signal: opts?.signal,
        cache: 'no-store',
        body: opts?.body === undefined ? undefined : JSON.stringify(opts.body),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      throw new GuardianApiError(
        0,
        { code: 'OFFLINE', message: sanitizeErrorMessage(message) },
        message,
      );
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
    return mapMeResponse(me, this.config.schoolId);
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
    void schoolId;
    // P2-095: no seeded/fixed fallback. Without a date the server resolves "today" in the
    // school's own time zone (guardianService.getParentToday).
    const date = opts?.schoolDate ?? this.config.schoolDate ?? null;
    const q = date ? `?schoolDate=${encodeURIComponent(date)}` : '';
    const dto = await this.request<ParentTodayResponse>('GET', `/v1/parent/today${q}`, {
      signal: opts?.signal,
    });
    const snap = mapParentTodayToSnapshot(dto, { synthetic: false });
    if (opts?.etag && opts.etag === snap.etag) return null;
    return snap;
  }

  async listDelegations(opts?: {
    schoolDate?: string;
    studentId?: string;
    signal?: AbortSignal;
  }): Promise<{ delegations: DelegationDto[] }> {
    const qs = new URLSearchParams();
    if (opts?.schoolDate) qs.set('schoolDate', opts.schoolDate);
    if (opts?.studentId) qs.set('studentId', opts.studentId);
    const q = qs.toString() ? `?${qs}` : '';
    const res = await this.request<{ delegations: DelegationDto[] }>(
      'GET',
      `/v1/delegations${q}`,
      { signal: opts?.signal },
    );
    // Attach seeded Jordan claim token for shared E2E path only (Parent→delegate-web).
    // New creates do not receive claim tokens until Backend P2-020a issues them.
    const delegations = res.delegations.map((d) => {
      if (d.delegationId === SEED_IDS.delegationJordanActive) {
        return {
          ...d,
          claimToken: d.claimToken ?? SEED_IDS.claimTokenJordanLive,
          demoClaimToken: d.claimToken ?? SEED_IDS.claimTokenJordanLive,
          expiresAt: d.windowEnd,
        };
      }
      return { ...d, expiresAt: d.windowEnd };
    });
    return { delegations };
  }

  async createDelegation(
    input: CreateDelegationInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<DelegationDto> {
    const body = await this.request<DelegationDto>('POST', '/v1/delegations', {
      signal: opts?.signal,
      idempotencyKey: opts?.idempotencyKey ?? newIdempotencyKey('deleg-create'),
      body: {
        studentId: input.studentId,
        schoolDate: input.schoolDate,
        windowStart: input.windowStart,
        windowEnd: input.windowEnd,
        delegateName: input.delegateName,
        delegateContact: input.delegateContact,
        consentAcknowledged: input.consentAcknowledged,
      },
    });
    return {
      ...body,
      expiresAt: body.claimExpiresAt ?? body.windowEnd,
      // P2-105b: only the first 201 carries claimToken; a replay omits it. No fallback/fabrication.
      demoClaimToken: typeof body.claimToken === 'string' && body.claimToken ? body.claimToken : null,
    };
  }

  async revokeDelegation(
    delegationId: string,
    body: { expectedVersion: number; reason: string },
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<RevokeDelegationResult> {
    return this.request<RevokeDelegationResult>(
      'POST',
      `/v1/delegations/${encodeURIComponent(delegationId)}/revoke`,
      {
        signal: opts?.signal,
        idempotencyKey: opts?.idempotencyKey ?? newIdempotencyKey('deleg-revoke'),
        body: {
          expectedVersion: body.expectedVersion,
          reason: body.reason,
        },
      },
    );
  }

  async listInvitations(
    signal?: AbortSignal,
  ): Promise<{ invitations: InvitationDto[] }> {
    const res = await this.request<{ invitations: InvitationDto[] }>(
      'GET',
      '/v1/invitations',
      { signal },
    );
    return res;
  }

  async acceptInvitation(
    token: string,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<AcceptInvitationResult> {
    return this.request<AcceptInvitationResult>('POST', '/v1/invitations/accept', {
      signal: opts?.signal,
      idempotencyKey: opts?.idempotencyKey ?? newIdempotencyKey('invite-accept'),
      body: { token },
    });
  }

  async requestSelfLink(
    body: { studentId?: string; verifiedPhone?: string; verifiedEmail?: string },
    opts?: { signal?: AbortSignal },
  ): Promise<unknown> {
    // Tip always returns LINK_REVIEW_REQUIRED (SEC-013) — verified channel ≠ guardianship.
    return this.request('POST', '/v1/relationships/self-link', {
      signal: opts?.signal,
      body,
    });
  }

  async listPickupPlans(opts?: {
    schoolDate?: string;
    signal?: AbortSignal;
  }): Promise<{ plans: PickupPlanDto[] }> {
    const qs = new URLSearchParams();
    if (opts?.schoolDate) qs.set('schoolDate', opts.schoolDate);
    const q = qs.toString() ? `?${qs}` : '';
    return this.request<{ plans: PickupPlanDto[] }>('GET', `/v1/pickup-plans${q}`, {
      signal: opts?.signal,
    });
  }

  async getPickupPlan(
    studentId: string,
    opts?: { schoolDate?: string; signal?: AbortSignal },
  ): Promise<PickupPlanDto> {
    const qs = new URLSearchParams();
    if (opts?.schoolDate) qs.set('schoolDate', opts.schoolDate);
    const q = qs.toString() ? `?${qs}` : '';
    return this.request<PickupPlanDto>(
      'GET',
      `/v1/pickup-plans/${encodeURIComponent(studentId)}${q}`,
      { signal: opts?.signal },
    );
  }

  async listPlanChangeRequests(
    studentId: string,
    opts?: { schoolDate?: string; signal?: AbortSignal },
  ): Promise<{ changeRequests: PickupPlanChangeRequestDto[] }> {
    const qs = new URLSearchParams();
    if (opts?.schoolDate) qs.set('schoolDate', opts.schoolDate);
    const q = qs.toString() ? `?${qs}` : '';
    return this.request<{ changeRequests: PickupPlanChangeRequestDto[] }>(
      'GET',
      `/v1/pickup-plans/${encodeURIComponent(studentId)}/change-requests${q}`,
      { signal: opts?.signal },
    );
  }

  async createPlanChangeRequest(
    studentId: string,
    input: CreatePlanChangeInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<CreatePlanChangeResult> {
    // Backend returns { changeRequest, plan, policyNote } — normalize field aliases if needed.
    const raw = await this.request<Record<string, unknown>>(
      'POST',
      `/v1/pickup-plans/${encodeURIComponent(studentId)}/change-requests`,
      {
        signal: opts?.signal,
        idempotencyKey: opts?.idempotencyKey ?? newIdempotencyKey('plan-change'),
        body: {
          toMethod: input.toMethod,
          schoolDate: input.schoolDate,
          reason: input.reason,
        },
      },
    );
    // Support both camel shapes from tip DTO.
    const changeRequest = (raw.changeRequest ?? raw.change_request) as PickupPlanChangeRequestDto;
    const plan = (raw.plan ?? null) as PickupPlanDto | null;
    const policyNote = String(raw.policyNote ?? raw.policy_note ?? '');
    return { changeRequest, plan, policyNote };
  }

  async cancelPlanChangeRequest(
    changeRequestId: string,
    input: CancelPlanChangeInput,
    opts?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<CancelPlanChangeResult> {
    // Server owns pickup_plan. This call does not write plan method/version locally.
    const raw = await this.request<Record<string, unknown>>(
      'POST',
      `/v1/pickup-plan-change-requests/${encodeURIComponent(changeRequestId)}/cancel`,
      {
        signal: opts?.signal,
        idempotencyKey: opts?.idempotencyKey ?? newIdempotencyKey('plan-cancel'),
        body: cancelPlanChangeBody(input),
      },
    );
    const changeRequest = (raw.changeRequest ?? raw.change_request) as PickupPlanChangeRequestDto;
    const plan = (raw.plan ?? null) as PickupPlanDto | null;
    const policyNote = String(raw.policyNote ?? raw.policy_note ?? '');
    return { changeRequest, plan, policyNote };
  }

}

/**
 * P2-095: map GET /v1/me → GuardianMe. The school timezone comes from the server only
 * (membership `timezone` / `schoolTimezone` or `schools[].timezone`); when the server sends
 * none or an invalid zone it is null and screens show "Time zone unavailable". Never a
 * hard-coded America/Chicago. (On main 1fe6030 /v1/me carries no timezone, so Today /
 * plan-list `timezone` is the effective source.)
 */
/**
 * P2-095: map GET /v1/me. Each school's timezone is bound to *that membership's* optional
 * `timezone` (IANA; Architect contract addition, Backend implementing — not on main 1fe6030).
 * Missing / null / invalid → null, which the UI renders as TIME_ZONE_UNAVAILABLE.
 * No America/Chicago fallback and no device-zone fallback. The selected school is listed first.
 */
export function mapMeResponse(me: MeResponse, selectedSchoolId: string): GuardianMe {
  const memberships = [...(me.memberships ?? [])].sort(
    (x, y) => Number(y.schoolId === selectedSchoolId) - Number(x.schoolId === selectedSchoolId),
  );
  const selected = memberships[0];
  const schoolName = (id: string) =>
    id === SEED_IDS.schoolPine ? 'Pinecrest Elementary (synthetic)' : 'Oakridge Elementary (synthetic)';
  const schools = (memberships.length ? memberships : [{ schoolId: selectedSchoolId, roles: [] as string[], timezone: null }])
    .map((m) => ({
      schoolId: m.schoolId,
      schoolName: schoolName(m.schoolId),
      timezone: m.timezone && isValidTimeZone(m.timezone) ? m.timezone : null,
      // Mode is refined from Today dismissal states (Enhanced Jordan path).
      operatingMode: 'STANDARD' as const,
    }));
  return {
    actorId: me.actorId,
    displayName: me.displayName,
    roles: selected?.roles ?? [],
    schools,
    synthetic: false,
  };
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
    // P2-095: no env/seeded default date — Parent resolves today in the school time zone.
    schoolDate: null,
    bearerToken: process.env.NEXT_PUBLIC_SYNTHETIC_BEARER ?? null,
  };
}
