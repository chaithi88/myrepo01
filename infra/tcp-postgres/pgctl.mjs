#!/usr/bin/env node
/**
 * Thin wrappers around embedded-postgres binaries (initdb / pg_ctl).
 * pg_ctl starts a detached postmaster so Node can exit without killing PG
 * (embedded-postgres' AsyncExitHook would otherwise stop the cluster).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { bins, CLUSTER_DATA, LOG_FILE, PG_PORT, PG_USER, PG_PASSWORD } from './paths.mjs';

function run(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, LC_MESSAGES: 'C', ...opts.env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
      if (opts.echo) process.stdout.write(d);
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
      if (opts.echo) process.stderr.write(d);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else
        reject(
          new Error(
            `${path.basename(bin)} failed (code=${code}): ${stderr || stdout}`.trim(),
          ),
        );
    });
  });
}

export async function initCluster({ force = false } = {}) {
  const { initdb } = bins();
  if (!fs.existsSync(initdb)) throw new Error(`initdb missing at ${initdb}`);
  fs.mkdirSync(path.dirname(CLUSTER_DATA), { recursive: true });
  if (fs.existsSync(path.join(CLUSTER_DATA, 'PG_VERSION'))) {
    if (!force) {
      console.log(`[pgctl] cluster already initialised: ${CLUSTER_DATA}`);
      return { created: false };
    }
    fs.rmSync(CLUSTER_DATA, { recursive: true, force: true });
  }
  fs.mkdirSync(CLUSTER_DATA, { recursive: true });

  const pwFile = path.join(
    os.tmpdir(),
    `rg-pg-pw-${crypto.randomBytes(6).toString('hex')}`,
  );
  fs.writeFileSync(pwFile, PG_PASSWORD + '\n', { mode: 0o600 });
  try {
    await run(
      initdb,
      [
        `--pgdata=${CLUSTER_DATA}`,
        '--auth=scram-sha-256',
        `--username=${PG_USER}`,
        `--pwfile=${pwFile}`,
        '--lc-messages=C',
        '--encoding=UTF8',
      ],
      { echo: true },
    );
  } finally {
    try {
      fs.unlinkSync(pwFile);
    } catch {
      /* ignore */
    }
  }
  return { created: true };
}

export async function startCluster() {
  const { pg_ctl } = bins();
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  // -w waits until ready; -o passes postgres flags (listen port)
  await run(
    pg_ctl,
    [
      '-D',
      CLUSTER_DATA,
      '-l',
      LOG_FILE,
      '-o',
      `-p ${PG_PORT} -h ${process.env.RG_PG_LISTEN || '127.0.0.1'}`,
      '-w',
      'start',
    ],
    { echo: true },
  );
}

export async function stopCluster({ mode = 'fast' } = {}) {
  const { pg_ctl } = bins();
  if (!fs.existsSync(path.join(CLUSTER_DATA, 'postmaster.pid'))) {
    console.log('[pgctl] no postmaster.pid — already stopped');
    return { stopped: false };
  }
  try {
    await run(pg_ctl, ['-D', CLUSTER_DATA, '-m', mode, '-w', 'stop'], { echo: true });
    return { stopped: true };
  } catch (e) {
    // If pid stale, report and continue
    console.error('[pgctl] stop error:', e.message);
    throw e;
  }
}

export async function statusCluster() {
  const { pg_ctl } = bins();
  try {
    const r = await run(pg_ctl, ['-D', CLUSTER_DATA, 'status']);
    return { running: true, detail: r.stdout.trim() || r.stderr.trim() };
  } catch (e) {
    return { running: false, detail: e.message };
  }
}
