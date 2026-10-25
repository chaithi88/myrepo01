/**
 * TASK-P2-098 — test-side helpers for PRD-006.4 scoped staging checks.
 * Pure; no network. Not product code (apps/display has no app yet).
 */

export interface ScopeTarget {
  schoolId: string;
  sessionId: string;
}

type Row = Record<string, unknown>;

/** Every list row carrying sessionId/schoolId must match the target. Missing session header is a violation. */
export function collectScopeViolations(payload: unknown, target: ScopeTarget): string[] {
  const out: string[] = [];
  const p = (payload ?? {}) as Row;
  const session = (p.session ?? null) as Row | null;
  if (!session) out.push('session: missing');
  else {
    if (session.sessionId !== target.sessionId) out.push(`session.sessionId=${String(session.sessionId)}`);
    if (session.schoolId !== target.schoolId) out.push(`session.schoolId=${String(session.schoolId)}`);
  }
  for (const list of ['visits', 'batches', 'dismissals'] as const) {
    const rows = p[list];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) {
      out.push(`${list}: not an array`);
      continue;
    }
    rows.forEach((r: Row, i) => {
      if ('sessionId' in r && r.sessionId !== target.sessionId) out.push(`${list}[${i}].sessionId=${String(r.sessionId)}`);
      if ('schoolId' in r && r.schoolId !== target.schoolId) out.push(`${list}[${i}].schoolId=${String(r.schoolId)}`);
    });
  }
  return out;
}

/** Student ids present anywhere a display would list students (dismissals + visit rosters). */
export function studentIdsIn(payload: unknown): Set<string> {
  const p = (payload ?? {}) as Row;
  const ids = new Set<string>();
  for (const d of (p.dismissals as Row[] | undefined) ?? []) if (typeof d.studentId === 'string') ids.add(d.studentId);
  for (const v of (p.visits as Row[] | undefined) ?? []) {
    for (const s of (v.studentIds as unknown[] | undefined) ?? []) if (typeof s === 'string') ids.add(s);
  }
  return ids;
}

/**
 * Keys a public indoor display must never receive (spec 08: avoid photo grids; access matrix:
 * minimal PII; spec 05/12: no custody/restriction detail). Case-insensitive.
 */
export const FORBIDDEN_DISPLAY_KEY_PATTERNS: readonly RegExp[] = [
  /^(display|first|last|full|given|family|preferred)?name$/i,
  /photo|avatar|image|thumbnail/i,
  /email/i,
  /phone|e164/i,
  /address/i,
  /^(dob|dateOfBirth|birth.*)$/i,
  /guardian|parent(?!Id$)/i,
  /custody|restriction|medical|allerg/i,
  /plate|licen[cs]e/i,
];

/** Deep-walk object keys; return JSON paths whose key is forbidden for a display. */
export function findForbiddenDisplayKeys(value: unknown, path = '$'): string[] {
  const hits: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => hits.push(...findForbiddenDisplayKeys(v, `${path}[${i}]`)));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Row)) {
      if (FORBIDDEN_DISPLAY_KEY_PATTERNS.some((re) => re.test(k))) hits.push(`${path}.${k}`);
      hits.push(...findForbiddenDisplayKeys(v, `${path}.${k}`));
    }
  }
  return hits;
}

/** Union of keys on each row of a list (for reporting what a display would over-receive). */
export function rowKeys(rows: unknown): string[] {
  const s = new Set<string>();
  for (const r of (Array.isArray(rows) ? rows : []) as Row[]) for (const k of Object.keys(r ?? {})) s.add(k);
  return [...s].sort();
}

export type Freshness = 'fresh' | 'stale' | 'unknown';

/** Server freshness contract (snapshotService): stale when now - generatedAt > recommendedStaleAfterMs. */
export function classifyFreshness(payload: unknown, nowMs: number): Freshness {
  const p = (payload ?? {}) as Row;
  const gen = typeof p.generatedAt === 'string' ? Date.parse(p.generatedAt) : NaN;
  const limit = typeof p.recommendedStaleAfterMs === 'number' ? p.recommendedStaleAfterMs : NaN;
  if (!Number.isFinite(gen) || !Number.isFinite(limit) || limit <= 0) return 'unknown';
  return nowMs - gen > limit ? 'stale' : 'fresh';
}

export type ConnectionState = 'connected' | 'disconnected';

/** A fetch that rejects (no HTTP response) is a disconnected display, never "fresh". */
export async function probeConnection(fetchImpl: () => Promise<Response>): Promise<ConnectionState> {
  try {
    await fetchImpl();
    return 'connected';
  } catch {
    return 'disconnected';
  }
}

/** Parse a text/event-stream body into {event, data} records. */
export function parseSse(text: string): Array<{ event: string; data: unknown }> {
  const out: Array<{ event: string; data: unknown }> = [];
  for (const block of text.split(/\n\n+/)) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length) continue;
    const raw = data.join('\n');
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      /* keep raw */
    }
    out.push({ event, data: parsed });
  }
  return out;
}
