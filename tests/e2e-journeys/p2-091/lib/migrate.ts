/**
 * TASK-P2-091 (QA-owned): migrate a fresh throwaway TCP pg DB ONLY through the real path
 * `node infra/tcp-postgres/migrate.mjs` (CLOUD_DATABASE_URL = the journey DB; EDGE unset).
 * FAIL LOUD (Coordinator P2-099 steering): any non-zero exit, any "idempotent skip"/"already exists" line on a
 * FRESH DB, or any additive migration missing from the applied list aborts setup. Nothing is swallowed here.
 * (migrate.mjs itself still treats "already exists" on database/schema.sql as a skip — on a fresh DB that can
 * only mean a defect, so this wrapper turns it into a setup failure. Older PGlite/tcp-pg harnesses that swallow
 * "already exists" are NOT modified; see the handoff harness finding.)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface MigrateResult { exitCode: number; applied: string[]; skips: string[]; expected: string[]; log: string }

export function expectedMigrations(repoRoot: string): string[] {
  const dir = path.join(repoRoot, 'database/migrations');
  return fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/i.test(f) && !f.startsWith('0001_')).sort();
}

/** Run migrate.mjs; returns the raw result (never throws). */
export function runMigrateMjs(repoRoot: string, dbUrl: string, logFile: string, label: string): MigrateResult {
  const u = new URL(dbUrl);
  if (!u.pathname.startsWith('/rg_qa_p2091_') || u.port === '' || u.port === '5432') throw new Error(`P2-091 SETUP FAILED: migrate target refused (${u.port}${u.pathname})`);
  const env: NodeJS.ProcessEnv = { ...process.env, CLOUD_DATABASE_URL: dbUrl };
  for (const k of ['EDGE_DATABASE_URL', 'RG_PG_PORT', 'PGPORT', 'RG_PG_HOST', 'RG_PG_USER', 'RG_PG_PASSWORD']) delete env[k];
  const script = path.join(repoRoot, 'infra/tcp-postgres/migrate.mjs');
  if (!fs.existsSync(script)) throw new Error(`P2-091 SETUP FAILED: ${script} missing`);
  const r = spawnSync(process.execPath, [script], { cwd: path.dirname(script), env, encoding: 'utf8', timeout: 120000 });
  const log = `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.appendFileSync(logFile, `### ${new Date().toISOString()} ${label}: node infra/tcp-postgres/migrate.mjs (CLOUD_DATABASE_URL=${u.protocol}//***@${u.host}${u.pathname}) exit=${r.status ?? r.signal}\n${log}\n`);
  const appliedLine = log.split('\n').find((l) => /\] applied: /.test(l)) ?? '';
  const applied = appliedLine ? appliedLine.replace(/^.*\] applied: /, '').split(', ').map((s) => s.trim()) : [];
  const skips = log.split('\n').filter((l) => /idempotent skip|already exists|duplicate column/i.test(l));
  const empties = log.split('\n').filter((l) => /skip empty: /.test(l)).map((l) => l.replace(/^.*skip empty: /, '').trim());
  return { exitCode: r.status ?? -1, applied: [...applied, ...empties.map((e) => `${e} (empty)`)], skips, expected: expectedMigrations(repoRoot), log };
}

/** Strict check for a FRESH database. Throws "P2-091 SETUP FAILED: migration ..." on anything abnormal. */
export function assertFreshMigration(m: MigrateResult): void {
  const tail = m.log.split('\n').slice(-8).join('\n');
  if (m.exitCode !== 0) throw new Error(`P2-091 SETUP FAILED: migration error (migrate.mjs exit ${m.exitCode}); no fallback.\n${tail}`);
  if (m.skips.length) throw new Error(`P2-091 SETUP FAILED: migration reported a skipped/'already exists' step on a FRESH DB (not swallowed): ${m.skips[0]}`);
  if (!m.applied.includes('database/schema.sql')) throw new Error('P2-091 SETUP FAILED: migration did not apply database/schema.sql');
  const got = new Set(m.applied.map((a) => a.replace(/ \(empty\)$/, '')));
  const missing = m.expected.filter((f) => !got.has(f));
  if (missing.length) throw new Error(`P2-091 SETUP FAILED: migrations not applied: ${missing.join(', ')}`);
}
