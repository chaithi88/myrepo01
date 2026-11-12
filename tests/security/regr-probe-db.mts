/** P2-079s: open the probe store for PROBE_DRIVER=sqljs|pglite|pg. pg goes through QA's tcp-pg-harness
 * (guardAdminUrl refuses port 5432 / rideguard_cloud / non-loopback BEFORE connecting; post-open guard
 * checks PgStore, inet_server_port, current_database). Fresh rg_sec_p2125s_regr_<rand> DB per probe file, dropped after. */
let dropFn: null | (() => Promise<void>) = null;
/** ADAPT-LEGACY (P2-125s, one-session-per-date / migration 0019): the P2-101s..P2-113s probes predate it and create several operational sessions on the one seed date.
 * With PROBE_LEGACY_SESSIONS=1 the PRIVATE throwaway DB drops dismissal_session_one_operational_date (simulating pre-0019 data) so their assertions run UNCHANGED.
 * (API session start still enforces assertOperationalSlot; these probes insert sessions directly.) */
async function legacy(db: any) { if (process.env.PROBE_LEGACY_SESSIONS === '1') { await db.run('DROP INDEX IF EXISTS dismissal_session_one_operational_date'); console.log('ADAPT-LEGACY dropped dismissal_session_one_operational_date in private throwaway db'); } return db; }
export async function openProbeDb(R: string, driver: string, seed: unknown) {
  const { openCloudDb } = await import(`${R}/src/db/client.ts`);
  if (driver === 'sqljs') return legacy(await openCloudDb({ driver: 'sqljs', filePath: null, seed }));
  if (driver === 'pglite') return legacy(await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed }));
  if (driver === 'pg') {
    const raw = process.env.RG_QA_PG_ADMIN_URL ?? '';
    const u = new URL(raw);
    // Belt and braces before the harness: never the demo.
    if (u.port === '' || [5432, 55432, 4000, 4100, 4910, 5173, 3002, 3003, 3004].includes(Number(u.port)) || /rideguard_cloud/.test(u.pathname)) throw new Error('P2-125s-regr guard: demo port/db refused');
    process.env.RG_QA_PG_DB_PREFIX = 'rg_sec_p2125s_regr';
    process.env.RG_QA_TASK = 'P2-125s-regr';
    const { openTcpPgStore } = await import(`${R}/../../tests/acceptance/tcp-pg-harness.ts`);
    const { db, info } = await openTcpPgStore();
    if (!String(info.database).startsWith('rg_sec_p2125s_regr_')) throw new Error('unexpected db name');
    dropFn = info.dropDatabase;
    return legacy(db);
  }
  throw new Error(`PROBE_DRIVER ${driver} not supported`);
}
export async function probeDrop() { if (dropFn) { const f = dropFn; dropFn = null; await f(); } }
