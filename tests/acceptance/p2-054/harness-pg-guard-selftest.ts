/**
 * TASK-P2-054 guard self-test for the P2-045 harness pg mode (QA-owned; not *.test.ts, so suite
 * counts are unchanged). Proves startHarness() FAILS OUTRIGHT instead of landing on sql.js / PGlite /
 * the shared demo. Refusals for 5432 / rideguard_cloud / non-loopback / unix-socket / missing URL
 * throw inside guardAdminUrl() BEFORE any pg.Client is constructed, so nothing connects to the demo.
 * Post-open checks (driver 'pg', PgStore class, pool host/port, SELECT version(), inet_server_addr,
 * inet_server_port, current_database) run on the good case and are printed as the GUARD OK line.
 * Usage: RG_QA_PG_ADMIN_URL=postgresql://...@127.0.0.1:55449/postgres node --import tsx tests/acceptance/p2-054/harness-pg-guard-selftest.ts
 */
import os from 'node:os';
import path from 'node:path';
import { startHarness } from '../p2-045/harness.ts';

const good = process.env.RG_QA_PG_ADMIN_URL ?? '';
const withPath = (db: string) => {
  const u = new URL(good);
  u.pathname = `/${db}`;
  return u.toString();
};
const cases: Array<{ name: string; env: Record<string, string | undefined>; expect: 'throw' | 'ok'; driver?: string; match?: RegExp }> = [
  { name: 'CLOUD_DB_DRIVER=postgres (unknown value) refused', env: { CLOUD_DB_DRIVER: 'postgres' }, expect: 'throw', match: /refused/ },
  { name: 'pg without RG_QA_PG_ADMIN_URL refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: undefined }, expect: 'throw', match: /requires RG_QA_PG_ADMIN_URL/ },
  { name: 'pg ignores CLOUD_DATABASE_URL (demo URL set, admin URL missing -> still refused)', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: undefined, CLOUD_DATABASE_URL: 'postgresql://x:y@127.0.0.1:5432/rideguard_cloud' }, expect: 'throw', match: /requires RG_QA_PG_ADMIN_URL/ },
  { name: 'demo port 5432 refused before connect', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@127.0.0.1:5432/postgres' }, expect: 'throw', match: /port 5432 refused/ },
  { name: 'implicit default port refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@127.0.0.1/postgres' }, expect: 'throw', match: /explicit port required/ },
  { name: 'database rideguard_cloud refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: withPath('rideguard_cloud') }, expect: 'throw', match: /rideguard_cloud refused/ },
  { name: 'non-loopback host refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@db.example.invalid:55449/postgres' }, expect: 'throw', match: /refused/ },
  { name: 'unix-socket ?host= override refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@127.0.0.1:55449/postgres?host=/tmp' }, expect: 'throw', match: /host= override refused/ },
  { name: 'good disposable TCP URL opens PgStore + guard OK', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: good }, expect: 'ok', driver: 'pg' },
  { name: 'pglite still selectable explicitly (no silent pg fallback)', env: { CLOUD_DB_DRIVER: 'pglite' }, expect: 'ok', driver: 'pglite' },
  { name: 'default (unset) still sql.js', env: { CLOUD_DB_DRIVER: undefined }, expect: 'ok', driver: 'sqljs' },
];

async function main() {
  let failed = 0;
  const saved = { ...process.env };
  let port = 4097;
  for (const c of cases) {
    process.env = { ...saved };
    for (const [k, v] of Object.entries(c.env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try {
      const h = await startHarness({ port: port++, dbPath: path.join(os.tmpdir(), `p2054-guard-${process.pid}.sqlite`) });
      const drv = h.driver;
      const real = h.db.driver;
      await h.close();
      if (c.expect === 'ok' && drv === c.driver && real === c.driver) console.log(`PASS ${c.name} (driver=${drv}, store=${real})`);
      else {
        failed++;
        console.log(`FAIL ${c.name}: opened driver=${drv} store=${real}, expected ${c.expect} ${c.driver ?? ''}`);
      }
    } catch (e) {
      const msg = String((e as Error).message);
      if (c.expect === 'throw' && (!c.match || c.match.test(msg))) console.log(`PASS ${c.name}: threw "${msg}"`);
      else {
        failed++;
        console.log(`FAIL ${c.name}: threw "${msg}"`);
      }
    }
  }
  console.log(failed === 0 ? `P2-054 HARNESS GUARD SELFTEST OK ${cases.length}/${cases.length}` : `P2-054 HARNESS GUARD SELFTEST FAILED ${failed}`);
  process.exit(failed === 0 ? 0 : 1);
}
void main();
