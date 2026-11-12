// P2-125s item 8: migration 0019 on THROWAWAY pg databases only (port from RG_QA_PG_ADMIN_URL, never 5432 / rideguard_cloud). Fail-loud (non-zero exit on a failed expectation).
// Usage: node mig0019-probe.mjs <target-root> ; target-root = worktree whose database/ is applied (read-only for the source).
import fs from 'node:fs'; import path from 'node:path'; import { randomBytes, randomUUID } from 'node:crypto'; import { createRequire } from 'node:module';
const root = path.resolve(process.argv[2]); const require = createRequire(path.join(root, 'package.json')); const pg = require('pg');
const admin = new URL(process.env.RG_QA_PG_ADMIN_URL ?? ''); if (!admin.port || [5432, 55432, 4000, 4100, 4910, 5173, 3002, 3003, 3004].includes(Number(admin.port)) || /rideguard_cloud/.test(admin.pathname)) throw new Error('guard: demo port/db refused');
const mask = (u) => String(u).replace(/(:\/\/[^:]+:)[^@]+@/, '$1***@');
const FAILS = []; const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) FAILS.push(m); };
const strip = (raw) => raw.split(/\r?\n/).filter((l) => !l.trim().startsWith('\\')).join('\n');
const MIGS = fs.readdirSync(path.join(root, 'database/migrations')).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const PRE_APPLY = `SELECT school_id, school_date, COUNT(*) AS operational_rows, array_agg(id ORDER BY created_at) AS session_ids, array_agg(status ORDER BY created_at) AS statuses FROM dismissal_session WHERE status IN ('active','reopened') GROUP BY school_id, school_date HAVING COUNT(*) > 1`;
async function withDb(label, fn) {
  const name = `rg_sec_p2125s_mig_${randomBytes(4).toString('hex')}`; const a = new pg.Client({ connectionString: admin.toString() }); await a.connect();
  await a.query(`CREATE DATABASE ${name}`); const u = new URL(admin.toString()); u.pathname = `/${name}`;
  const c = new pg.Client({ connectionString: u.toString() }); await c.connect();
  console.log(`--- ${label}: throwaway db ${name} @ ${mask(u)} (port ${u.port})`);
  try { await c.query(strip(fs.readFileSync(path.join(root, 'database/schema.sql'), 'utf8'))); for (const f of MIGS.filter((x) => !x.startsWith('0019'))) await c.query(strip(fs.readFileSync(path.join(root, 'database/migrations', f), 'utf8'))); await fn(c); }
  finally { await c.end(); await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await a.end(); console.log(`--- ${label}: dropped ${name}`); }
}
const M19 = strip(fs.readFileSync(path.join(root, 'database/migrations/0019_p2_123d_session_release_recovery.sql'), 'utf8'));
const idxExists = async (c) => (await c.query(`SELECT indexdef FROM pg_indexes WHERE indexname='dismissal_session_one_operational_date'`)).rows[0]?.indexdef ?? null;
const cols = async (c) => (await c.query(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name='release_reservation' AND column_name IN ('invalidated_release_commit_id','invalidated_at') ORDER BY 1`)).rows;
async function seed(c) { const t = randomUUID(), s = randomUUID(); await c.query(`INSERT INTO tenant (id,name) VALUES ($1,'mig')`, [t]); await c.query(`INSERT INTO school (id,tenant_id,name,timezone) VALUES ($1,$2,'mig','America/Chicago')`, [s, t]); return { t, s }; }
const sess = (c, t, s, date, status) => c.query(`INSERT INTO dismissal_session (id,tenant_id,school_id,school_date,mode,policy_revision,status) VALUES ($1,$2,$3,$4,'ENHANCED_SECURITY',1,$5)`, [randomUUID(), t, s, date, status]);
console.log(`migrations before 0019: ${MIGS.filter((x) => !x.startsWith('0019')).length} files; 0019 sha=${(await import('node:crypto')).createHash('sha256').update(M19).digest('hex').slice(0, 12)}`);
await withDb('A clean data', async (c) => {
  const { t, s } = await seed(c); await sess(c, t, s, '2040-01-01', 'closed'); await sess(c, t, s, '2040-01-01', 'active'); await sess(c, t, s, '2040-01-02', 'reopened');
  ok((await c.query(PRE_APPLY)).rows.length === 0, 'A pre-apply query: 0 duplicate operational (school,date) groups (closed+active on one date is NOT a duplicate)');
  ok((await idxExists(c)) === null && (await cols(c)).length === 0, 'A before: no index, no invalidated_* columns');
  await c.query(M19); const ix = await idxExists(c); ok(!!ix && /UNIQUE/.test(ix) && /WHERE/.test(ix), `A apply 0019 OK: ${ix}`);
  const cl = await cols(c); ok(cl.length === 2 && cl.every((r) => r.is_nullable === 'YES'), `A two nullable columns added: ${JSON.stringify(cl)}`);
  await c.query(M19); ok(true, 'A re-apply (idempotent) OK');
  let code = ''; try { await sess(c, t, s, '2040-01-02', 'active'); } catch (e) { code = e.code; } ok(code === '23505', `A DB refuses a 2nd operational session on a date even bypassing the API (reopened + active) -> SQLSTATE ${code}`);
  let code2 = ''; try { await sess(c, t, s, '2040-01-01', 'closed'); } catch (e) { code2 = e.code; } ok(code2 === '', 'A a further CLOSED session on that date is allowed');
  const rows0 = (await c.query(`SELECT COUNT(*) AS n FROM dismissal_session`)).rows[0].n;
  await c.query(`DROP INDEX dismissal_session_one_operational_date; ALTER TABLE release_reservation DROP COLUMN invalidated_release_commit_id; ALTER TABLE release_reservation DROP COLUMN invalidated_at;`);
  ok((await idxExists(c)) === null && (await cols(c)).length === 0 && (await c.query(`SELECT COUNT(*) AS n FROM dismissal_session`)).rows[0].n === rows0, 'A rollback (DROP INDEX + 2x DROP COLUMN) restores the pre-0019 schema; no data row lost');
});
await withDb('B duplicate operational data', async (c) => {
  const { t, s } = await seed(c); await sess(c, t, s, '2040-03-01', 'active'); await sess(c, t, s, '2040-03-01', 'reopened'); await sess(c, t, s, '2040-03-02', 'active'); await sess(c, t, s, '2040-03-02', 'active'); await sess(c, t, s, '2040-03-03', 'active');
  const dup = (await c.query(PRE_APPLY)).rows; ok(dup.length === 2 && dup.every((r) => Number(r.operational_rows) >= 2), `B pre-apply query finds the 2 duplicate groups (active+reopened, active+active): ${JSON.stringify(dup.map((r) => ({ d: String(r.school_date).slice(0, 15), n: r.operational_rows, st: r.statuses })))}`);
  let err = null; try { await c.query(M19); } catch (e) { err = e; } ok(err && err.code === '23505', `B apply 0019 FAILS loudly: ${err?.code} ${String(err?.message).slice(0, 90)}`);
  ok((await idxExists(c)) === null && (await cols(c)).length === 0, 'B failure is ATOMIC (multi-statement simple query = one implicit tx): no index AND no invalidated_* columns were added');
  ok((await c.query(`SELECT COUNT(*) AS n FROM dismissal_session`)).rows[0].n === '5', 'B no row changed or auto-closed');
  // operator remediation (manual, reviewed): close the older duplicate of each group, then apply
  await c.query(`UPDATE dismissal_session SET status='closed' WHERE id IN (SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY school_id, school_date ORDER BY created_at DESC, id) rn FROM dismissal_session WHERE status IN ('active','reopened')) x WHERE rn>1)`);
  ok((await c.query(PRE_APPLY)).rows.length === 0, 'B after manual remediation pre-apply query is empty'); await c.query(M19); ok(!!(await idxExists(c)), 'B apply succeeds after remediation');
});
console.log(FAILS.length ? `RESULT: ${FAILS.length} FAILED` : 'RESULT: all migration 0019 expectations hold'); process.exit(FAILS.length ? 1 : 0);
