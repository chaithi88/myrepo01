/**
 * TASK-P2-049 guard self-test (QA-owned; not a *.test.ts so it never changes suite counts).
 * Proves openHarness() FAILS OUTRIGHT instead of silently landing on sql.js / PGlite / the demo.
 * Refusal cases for port 5432 / rideguard_cloud / non-TCP hosts throw inside guardAdminUrl()
 * BEFORE any pg.Client is constructed, so nothing connects to the shared demo.
 * Usage: RG_QA_PG_ADMIN_URL=postgresql://...@127.0.0.1:55449/postgres node --import tsx tests/acceptance/tcp-pg-guard-selftest.ts
 */
import { openHarness, closeHarness } from './helpers.ts';

const good = process.env.RG_QA_PG_ADMIN_URL ?? '';
const withPath = (db: string) => {
  const u = new URL(good);
  u.pathname = `/${db}`;
  return u.toString();
};
const cases: Array<{ name: string; env: Record<string, string | undefined>; expect: 'throw' | 'ok'; match?: RegExp }> = [
  { name: 'CLOUD_DB_DRIVER=pglite refused', env: { CLOUD_DB_DRIVER: 'pglite' }, expect: 'throw', match: /pglite refused/i },
  { name: 'CLOUD_DB_DRIVER=postgres (unknown value) refused', env: { CLOUD_DB_DRIVER: 'postgres' }, expect: 'throw', match: /refused/ },
  { name: 'pg without RG_QA_PG_ADMIN_URL refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: undefined }, expect: 'throw', match: /requires RG_QA_PG_ADMIN_URL/ },
  { name: 'demo port 5432 refused before connect', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@127.0.0.1:5432/postgres' }, expect: 'throw', match: /port 5432 refused/ },
  { name: 'implicit default port refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@127.0.0.1/postgres' }, expect: 'throw', match: /explicit port required/ },
  { name: 'database rideguard_cloud refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: withPath('rideguard_cloud') }, expect: 'throw', match: /rideguard_cloud refused/ },
  { name: 'non-loopback host refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@db.example.invalid:55449/postgres' }, expect: 'throw', match: /refused/ },
  { name: 'unix-socket ?host= override refused', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: 'postgresql://x:y@127.0.0.1:55449/postgres?host=/tmp' }, expect: 'throw', match: /host= override refused/ },
  { name: 'good disposable TCP URL opens + guard OK', env: { CLOUD_DB_DRIVER: 'pg', RG_QA_PG_ADMIN_URL: good }, expect: 'ok' },
  { name: 'default (unset) still sql.js', env: { CLOUD_DB_DRIVER: undefined }, expect: 'ok' },
];

async function main() {
let failed = 0;
const saved = { ...process.env };
for (const c of cases) {
  process.env = { ...saved };
  for (const [k, v] of Object.entries(c.env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    const h = await openHarness();
    const drv = h.driver;
    await closeHarness(h);
    if (c.expect === 'ok') console.log(`PASS ${c.name} (driver=${drv})`);
    else {
      failed++;
      console.log(`FAIL ${c.name}: opened driver=${drv}, expected throw`);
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
console.log(failed === 0 ? `GUARD SELFTEST OK ${cases.length}/${cases.length}` : `GUARD SELFTEST FAILED ${failed}`);
process.exit(failed === 0 ? 0 : 1);
}
void main();
