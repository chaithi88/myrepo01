// Refuses unless CLOUD_DATABASE_URL is the THROWAWAY cluster: host 127.0.0.1, port 55432, db rideguard_cloud or p2109_*,
// EDGE_DATABASE_URL unset, and the live server answers inet_server_port()=55432 with the rehearsal data dir.
import pg from '/workspace/rideguard-wt-devops-p2109f/infra/tcp-postgres/node_modules/pg/lib/index.js';
const raw = process.env.CLOUD_DATABASE_URL;
const fail = (m) => { console.error('[url-guard] REFUSE: ' + m); process.exit(9); };
if (!raw) fail('CLOUD_DATABASE_URL unset (migrate.mjs would default to BOTH demo DBs on :5432)');
if (process.env.EDGE_DATABASE_URL) fail('EDGE_DATABASE_URL is set');
for (const k of ['PGPORT', 'RG_PG_PORT', 'PGHOST', 'RG_PG_HOST', 'PGHOSTADDR', 'PGSERVICE']) if (process.env[k]) fail(`${k} is set`);
const u = new URL(raw);
if (u.hostname !== '127.0.0.1') fail('host ' + u.hostname);
if (u.port !== '55432') fail('port ' + (u.port || '(default 5432)'));
const DB = u.pathname.slice(1);
if (!/^(rideguard_cloud|p2109_[a-z0-9_]+)$/.test(DB)) fail('db ' + u.pathname);
if (u.search) fail('query params present: ' + u.search);
const c = new pg.Client({ connectionString: raw, connectionTimeoutMillis: 5000 });
await c.connect();
const r = (await c.query(`select inet_server_addr()::text a, inet_server_port() p, current_setting('data_directory') d, current_database() db`)).rows[0];
await c.end();
console.log(`[url-guard] parsed host=${u.hostname} port=${u.port} db=${u.pathname.slice(1)}; server says addr=${r.a} port=${r.p} data_directory=${r.d} db=${r.db}`);
if (r.p !== 55432 || r.d !== '/workspace/rideguard-rehearsal/p2092f-cluster' || r.db !== DB) fail('server identity mismatch');
console.log('[url-guard] OK: target is the throwaway cluster, cannot be :5432');
