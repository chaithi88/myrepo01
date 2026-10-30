/**
 * TASK-P2-091 (QA-owned): start/stop the REAL cloud-api HTTP server (services/cloud-api/src/index.ts, the
 * product entry point) on the QA port plan (api 127.0.0.1:4185) against a throwaway TCP Postgres database.
 * Fail loud: refuses demo ports, refuses an occupied port, throws if the process exits or /health does not
 * report persistence "pg" within the timeout. Never falls back to sql.js or PGlite.
 */
import { redactPathInPlace } from './redact.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export const DEMO_PORTS = [5432, 4000, 3002, 3003, 5173];
export const API_PORT = Number(process.env.P2091_API_PORT ?? 4185);
export const API_BASE = `http://127.0.0.1:${API_PORT}`;

export function portOpen(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((r) => {
    const s = net.connect(port, host);
    s.setTimeout(1500);
    s.once('connect', () => { s.destroy(); r(true); });
    s.once('timeout', () => { s.destroy(); r(false); });
    s.once('error', () => r(false));
  });
}

export interface ApiHandle { child: ChildProcess; logFile: string; health: Record<string, unknown>; stop: () => Promise<void> }

export async function startApi(opts: { repoRoot: string; databaseUrl: string; logFile: string; timeoutMs?: number; expectDriver?: string }): Promise<ApiHandle> {
  if (DEMO_PORTS.includes(API_PORT)) throw new Error(`P2-091 SETUP FAILED: API port ${API_PORT} is a demo port`);
  if (await portOpen(API_PORT)) throw new Error(`P2-091 SETUP FAILED: 127.0.0.1:${API_PORT} already in use (stale QA server?)`);
  const u = new URL(opts.databaseUrl);
  if (u.port === '5432' || u.port === '' || u.pathname === '/rideguard_cloud') throw new Error('P2-091 SETUP FAILED: database URL refused (demo)');
  fs.mkdirSync(path.dirname(opts.logFile), { recursive: true });
  const out = fs.openSync(opts.logFile, 'a');
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.CLOUD_SQLITE_PATH;
  delete env.RG_QA_PG_ADMIN_URL;
  Object.assign(env, {
    CLOUD_DB_DRIVER: 'pg',
    CLOUD_DATABASE_URL: opts.databaseUrl,
    PORT: String(API_PORT),
    HOST: '127.0.0.1',
    AUTH_MODE: 'signed-synthetic',
    EDGE_DATA_DIR: process.env.EDGE_DATA_DIR ?? '/tmp/p2091-edge',
    NEXT_PUBLIC_API_BASE_URL: API_BASE,
    PRESENTATION_TTL_MS: process.env.PRESENTATION_TTL_MS ?? '600000',
  });
  const cwd = path.join(opts.repoRoot, 'services/cloud-api');
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd, env, stdio: ['ignore', out, out], detached: false });
  let exited: number | null | undefined;
  child.once('exit', (code) => { exited = code ?? -1; });
  const deadline = Date.now() + (opts.timeoutMs ?? 45000);
  let health: Record<string, unknown> | undefined;
  let lastErr = '';
  while (Date.now() < deadline) {
    if (exited !== undefined) break;
    try {
      const r = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(2000) });
      health = (await r.json()) as Record<string, unknown>;
      break;
    } catch (e) { lastErr = String((e as Error).message); }
    await new Promise((r) => setTimeout(r, 500));
  }
  const tail = () => { try { return fs.readFileSync(opts.logFile, 'utf8').split('\n').slice(-15).join('\n'); } catch { return ''; } };
  const kill = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await new Promise((r) => { const t = setTimeout(() => { child.kill('SIGKILL'); r(null); }, 5000); child.once('exit', () => { clearTimeout(t); r(null); }); });
    }
    for (let i = 0; i < 20 && (await portOpen(API_PORT)); i++) await new Promise((r) => setTimeout(r, 250));
  };
  if (exited !== undefined) { await kill(); throw new Error(`P2-091 SETUP FAILED: cloud-api exited (code ${exited}) before /health answered.\n${tail()}`); }
  if (!health) { await kill(); throw new Error(`P2-091 SETUP FAILED: cloud-api /health not reachable on ${API_BASE} (${lastErr}).\n${tail()}`); }
  const want = opts.expectDriver ?? 'pg';
  if (health.ok !== true || health.persistence !== want) {
    await kill();
    throw new Error(`P2-091 SETUP FAILED: /health persistence=${String(health.persistence)} (want ${want}); refusing to run. body=${JSON.stringify(health)}`);
  }
  // P2-108d: the captured API log goes into evidence; redact token-bearing URLs/fields on capture.
  return { child, logFile: opts.logFile, health, stop: async () => { await kill(); redactPathInPlace(opts.logFile); } };
}
