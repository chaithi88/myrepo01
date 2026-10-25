// P2-099 part 1 proof helper (throwaway TCP pg only; synthetic rows only).
// usage: node p1-helper.mjs <cmd> <adminUrl> <db>
//   createdb | demo-state | counts | check
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const require = createRequire(path.join(ROOT, 'infra/tcp-postgres/package.json'));
const pg = require('pg');
const [cmd, adminUrl, db] = process.argv.slice(2);
const u = new URL(adminUrl);
if (u.port === '5432' || db === 'rideguard_cloud' || !/^p2099_/.test(db)) { console.error('REFUSED target'); process.exit(2); }
const dbUrl = () => { const x = new URL(adminUrl); x.pathname = '/' + db; return x.toString(); };
async function withClient(url, fn) { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await fn(c); } finally { await c.end(); } }
// Demo state = the commit before 0018 existed (ea95b85^): its schema.sql + 0002..0017.
const PRE = 'ea95b85^';
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' });
const T = { tenant: '99000000-0000-4000-8000-000000000001', school: '99000000-0000-4000-8000-000000000002',
  admin: '99000000-0000-4000-8000-000000000003', guardian: '99000000-0000-4000-8000-000000000004',
  s1: '99000000-0000-4000-8000-000000000005', s2: '99000000-0000-4000-8000-000000000006',
  session: '99000000-0000-4000-8000-000000000007', visit: '99000000-0000-4000-8000-000000000008',
  d1: '99000000-0000-4000-8000-000000000009', d2: '99000000-0000-4000-8000-00000000000a',
  vp: '99000000-0000-4000-8000-00000000000b', r1: '99000000-0000-4000-8000-00000000000c',
  r2: '99000000-0000-4000-8000-00000000000d', commit: '99000000-0000-4000-8000-00000000000e',
  sd1: '99000000-0000-4000-8000-00000000000f', sd2: '99000000-0000-4000-8000-000000000010' };
const cmds = {
  async createdb() {
    await withClient(adminUrl, async (c) => { await c.query(`DROP DATABASE IF EXISTS ${db}`); await c.query(`CREATE DATABASE ${db}`); });
    console.log(`created ${db}`);
  },
  async 'demo-state'() {
    await cmds.createdb();
    const files = git('ls-tree', '--name-only', PRE, 'database/migrations/').trim().split('\n')
      .filter((f) => /\/\d{4}_.*\.sql$/.test(f) && !/\/0001_/.test(f)).sort();
    if (files.some((f) => /0018_/.test(f))) throw new Error('pre-0018 tree has 0018');
    await withClient(dbUrl(), async (c) => {
      await c.query(git('show', `${PRE}:database/schema.sql`).split('\n').filter((l) => !l.trim().startsWith('\\')).join('\n'));
      console.log(`applied ${PRE}:database/schema.sql`);
      for (const f of files) { await c.query(git('show', `${PRE}:${f}`)); console.log(`applied ${PRE}:${f}`); }
      await c.query('BEGIN');
      await c.query(`INSERT INTO tenant (id, name) VALUES ($1, 'P2-099 synthetic tenant')`, [T.tenant]);
      await c.query(`INSERT INTO school (id, tenant_id, name, timezone) VALUES ($1, $2, 'P2-099 synthetic school', 'America/Denver')`, [T.school, T.tenant]);
      await c.query(`INSERT INTO app_user (id, display_name) VALUES ($1, 'P2-099 admin'), ($2, 'P2-099 guardian')`, [T.admin, T.guardian]);
      await c.query(`INSERT INTO student (id, tenant_id, school_id, display_name) VALUES ($1, $3, $4, 'P2-099 Student A'), ($2, $3, $4, 'P2-099 Student B')`, [T.s1, T.s2, T.tenant, T.school]);
      await c.query(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision) VALUES ($1, $2, $3, '2026-10-25', 'ENHANCED_SECURITY', 1)`, [T.session, T.tenant, T.school]);
      await c.query(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, state) VALUES ($1, $2, $3, $4, 'arrived')`, [T.visit, T.tenant, T.school, T.session]);
      for (const [d, s, st, cm] of [[T.d1, T.s1, 'consumed', T.commit], [T.d2, T.s2, 'active', null]]) {
        await c.query(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, state, consumption_release_commit_id)
          VALUES ($1, $2, $3, $4, 'P2-099 delegate', 'delegate@synthetic.invalid', '2026-10-25', '2026-10-25T20:00:00Z', '2026-10-25T21:00:00Z', $5, $6, $7)`, [d, T.tenant, T.school, s, T.guardian, st, cm]);
      }
      await c.query(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, delegation_id, actor_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [T.vp, T.tenant, T.school, T.visit, T.s1, T.d1, T.admin]);
      await c.query(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, visit_id, authorization_revision, edge_epoch, idempotency_key, expires_at, release_commit_id)
        VALUES ($1, $3, $4, $5, $6, $8, $10, 1, 1, 'p2099-k1', '2026-10-25T21:00:00Z', $11), ($2, $3, $4, $5, $7, $9, $10, 1, 1, 'p2099-k2', '2026-10-25T21:00:00Z', NULL)`,
        [T.r1, T.r2, T.tenant, T.school, T.session, T.d1, T.d2, T.s1, T.s2, T.visit, T.commit]);
      await c.query(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, release_commit_id) VALUES ($1, $3, $4, $5, $6, $8, 'release_authorized', $9), ($2, $3, $4, $5, $7, NULL, 'waiting', NULL)`,
        [T.sd1, T.sd2, T.tenant, T.school, T.session, T.s1, T.s2, T.visit, T.commit]);
      await c.query('COMMIT');
      console.log('inserted synthetic rows');
    });
    await cmds.check();
  },
  async counts() {
    await withClient(dbUrl(), async (c) => {
      const t = (await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`)).rows;
      const out = {};
      for (const { table_name } of t) out[table_name] = (await c.query(`SELECT count(*)::int AS n FROM "${table_name}"`)).rows[0].n;
      const nonzero = Object.fromEntries(Object.entries(out).filter(([, n]) => n > 0));
      const rr = (await c.query(`SELECT id, delegation_id, student_id, release_commit_id FROM release_reservation ORDER BY id`)).rows;
      console.log(JSON.stringify({ tables: Object.keys(out).length, totalRows: Object.values(out).reduce((a, b) => a + b, 0), nonzero, release_reservation: rr }));
    });
  },
  async check() {
    await withClient(dbUrl(), async (c) => {
      const con = (await c.query(`SELECT conname, convalidated FROM pg_constraint WHERE conrelid='release_reservation'::regclass AND conname='release_reservation_exactly_one_party'`)).rows;
      const idx = (await c.query(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename='release_reservation' AND indexname='release_reservation_one_commit_per_visit_student'`)).rows;
      const cols = (await c.query(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name='release_reservation' AND column_name IN ('delegation_id','guardian_user_id','visit_party_id') ORDER BY column_name`)).rows;
      const fks = (await c.query(`SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='release_reservation'::regclass AND contype='f' ORDER BY conname`)).rows;
      console.log(JSON.stringify({ constraint: con, index: idx, columns: cols, foreignKeys: fks }, null, 1));
    });
  },
};
await cmds[cmd]();
