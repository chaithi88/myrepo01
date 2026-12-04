/**
 * TASK-P2-010 / SEC-014 — Public claim resolve + presentation mint/renew.
 * Opaque claim/presentation tokens; hash-only persistence; short TTL.
 * Validation ≠ consumption (staff validate remains separate). Synthetic only. No G1 / live SMS.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { DbClient } from '../db/types.js';
import { ApiError } from '../util/errors.js';
import { assertStudentAvailable } from './releaseAvailability.js';
import { sha256 } from '../util/hash.js';
import { isoTs, schoolDateOnly } from '../util/dbTime.js';
import { lazyExpireDelegation } from './delegationService.js';
import { guardianEligibility } from './guardianService.js';

export type GrantOutcome =
  | 'eligible'
  | 'expired'
  | 'revoked'
  | 'consumed'
  | 'wrong-window'
  | 'unavailable'
  | 'already-in-progress'
  | 'invalid'
  | 'denied';

export type PresentationPayload = {
  opaqueToken: string;
  expiresAt: string;
  mockMint: false;
  keyVersion: number;
};

export type DelegatePassSnapshot = {
  claimTokenFingerprint: string;
  outcome: GrantOutcome;
  schoolName: string;
  /** null only on invalid/denied snapshots (no resolvable grant); always set when built from a grant. */
  schoolDate: string | null;
  windowLabel: string;
  windowStart: string | null;
  windowEnd: string | null;
  /**
   * P2-094 / contract P2-097: IANA timezone of the grant's school (`school.timezone`). Display
   * only; instants stay UTC and the server stays the authority on expiry. null when the school
   * cannot be determined or its stored zone is not a valid IANA name.
   */
  timezone: string | null;
  instructions: string;
  childLabel: string | null;
  accessApproved: boolean;
  presentation: PresentationPayload | null;
  source: 'cloud';
  apiGaps: string[];
  generatedAt: string;
};

const DEFAULT_PRESENTATION_TTL_MS = 60_000;
const INSTRUCTIONS =
  'Show this QR to pickup staff. Do not forward or screenshot the live pass.';

type ClaimRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  delegation_id: string;
  expires_at: string;
  access_approved_at: string | null;
};

type DelegationRow = {
  id: string;
  tenant_id: string;
  school_id: string;
  student_id: string;
  school_date: string;
  window_start: string;
  window_end: string;
  state: string;
  authorization_revision: number;
  creator_user_id: string;
  version: number;
};

function presentationTtlMs(): number {
  const raw = process.env.PRESENTATION_TTL_MS;
  if (!raw) return DEFAULT_PRESENTATION_TTL_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_PRESENTATION_TTL_MS;
}

/** Non-secret fingerprint for UI (not a verification secret). */
export function fingerprintClaimToken(claimToken: string): string {
  return sha256(claimToken).slice(0, 12);
}

function mintOpaqueToken(): string {
  return `pres_${randomBytes(24).toString('base64url')}`;
}

function minimizeChildLabel(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Student';
  if (parts.length === 1) return parts[0]!;
  const last = parts[parts.length - 1]!;
  return `${parts[0]} ${last.charAt(0)}.`;
}

/** P2-094: a stored school.timezone is used only when Intl accepts it as an IANA zone. */
export function validIanaZone(tz: unknown): string | null {
  if (typeof tz !== 'string' || !tz.trim()) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
    return tz;
  } catch {
    return null;
  }
}

function zoneName(d: Date, timeZone: string, style: 'short' | 'shortGeneric'): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: style })
    .formatToParts(d)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? timeZone;
}

/**
 * P2-094: window label in the school's own timezone (was hard-coded America/Chicago + "CT").
 * Zone suffix comes from Intl for that zone and those instants, so DST is handled:
 * - same offset at both ends → one suffix, the generic short name when Intl has one ("CT",
 *   "PT", "HST"), else the specific short name ("GMT", "GMT+5:30");
 * - window crosses a DST change → specific name on each end ("1:30 AM PDT – 1:30 AM PST").
 * Invalid/unknown zone → UTC with a "UTC" suffix (never silently Chicago).
 */
