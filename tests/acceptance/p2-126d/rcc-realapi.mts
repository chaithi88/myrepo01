import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createMigratedDb } from '../p2-108/make-migrated-db.ts';
import { redactText } from '../../e2e-journeys/p2-091/lib/redact.ts';

const out = path.resolve(process.env.P2126_RCC_OUT ?? 'evidence/test-runs/2026-11-12-P2-126d/rcc-realapi');
fs.mkdirSync(out, { recursive: true });
const matrix = [];
for (const file of fs.readdirSync('apps/rcc/realapi').filter((f) => f.endsWith('.test.ts'))) {
  const n = 'rg_qa_p2108_p2126d_rcc_' + randomUUID().slice(0, 8);
  const made = await createMigratedDb(n);
  fs.writeFileSync(path.join(out, file + '.migration.log'), redactText(made.migrateOutput));
  const start = new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', timeZoneName: 'short' });
  const cmd = ['test', '-w', '@rideguard/rcc', '--', 'realapi/' + file, '--maxWorkers=1', '--reporter=json', '--outputFile=' + path.join(out, file + '.json')];
  const r = spawnSync('npm', cmd, { env: { ...process.env, CLOUD_DB_DRIVER: 'pg', CLOUD_DATABASE_URL: made.url, AUTH_MODE: 'signed-synthetic' }, encoding: 'utf8' });
  fs.writeFileSync(path.join(out, file + '.log'), redactText((r.stdout ?? '') + (r.stderr ?? '')));
  const c = new pg.Client({ connectionString: made.url });
  await c.connect();
  const proof = (await c.query('select version(), inet_server_addr()::text addr, inet_server_port() port, current_database() db')).rows[0];
  await c.end();
  matrix.push({ file, command: ['npm', ...cmd], exit: r.status, status: r.status === 0 ? 'passed' : 'failed', start_CT: start, end_CT: new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', timeZoneName: 'short' }), proof });
  fs.writeFileSync(path.join(out, 'matrix.json'), JSON.stringify(matrix, null, 2));
  console.log(file, r.status);
}
if (matrix.some((r) => r.exit !== 0)) process.exitCode = 1;
