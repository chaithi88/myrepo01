/**
 * P2-095b throwaway cloud-api built from this worktree at base 51f7956 (P2-094 on main).
 * sql.js IN-MEMORY + synthetic seed. Optional SCHOOL_TZ override for Oakridge (synthetic).
 * Adds two synthetic claims: VALID (active grant, window now-10m..now+2h) and DENIED
 * (claim school != grant school, mirrors cloud-api P2-094 test). Never the demo DB.
 *   cd services/cloud-api && PORT=4195 [SCHOOL_TZ=...] npx tsx ../../evidence/test-runs/2026-10-25-p2-095b/throwaway-api.mts
 */
import { randomUUID } from 'node:crypto';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.ts';
import { IDS } from '../../../services/cloud-api/src/db/ids.ts';
import { buildApp } from '../../../services/cloud-api/src/app.ts';
import { sha256 } from '../../../services/cloud-api/src/util/hash.ts';

const port = Number(process.env.PORT);
if (!port || port === 4000 || port === 3003) throw new Error('temp port required');
const db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
const tz = process.env.SCHOOL_TZ;
if (tz) await db.run(`UPDATE school SET timezone = ? WHERE id = ?`, [tz, IDS.schoolOak]);
const zone = tz ?? (await db.get<{ timezone: string }>(`SELECT timezone FROM school WHERE id = ?`, [IDS.schoolOak]))!.timezone;
const schoolDate = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const start = new Date(Date.now() - 10 * 60e3).toISOString();
const end = new Date(Date.now() + 2 * 3600e3).toISOString();

async function claim(token: string, denied: boolean) {
  const del = randomUUID();
  await db.run(
    `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
     VALUES (?, ?, ?, ?, 'P2095b Delegate (synthetic)', '+15555550951', ?, ?, ?, ?, 1, 'active', 1)`,
    [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, schoolDate, start, end, IDS.userOakGuardianAvery],
  );
  await db.run(
    `INSERT INTO delegation_claim (id, tenant_id, school_id, delegation_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [randomUUID(), IDS.tenant, denied ? IDS.schoolPine : IDS.schoolOak, del, sha256(token), end],
  );
}
await claim('synth-claim-p2095b-valid', false);
await claim('synth-claim-p2095b-denied', true);
const app = await buildApp(db);
await app.listen({ port, host: '127.0.0.1' });
console.log(JSON.stringify({ port, schoolTz: zone, schoolDate, windowStart: start, windowEnd: end }));
