/** P2-079s: open the probe store for PROBE_DRIVER=sqljs|pglite|pg. pg goes through QA's tcp-pg-harness
 * (guardAdminUrl refuses port 5432 / rideguard_cloud / non-loopback BEFORE connecting; post-open guard
 * checks PgStore, inet_server_port, current_database). Fresh rg_sec_p2115s_<rand> DB per probe file, dropped after. */
let dropFn: null | (() => Promise<void>) = null;
export async function openProbeDb(R: string, driver: string, seed: unknown) {
  const { openCloudDb } = await import(`${R}/src/db/client.ts`);
  if (driver === 'sqljs') return openCloudDb({ driver: 'sqljs', filePath: null, seed });
  if (driver === 'pglite') return openCloudDb({ driver: 'pglite', pgliteMemory: true, seed });
  if (driver === 'pg') {
    const raw = process.env.RG_QA_PG_ADMIN_URL ?? '';
    const u = new URL(raw);
    // Belt and braces before the harness: never the demo.
    if (u.port === '' || [5432, 55432, 4000, 4100, 4910, 5173, 3002, 3003, 3004].includes(Number(u.port)) || /rideguard_cloud/.test(u.pathname)) throw new Error('P2-115s guard: demo port/db refused');
    process.env.RG_QA_PG_DB_PREFIX = process.env.RG_QA_PG_DB_PREFIX ?? 'rg_sec_p2115s';
    process.env.RG_QA_TASK = 'P2-115s';
    const { openTcpPgStore } = await import(`${R}/../../tests/acceptance/tcp-pg-harness.ts`);
    const { db, info } = await openTcpPgStore();
    if (!String(info.database).startsWith('rg_sec_p2115s_')) throw new Error('unexpected db name');
    dropFn = info.dropDatabase;
    return db;
  }
  throw new Error(`PROBE_DRIVER ${driver} not supported`);
}
export async function probeDrop() { if (dropFn) { const f = dropFn; dropFn = null; await f(); } }
