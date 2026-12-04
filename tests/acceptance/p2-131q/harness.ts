/**
 * P2-131q (QA-owned): pg-only harness. CLOUD_DB_DRIVER must be `pg`.
 * Unset / sqljs / pglite / anything else fails loudly before a store is opened.
 * Reuses tests/acceptance/tcp-pg-harness.ts guards (TCP loopback, not 5432, not rideguard_cloud).
 * Does not copy product implementation.
 */
import { openHarness, closeHarness, inject, startStandardSession, queueVisitAndLockBatch, IDS, type Harness } from '../helpers.ts';
import { requestedHarnessDriver } from '../tcp-pg-harness.ts';

export { closeHarness, inject, startStandardSession, queueVisitAndLockBatch, IDS };
export type { Harness };

export function assertPgDriverRequired(): void {
  const raw = (process.env.CLOUD_DB_DRIVER ?? '').trim().toLowerCase();
  if (raw !== 'pg') {
    throw new Error(
      `P2-131q: CLOUD_DB_DRIVER=pg is required (got ${JSON.stringify(process.env.CLOUD_DB_DRIVER ?? '')}). ` +
        'No sql.js / PGlite fallback.',
    );
  }
  const resolved = requestedHarnessDriver();
  if (resolved !== 'pg') {
    throw new Error(`P2-131q: requestedHarnessDriver resolved ${resolved}; pg required. No sql.js / PGlite fallback.`);
  }
}

export async function openP2131qHarness(): Promise<Harness> {
  assertPgDriverRequired();
  const h = await openHarness();
  if (h.driver !== 'pg') {
    await closeHarness(h);
    throw new Error(`P2-131q: openHarness driver=${h.driver}; pg required. No sql.js / PGlite fallback.`);
  }
  return h;
}

/** Unit check used by Q131q-H-01: a non-pg driver must throw (env is restored). */
export function assertNonPgDriverRefused(fakeDriver: string): void {
  const prev = process.env.CLOUD_DB_DRIVER;
  try {
    if (fakeDriver === '') delete process.env.CLOUD_DB_DRIVER;
    else process.env.CLOUD_DB_DRIVER = fakeDriver;
    try {
      assertPgDriverRequired();
    } catch (e) {
      const msg = (e as Error).message ?? '';
      if (!/CLOUD_DB_DRIVER=pg is required|No sql\.js/.test(msg)) throw e;
      return;
    }
    throw new Error(`P2-131q: expected refusal for CLOUD_DB_DRIVER=${JSON.stringify(fakeDriver)}`);
  } finally {
    if (prev === undefined) delete process.env.CLOUD_DB_DRIVER;
    else process.env.CLOUD_DB_DRIVER = prev;
  }
}
