/** P2-066: run the P2-066 date cases against a throwaway TCP pg via QA's tcp-pg-harness (guarded). */
process.env.P2066_PG_ONLY = '1';
import { openProbeDb, probeDrop } from './probe-db.mts';
const R = process.env.PROBE_ROOT!;
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { dateCases } = await import(`${R}/test/session-date-validation-p2-066.test.ts`);
dateCases(async () => {
  const db: any = await openProbeDb(R, 'pg', seedSyntheticFixture);
  const close = db.close?.bind(db);
  db.close = async () => { await close?.(); await probeDrop(); };
  return db;
}, 'pg');
