/**
 * TASK-P2-091 (QA-owned): Playwright Chrome launch options.
 * Headless is the default. Headed mode is opt-in via RG_QA_HEADED=1 and requires a
 * live DISPLAY (process.env.DISPLAY or P2091_DISPLAY) whose X socket exists and,
 * when xdpyinfo is available, answers. There is no hardcoded :12.
 */
import fs from 'node:fs';
import { execSync } from 'node:child_process';

export interface BrowserLaunchPlan {
  headless: boolean;
  display: string | null;
  /** Environment passed to Playwright; DISPLAY is omitted in headless so a stale shell DISPLAY cannot break the run. */
  env: NodeJS.ProcessEnv;
}

function displaySocketPath(display: string): string | null {
  const m = display.match(/(?:^|:|\/)(\d+)(?:\.\d+)?$/);
  if (!m) return null;
  return `/tmp/.X11-unix/X${m[1]}`;
}

export function displayIsLive(display: string): { ok: boolean; reason?: string } {
  const sock = displaySocketPath(display);
  if (!sock) return { ok: false, reason: `cannot parse display '${display}'` };
  if (!fs.existsSync(sock)) return { ok: false, reason: `no X socket at ${sock}` };
  try {
    execSync('command -v xdpyinfo', { stdio: 'ignore' });
  } catch {
    return { ok: true }; // socket exists; xdpyinfo not installed
  }
  try {
    execSync(`xdpyinfo -display ${display}`, { stdio: 'ignore', timeout: 3000 });
    return { ok: true };
  } catch {
    return { ok: false, reason: `xdpyinfo failed for ${display}` };
  }
}

function envWithoutDisplay(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.DISPLAY;
  return env;
}

/** Resolve launch options. Throws P2-091 BROWSER SETUP FAILED on headed misconfiguration. */
export function resolveBrowserLaunch(): BrowserLaunchPlan {
  const headed = process.env.RG_QA_HEADED === '1';
  if (!headed) {
    return { headless: true, display: null, env: envWithoutDisplay() };
  }
  const display = (process.env.P2091_DISPLAY || process.env.DISPLAY || '').trim();
  if (!display) {
    throw new Error(
      'P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 requires DISPLAY or P2091_DISPLAY to be set and a live X server (no hardcoded :12)',
    );
  }
  const live = displayIsLive(display);
  if (!live.ok) {
    throw new Error(
      `P2-091 BROWSER SETUP FAILED: RG_QA_HEADED=1 but display ${display} is not live (${live.reason})`,
    );
  }
  return { headless: false, display, env: { ...process.env, DISPLAY: display } };
}
