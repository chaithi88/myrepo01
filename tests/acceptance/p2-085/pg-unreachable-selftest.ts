/**
 * P2-085 harness check (NOT a product suite): CLOUD_DB_DRIVER=pg against an unreachable loopback port
 * must throw loudly — no silent fallback to sql.js or PGlite. Covers both the QA acceptance harness
 * (openHarness / tcp-pg-harness) and the product openCloudDb({driver:'pg'}) path.
 * usage: node --import tsx tests/acceptance/p2-085/pg-unreachable-selftest.ts [port]
 */
import net from 'node:net';
async function main() {
const port = Number(process.argv[2] ?? 55499);
if (port === 5432) throw new Error('refused: 5432');
const inUse = await new Promise<boolean>((r) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); r(true); }); s.once('error', () => r(false)); });
if (inUse) { console.error(`port ${port} is listening; pick a closed port`); process.exit(2); }
process.env.CLOUD_DB_DRIVER = 'pg';
process.env.RG_QA_PG_ADMIN_URL = `postgresql://nobody:nopw@127.0.0.1:${port}/postgres`;
delete process.env.CLOUD_DATABASE_URL;
let failed = 0;
async function expectThrow(name: string, fn: () => Promise<unknown>, match: RegExp) {
  try {
    const r: any = await fn();
    failed++; console.log(`FAIL ${name}: resolved (driver=${r?.driver ?? r?.db?.driver ?? '?'}) — silent fallback`);
    try { await r?.app?.close?.(); await (r?.db ?? r)?.close?.(); } catch {}
  } catch (e) {
    const msg = (e as Error).message || String((e as any).code ?? e);
    const code = (e as any).code ?? (e as any).errors?.[0]?.code ?? '';
    if (match.test(`${msg} ${code}`)) console.log(`PASS ${name}: threw ${code} "${msg.split('\n')[0]}"`);
    else { failed++; console.log(`FAIL ${name}: unexpected error "${msg}" ${code}`); }
  }
}
const { openHarness } = await import('../helpers.ts');
await expectThrow('acceptance openHarness (tcp-pg-harness) unreachable', () => openHarness(), /ECONNREFUSED|connect|timeout/i);
const { openCloudDb } = await import('../../../services/cloud-api/src/db/client.js');
await expectThrow('product openCloudDb pg unreachable', async () => { const db: any = await openCloudDb({ driver: 'pg', databaseUrl: `postgresql://nobody:nopw@127.0.0.1:${port}/rg_qa_p2085_probe` } as any); await db.get?.('SELECT 1', []); return db; }, /ECONNREFUSED|connect|timeout/i);
await expectThrow('product openCloudDb pg without URL', () => openCloudDb({ driver: 'pg' } as any), /requires CLOUD_DATABASE_URL/);
console.log(failed === 0 ? 'FAIL-LOUD SELFTEST OK 3/3' : `FAIL-LOUD SELFTEST FAILED ${failed}`);
process.exit(failed === 0 ? 0 : 1);
}
main().catch((e) => { console.error('selftest crashed', e); process.exit(1); });