export function formatWindowLabel(startIso: string, endIso: string, timeZone: string | null): string {
  const tz = timeZone ?? 'UTC';
  const start = new Date(startIso);
  const end = new Date(endIso);
  const fmt = (d: Date) =>
    d.toLocaleString('en-US', {
      timeZone: tz,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  if (!timeZone) return `${fmt(start)} – ${fmt(end)} UTC`;
  const startSpecific = zoneName(start, tz, 'short');
  const endSpecific = zoneName(end, tz, 'short');
  if (startSpecific !== endSpecific) {
    return `${fmt(start)} ${startSpecific} – ${fmt(end)} ${endSpecific}`;
  }
  const generic = zoneName(start, tz, 'shortGeneric');
  const suffix = /^[A-Z]{2,5}$/.test(generic) ? generic : startSpecific;
  return `${fmt(start)} – ${fmt(end)} ${suffix}`;
}

async function loadClaimByToken(
  db: DbClient,
  claimToken: string,
): Promise<ClaimRow | undefined> {
  const tokenHash = sha256(claimToken.trim());
  return db.get<ClaimRow>(
    `SELECT id, tenant_id, school_id, delegation_id, expires_at, access_approved_at
     FROM delegation_claim WHERE token_hash = ?`,
    [tokenHash],
  );
}

async function loadDelegation(db: DbClient, delegationId: string): Promise<DelegationRow | undefined> {
  return db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ?`, [delegationId]);
}

async function hasActiveReservation(db: DbClient, delegationId: string, now: Date): Promise<boolean> {
  const row = await db.get<{ id: string }>(
    `SELECT id FROM release_reservation
     WHERE delegation_id = ?
       AND release_commit_id IS NULL
       AND expires_at > ?
     LIMIT 1`,
    [delegationId, now.toISOString()],
  );
  return Boolean(row);
}

/**
 * Claim/delegate outcome after lazy-expire may have already run.
 *
 * Precedence (P2-021e / P2-020a):
 * - claim link past `expires_at` → `expired`
 * - grant `revoked` / `expired` / `consumed` → same key (past `window_end` is
 *   lazy-expired to grant `expired` before this runs → `expired`, not wrong-window)
 * - grant still `active` but now outside [window_start, window_end] → `wrong-window`
 *   (reachable primarily when now < window_start: wrong day / too early)
 * - active reservation → `already-in-progress`; else `eligible`
 */
async function computeOutcome(
  db: DbClient,
  claim: ClaimRow,
  grant: DelegationRow,
  now: Date,
): Promise<GrantOutcome> {
  if (new Date(String(claim.expires_at)).getTime() < now.getTime()) {
    return 'expired';
  }
  const state = String(grant.state);
  if (state === 'revoked') return 'revoked';
  if (state === 'expired') return 'expired';
  if (state === 'consumed') return 'consumed';
  if (state !== 'active') return 'unavailable';

  const ws = new Date(String(grant.window_start)).getTime();
  const we = new Date(String(grant.window_end)).getTime();
  const t = now.getTime();
  // After lazy-expire, t > we with state still active is rare (race); treat as wrong-window.
  if (t < ws || t > we) return 'wrong-window';

  // P2-086 (R-3): creator no longer eligible (restricted/unlinked/expired) → neutral 'unavailable'
  // (no mint; restriction not revealed). Delegation row untouched.
  if (
    (await guardianEligibility(
      db,
      String(grant.school_id),
      String(grant.creator_user_id),
      String(grant.student_id),
      now,
    )) !== 'eligible'
  ) {
    return 'unavailable';
  }

  if (await hasActiveReservation(db, grant.id, now)) {
    return 'already-in-progress';
  }
  return 'eligible';
}

async function buildSnapshot(
  db: DbClient,
  claimToken: string,
  claim: ClaimRow,
  grant: DelegationRow,
  outcome: GrantOutcome,
  presentation: PresentationPayload | null,
): Promise<DelegatePassSnapshot> {
  const school = await db.get<{ name: string; timezone: string }>(
    `SELECT name, timezone FROM school WHERE id = ?`,
    [grant.school_id],
  );
  const timezone = school ? validIanaZone(school.timezone) : null;
  const windowStart = isoTs(grant.window_start);
  const windowEnd = isoTs(grant.window_end);
  const student = await db.get<{ display_name: string }>(
    `SELECT display_name FROM student WHERE id = ?`,
    [grant.student_id],
  );
  const accessApproved = Boolean(claim.access_approved_at);
  const childLabel =
    accessApproved && student
      ? minimizeChildLabel(String(student.display_name))
      : null;

  return {
    claimTokenFingerprint: fingerprintClaimToken(claimToken),
    outcome,
    schoolName: school ? String(school.name) : 'School',
    schoolDate: schoolDateOnly(grant.school_date),
    windowLabel: formatWindowLabel(windowStart, windowEnd, timezone),
    windowStart,
    windowEnd,
    timezone,
    instructions: INSTRUCTIONS,
    childLabel,
    accessApproved,
    presentation,
    source: 'cloud',
    apiGaps: [
      'Public claim resolve + mint/renew (SEC-014). Client must not put claim/presentation secrets in analytics.',
      'No service-worker caching on Backend; Parent must keep no-store / no SW on token routes.',
      'Staff validate remains POST /v1/qr-presentations/validate (≠ consume).',
    ],
    generatedAt: new Date().toISOString(),
  };
}

function emptyInvalidSnapshot(claimToken: string): DelegatePassSnapshot {
  return {
    claimTokenFingerprint: fingerprintClaimToken(claimToken || '__empty__'),
    outcome: 'invalid',
    schoolName: '',
    // P2-094: null, never "" (Coordinator's decision via Architect, Oct 25; amended contract pending).
    schoolDate: null,
    windowLabel: '',
    windowStart: null,
    windowEnd: null,
    timezone: null,
    instructions: INSTRUCTIONS,
    childLabel: null,
    accessApproved: false,
    presentation: null,
    source: 'cloud',
    apiGaps: ['Unknown or empty claim token'],
    generatedAt: new Date().toISOString(),
  };
}

async function resolveContext(db: DbClient, claimToken: string) {
  const trimmed = claimToken.trim();
  if (!trimmed) {
    return { kind: 'invalid' as const, snapshot: emptyInvalidSnapshot(trimmed) };
  }
  const claim = await loadClaimByToken(db, trimmed);
  if (!claim) {
    return { kind: 'invalid' as const, snapshot: emptyInvalidSnapshot(trimmed) };
  }
  const grant = await loadDelegation(db, String(claim.delegation_id));
  if (!grant) {
    return {
      kind: 'denied' as const,
      snapshot: {
        ...emptyInvalidSnapshot(trimmed),
        outcome: 'denied' as const,
        apiGaps: ['Claim bound to missing grant'],
      },
    };
  }
  // Cross-school binding check (claim school must match grant school)
  if (String(claim.school_id) !== String(grant.school_id)) {
    return {
      kind: 'denied' as const,
      snapshot: {
        ...emptyInvalidSnapshot(trimmed),
        outcome: 'denied' as const,
        apiGaps: ['Claim/grant school mismatch'],
      },
    };
  }
  const now = new Date();
  const expiredGrant = await lazyExpireDelegation(db, grant as Parameters<typeof lazyExpireDelegation>[1], now);
  const outcome = await computeOutcome(db, claim, expiredGrant, now);
  return { kind: 'ok' as const, claimToken: trimmed, claim, grant: expiredGrant, outcome, now };
}

/** GET resolve — presentation always null (mint separately). */
export async function resolveClaim(
  db: DbClient,
  claimToken: string,
): Promise<DelegatePassSnapshot> {
  const ctx = await resolveContext(db, claimToken);
  if (ctx.kind !== 'ok') return ctx.snapshot;
  return buildSnapshot(db, ctx.claimToken, ctx.claim, ctx.grant, ctx.outcome, null);
}

export async function approveAccess(
  db: DbClient,
  claimToken: string,
): Promise<DelegatePassSnapshot> {
  const ctx = await resolveContext(db, claimToken);
  if (ctx.kind !== 'ok') return ctx.snapshot;
  if (ctx.outcome !== 'eligible') {
    return buildSnapshot(db, ctx.claimToken, ctx.claim, ctx.grant, ctx.outcome, null);
  }
  if (!ctx.claim.access_approved_at) {
    await db.run(`UPDATE delegation_claim SET access_approved_at = ? WHERE id = ?`, [
      ctx.now.toISOString(),
      ctx.claim.id,
    ]);
    ctx.claim.access_approved_at = ctx.now.toISOString();
  }
  return buildSnapshot(db, ctx.claimToken, ctx.claim, ctx.grant, ctx.outcome, null);
}

async function nextKeyVersion(db: DbClient, delegationId: string): Promise<number> {
  const row = await db.get<{ m: number | null }>(
    `SELECT MAX(key_version) AS m FROM qr_presentation WHERE delegation_id = ?`,
    [delegationId],
  );
  const current = row?.m != null ? Number(row.m) : 0;
  return current + 1;
}

async function invalidatePriorPresentations(
  db: DbClient,
  delegationId: string,
  nowIso: string,
): Promise<void> {
  // Expire all still-valid presentations so prior opaques fail validate (QR_EXPIRED / unusable).
  await db.run(
    `UPDATE qr_presentation SET expires_at = ? WHERE delegation_id = ? AND expires_at > ?`,
    [nowIso, delegationId, nowIso],
  );
}

async function insertPresentation(
  db: DbClient,
  delegationId: string,
  opaqueToken: string,
  expiresAt: string,
  keyVersion: number,
): Promise<void> {
  await db.run(
    `INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version)
     VALUES (?, ?, ?, ?, ?)`,
    [randomUUID(), delegationId, sha256(opaqueToken), expiresAt, keyVersion],
  );
}

/**
 * Mint or renew a short-TTL presentation.
 * Renew with previousOpaque: prior opaque is invalidated (cannot validate).
 * Consumed/revoked/expired/wrong-window/etc. cannot mint.
 * P2-012 / PD-T4: possession gate — requires prior successful approve-access
 * (`access_approved_at`). Without it → 403 ACCESS_NOT_APPROVED.
 * Renew allowed when already approved (client renews after mint); still rate-limited at route.
 */
export async function mintOrRenewPresentation(
  db: DbClient,
  claimToken: string,
  previousOpaque: string | null | undefined,
): Promise<DelegatePassSnapshot> {
  const ctx = await resolveContext(db, claimToken);
  if (ctx.kind !== 'ok') return ctx.snapshot;
  if (ctx.outcome !== 'eligible') {
    return buildSnapshot(db, ctx.claimToken, ctx.claim, ctx.grant, ctx.outcome, null);
  }

  if (!ctx.claim.access_approved_at) {
    throw new ApiError(
      403,
      'ACCESS_NOT_APPROVED',
      'Approve access (possession step) before minting or renewing a presentation',
    );
  }

  const dated = await db.get<{ id: string }>(
    `SELECT id FROM dismissal_session
     WHERE school_id = ? AND school_date = ?
     ORDER BY CASE WHEN status IN ('active', 'reopened') THEN 0 ELSE 1 END, version DESC`,
    [ctx.grant.school_id, schoolDateOnly(ctx.grant.school_date)],
  );
  if (dated) {
    await assertStudentAvailable(db, String(ctx.grant.school_id), String(dated.id), String(ctx.grant.student_id));
  }

  // Optional: if previousOpaque provided, it should match a known (possibly already expired) hash
  // for this delegation — wrong opaque does not block mint but is ignored (rotate still proceeds).
  void previousOpaque;

  const nowIso = ctx.now.toISOString();
  const grantId = String(ctx.grant.id);

  // P2-123j NF-23: invalidate + next key_version + insert must run in one transaction
  // under a delegation row lock so a replacement invalidates the prior presentation
  // (no two live presentations, no duplicate key_version). No new unique index
  // (no schema/migration in this task). Re-check eligibility after the lock so a
  // racing revoke/commit cannot mint onto a non-eligible grant.
  return await db.transaction(async () => {
    await db.run(`UPDATE delegation SET version = version WHERE id = ?`, [grantId]);
    const locked = await db.get<DelegationRow>(`SELECT * FROM delegation WHERE id = ?`, [grantId]);
    if (!locked) {
      return buildSnapshot(db, ctx.claimToken, ctx.claim, ctx.grant, ctx.outcome, null);
    }
    const grant = await lazyExpireDelegation(db, locked, ctx.now);
    const outcome = await computeOutcome(db, ctx.claim, grant, ctx.now);
    if (outcome !== 'eligible') {
      return buildSnapshot(db, ctx.claimToken, ctx.claim, grant, outcome, null);
    }

    await invalidatePriorPresentations(db, grantId, nowIso);
    const keyVersion = await nextKeyVersion(db, grantId);
    const opaqueToken = mintOpaqueToken();
    const expiresAt = new Date(ctx.now.getTime() + presentationTtlMs()).toISOString();
    await insertPresentation(db, grantId, opaqueToken, expiresAt, keyVersion);

    const presentation: PresentationPayload = {
      opaqueToken,
      expiresAt,
      mockMint: false,
      keyVersion,
    };
    return buildSnapshot(db, ctx.claimToken, ctx.claim, grant, outcome, presentation);
  });
}
