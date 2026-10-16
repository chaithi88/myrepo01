/**
 * P2-085 (QA-owned) synthetic fixture setup for the ISOLATED stack DB only (sql.js file or throwaway pg).
 * Run while cloud-api is STOPPED (sql.js file is rewritten on close), then start cloud-api.
 * Refuses demo: CLOUD_SQLITE_PATH must be under /tmp/ or the P2-085 evidence dir; pg goes through guardAdminUrl-style checks.
 *   pine   : Pine dismissal_session (ENHANCED_SECURITY, active) + Carol student_dismissal in 'held' (Pine-only hold)
 *   oakhold: Riley dismissal on the seeded Oak Enhanced session in 'held' (Oak hold that Pine must not see)
 * usage: node --import tsx tests/acceptance/p2-085/seed-p2085-fixtures.ts [pine,oakhold]
 * Output: JSON of created ids (log to evidence). Not product code; mirrors seed column shapes only.
 */
import { randomUUID } from 'node:crypto';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.js';

async function main() {
  const which = new Set((process.argv[2] ?? 'pine,oakhold').split(','));
  const file = process.env.CLOUD_SQLITE_PATH; const url = process.env.CLOUD_DATABASE_URL;
  if (url) {
    // P2-085b pg path: refuse anything that is not a P2-085 throwaway database on a loopback, non-5432 instance.
    const u = new URL(url);
    if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error('refused: not a postgres url');
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname)) throw new Error('refused: pg host must be loopback');
    if (u.port === '' || u.port === '5432') throw new Error('refused: pg port 5432/default is the demo instance');
    if (u.pathname === '/rideguard_cloud' || !/^\/rg_qa_p2085_[a-z0-9_]+$/.test(u.pathname)) throw new Error('refused: not a P2-085 throwaway pg db (rg_qa_p2085_* only)');
  }
  else if (!file || !(/^\/tmp\//.test(file) || file.includes('/evidence/test-runs/2026-10-16-p2-085/'))) throw new Error('refused: CLOUD_SQLITE_PATH must be a P2-085 throwaway file');
  const db = url ? await openCloudDb({ driver: 'pg', databaseUrl: url } as any) : await openCloudDb({ driver: 'sqljs', filePath: file! } as any);
  if (url && db.driver !== 'pg') { await db.close(); throw new Error(`expected pg, got ${db.driver} (no fallback)`); }
  const out: Record<string, string> = { driver: db.driver };
  if (which.has('pine')) {
    const s = randomUUID(); const d = randomUUID();
    await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
      VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [s, IDS.tenant, IDS.schoolPine, SEED_SCHOOL_DATE]);
    await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version)
      VALUES (?, ?, ?, ?, ?, 'held', 1)`, [d, IDS.tenant, IDS.schoolPine, s, IDS.studentCarol]);
    Object.assign(out, { pineSession: s, pineCarolDismissal: d });
  }
  if (which.has('oakhold')) {
    const d = randomUUID();
    await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version)
      VALUES (?, ?, ?, ?, ?, 'held', 1)`, [d, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, IDS.studentRiley]);
    out.oakRileyHeldDismissal = d;
  }
  await db.close();
  console.log(JSON.stringify(out));
}
main().catch((e) => { console.error(e); process.exit(1); });
