/**
 * Minimal guardian Today client for parent-mobile shell.
 * Conceptual parity with parent-web GET /v1/parent/today — code stays in this package.
 */

import { resolveLocalSyntheticBearer } from '@rideguard/api-client';
import { redactBearer } from '../auth/tokenStore';
import { SEED_IDS } from '../auth/demoActors';
import { buildSyntheticToday } from './syntheticToday';
import type { ApiMode, GuardianApiConfig, TodaySnapshot } from './types';

function env(name: string, fallback: string): string {
  // Expo public env; also allow process.env for Node tests.
  const g = globalThis as { process?: { env?: Record<string, string | undefined> } };
  const fromProcess = g.process?.env?.[name];
  if (fromProcess) return fromProcess;
  return fallback;
}

export function resolveApiMode(): ApiMode {
  const m = env('EXPO_PUBLIC_API_MODE', 'auto').toLowerCase();
  if (m === 'cloud' || m === 'synthetic' || m === 'auto') return m;
  return 'auto';
}

export function defaultConfig(overrides?: Partial<GuardianApiConfig>): GuardianApiConfig {
  return {
    baseUrl: env('EXPO_PUBLIC_CLOUD_API_URL', 'http://127.0.0.1:4000').replace(/\/$/, ''),
    actorId: env('EXPO_PUBLIC_ACTOR_ID', SEED_IDS.guardianAvery),
    schoolId: env('EXPO_PUBLIC_SCHOOL_ID', SEED_IDS.schoolOak),
    // P2-095: no env/seeded default date; the server resolves today in the school time zone.
    schoolDate: undefined,
    ...overrides,
  };
}

interface ParentTodayResponseLoose {
  schoolDate?: string;
  schoolName?: string;
  operatingMode?: string;
  guardianDisplayName?: string;
  privacyNote?: string;
  children?: Array<{
    studentId?: string;
    displayName?: string;
    planLabel?: string;
    dismissalPlan?: string;
    status?: string;
    statusLabel?: string;
  }>;
  pendingInvitations?: unknown[];
}

function mapCloudToday(json: ParentTodayResponseLoose, schoolDate: string | null): TodaySnapshot {
  const modeRaw = (json.operatingMode ?? 'Standard').toLowerCase();
  const operatingModeLabel = modeRaw.includes('enhanced') ? 'Enhanced' : 'Standard';
  return {
    schoolDate: json.schoolDate ?? schoolDate ?? '—',
    schoolName: json.schoolName ?? 'School',
    operatingModeLabel,
    guardianLabel: json.guardianDisplayName ?? 'Guardian',
    children: (json.children ?? []).map((c) => ({
      studentId: c.studentId ?? 'unknown',
      displayName: c.displayName ?? 'Student',
      planLabel: c.planLabel ?? c.dismissalPlan ?? '—',
      statusLabel: c.statusLabel ?? c.status ?? '—',
    })),
    privacyNote:
      json.privacyNote ?? 'Fictional — synthetic demo data. No real student PII.',
    source: 'cloud',
    pendingInvitationCount: Array.isArray(json.pendingInvitations)
      ? json.pendingInvitations.length
      : 0,
  };
}


/**
 * Signed synthetic Bearer for one local-demo request (P2-019 / P2-025).
 * Explicit EXPO_PUBLIC_SYNTHETIC_BEARER / SYNTHETIC_BEARER wins; otherwise mint.
 * Never persist the return value.
 */
export function localSyntheticBearer(actorId: string): string {
  const explicit = env('EXPO_PUBLIC_SYNTHETIC_BEARER', '').trim();
  return resolveLocalSyntheticBearer(actorId, {
    bearerToken: explicit || null,
  });
}

export async function fetchParentToday(
  config: GuardianApiConfig,
  opts?: { mode?: ApiMode; signal?: AbortSignal },
): Promise<TodaySnapshot> {
  const mode = opts?.mode ?? resolveApiMode();
  if (mode === 'synthetic') {
    return buildSyntheticToday({
      schoolDate: config.schoolDate,
      guardianLabel: 'Demo guardian (synthetic mode)',
    });
  }

  // P2-095: omit schoolDate unless one was chosen — cloud-api defaults to today in the school tz.
  const date = config.schoolDate ?? null;
  const url = date
    ? `${config.baseUrl}/v1/parent/today?schoolDate=${encodeURIComponent(date)}`
    : `${config.baseUrl}/v1/parent/today`;

  try {
    // Mint (or resolve) a signed synthetic JWT for THIS request only.
    // Do not cache it in SecureStore/AsyncStorage (SEC-016 / P2-025).
    const bearer = localSyntheticBearer(config.actorId);
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        // Local-demo signed synthetic Bearer (SEC-016) — do not log this value.
        Authorization: `Bearer ${bearer}`,
        'X-School-Id': config.schoolId,
        Accept: 'application/json',
      },
      signal: opts?.signal,
    });
    const text = await res.text();
    let json: ParentTodayResponseLoose = {};
    if (text) {
      try {
        json = JSON.parse(text) as ParentTodayResponseLoose;
      } catch {
        throw new Error(redactBearer(`Invalid JSON from Today API (${res.status})`));
      }
    }
    if (!res.ok) {
      const msg =
        (json as { message?: string; code?: string }).message ??
        (json as { code?: string }).code ??
        res.statusText;
      throw new Error(redactBearer(`Today API ${res.status}: ${msg}`));
    }
    return mapCloudToday(json, date);
  } catch (err) {
    if (mode === 'cloud') {
      throw err instanceof Error ? err : new Error(String(err));
    }
    // auto → labeled synthetic fallback
    const snap = buildSyntheticToday({ schoolDate: date ?? undefined });
    return {
      ...snap,
      privacyNote: `${snap.privacyNote} (auto-fallback: cloud unreachable)`,
    };
  }
}
