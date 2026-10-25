/**
 * TASK-P2-091 (QA-owned): start/stop the REAL Teacher web (apps/teacher-web, `next dev`) on the QA port plan
 * (localhost:3185) pointed at the QA cloud-api via an EXPLICIT NEXT_PUBLIC_API_BASE_URL. Fail loud: refuses
 * demo ports / demo API URLs / an occupied port; throws if the app does not serve within the timeout.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DEMO_PORTS, portOpen } from './stack.ts';

export const TEACHER_PORT = Number(process.env.P2091_TEACHER_PORT ?? 3185);
export const TEACHER_BASE = `http://localhost:${TEACHER_PORT}`;
export interface WebHandle { child: ChildProcess; stop: () => Promise<void> }

export async function startTeacherWeb(opts: { repoRoot: string; apiBase: string; logFile: string; timeoutMs?: number }): Promise<WebHandle> {
  if (DEMO_PORTS.includes(TEACHER_PORT)) throw new Error(`P2-091 BROWSER SETUP FAILED: teacher port ${TEACHER_PORT} is a demo port`);
  const api = new URL(opts.apiBase);
  if (!api.port || DEMO_PORTS.includes(Number(api.port))) throw new Error(`P2-091 BROWSER SETUP FAILED: NEXT_PUBLIC_API_BASE_URL ${opts.apiBase} refused (demo/implicit port)`);
  if (await portOpen(TEACHER_PORT) || await portOpen(TEACHER_PORT, '::1')) throw new Error(`P2-091 BROWSER SETUP FAILED: port ${TEACHER_PORT} already in use`);
  fs.mkdirSync(path.dirname(opts.logFile), { recursive: true });
  const out = fs.openSync(opts.logFile, 'a');
  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_PUBLIC_API_BASE_URL: opts.apiBase, NEXT_TELEMETRY_DISABLED: '1', PORT: String(TEACHER_PORT) };
  delete env.RG_QA_PG_ADMIN_URL; delete env.CLOUD_DATABASE_URL;
  const cwd = path.join(opts.repoRoot, 'apps/teacher-web');
  const child = spawn('npx', ['next', 'dev', '-H', 'localhost', '-p', String(TEACHER_PORT)], { cwd, env, stdio: ['ignore', out, out], detached: true });
  let exited: number | null | undefined; child.once('exit', (c) => { exited = c ?? -1; });
  const stop = async () => {
    try { process.kill(-child.pid!, 'SIGTERM'); } catch { /* gone */ }
    for (let i = 0; i < 40 && (await portOpen(TEACHER_PORT, '127.0.0.1') || await portOpen(TEACHER_PORT, '::1')); i++) await new Promise((r) => setTimeout(r, 250));
    try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* gone */ }
  };
  const deadline = Date.now() + (opts.timeoutMs ?? 120000); let last = '';
  while (Date.now() < deadline) {
    if (exited !== undefined) break;
    try { const r = await fetch(`${TEACHER_BASE}/`, { signal: AbortSignal.timeout(60000) }); if (r.status === 200) return { child, stop }; last = `status ${r.status}`; }
    catch (e) { last = String((e as Error).message); }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await stop();
  const tail = (() => { try { return fs.readFileSync(opts.logFile, 'utf8').split('\n').slice(-15).join('\n'); } catch { return ''; } })();
  throw new Error(`P2-091 BROWSER SETUP FAILED: teacher-web did not serve on ${TEACHER_BASE} (${exited !== undefined ? `exited ${exited}` : last}).\n${tail}`);
}
