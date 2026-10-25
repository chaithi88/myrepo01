/**
 * TASK-P2-094 — shared driver list for multi-driver tests.
 * Default: sql.js + PGlite (unchanged behaviour). With RG_TEST_TCP_PG=1 a third driver 'pg' is added:
 * a fresh throwaway database per open through the QA TCP harness (tests/acceptance/tcp-pg-harness.ts;
 * needs RG_QA_PG_ADMIN_URL to a loopback server; refuses 5432 / rideguard_cloud). close() drops it.
 */
import type { DbClient } from '../../src/db/client.js';
import { openCloudDb } from '../../src/db/client.js';
import { seedSyntheticFixture } from '../../src/db/seed.js';

export type TestDriver = 'sqljs' | 'pglite' | 'pg';

export const TEST_DRIVERS: readonly TestDriver[] =
  process.env.RG_TEST_TCP_PG === '1' ? ['sqljs', 'pglite', 'pg'] : ['sqljs', 'pglite'];

export async function openTestDb(driver: TestDriver): Promise<DbClient> {
  if (driver === 'sqljs') return openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
  if (driver === 'pglite') return openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
  const harness = '../../../../tests/acceptance/tcp-pg-harness.js';
  const { openTcpPgStore } = (await import(harness)) as {
    openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }>;
  };
  const { db, info } = await openTcpPgStore();
  const close = db.close.bind(db);
  db.close = async () => {
    await close();
    await info.dropDatabase();
  };
  return db;
}
