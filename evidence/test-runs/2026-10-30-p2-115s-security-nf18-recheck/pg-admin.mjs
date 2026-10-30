// P2-106s: run one admin SQL statement on the throwaway cluster (guarded: 127.0.0.1, not 5432, not rideguard_cloud). Prints rows; never prints the URL.
import { createRequire } from 'node:module';
const require = createRequire('/workspace/rideguard-wt-security-p2112s-e87/services/cloud-api/package.json');
const pg = require('pg');
const u = new URL(process.env.RG_QA_PG_ADMIN_URL);
if (u.hostname !== '127.0.0.1' || u.port === '' || +u.port === 5432 || /rideguard_cloud/.test(u.pathname)) { console.error('REFUSE'); process.exit(2); }
const c = new pg.Client({ connectionString: u.toString() }); await c.connect();
for (const sql of process.argv.slice(2)) { const r = await c.query(sql); console.log(`ADMIN[${u.port}] ${sql} -> ${JSON.stringify(r.rows)}`); }
await c.end();
