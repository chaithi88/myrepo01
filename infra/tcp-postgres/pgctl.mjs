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

/**
 * P2-071: standard PostgreSQL cluster subdirectories that are EMPTY in a healthy
 * idle cluster. Box/VM snapshot-restore (and git/tar tooling that skips empty
 * dirs) drops them, after which postgres refuses to start. Recreating an empty
 * directory that is missing never touches data. pg_wal itself is NOT in this
 * list: if it is gone, WAL is lost and we refuse rather than mask it.
 */
export const EMPTY_CLUSTER_DIRS = [
  'pg_commit_ts',
  'pg_dynshmem',
  'pg_logical',
  'pg_logical/mappings',
  'pg_logical/snapshots',
  'pg_multixact/members',
  'pg_multixact/offsets',
  'pg_notify',
  'pg_replslot',
  'pg_serial',
  'pg_snapshots',
  'pg_stat',
  'pg_stat_tmp',
  'pg_subtrans',
  'pg_tblspc',
  'pg_twophase',
  'pg_wal/archive_status',
  'pg_wal/summaries',
  'pg_xact',
];

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function pidIsOurPostmaster(pid) {
  try {
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
    return cmd.some((a) => /postgres$/.test(a)) && cmd.includes(CLUSTER_DATA);
  } catch {
    // No /proc (non-Linux) — be conservative: treat a live pid as ours.
    return pidAlive(pid);
  }
}

/**
 * Repair a STOPPED, already-initialised cluster after a snapshot restore.
 * Only call when statusCluster() says not running. Never deletes data:
 *  - refuses if PG_VERSION / global/pg_control / pg_wal are missing (real damage);
 *  - recreates missing empty standard dirs;
 *  - chmod 0700 the data dir (postgres rejects looser modes);
 *  - removes postmaster.pid only if its pid is dead or is not a postgres for
 *    this data dir (a restored snapshot carries the old box's pid).
 */
export function repairStoppedCluster() {
  const actions = [];
  if (!fs.existsSync(path.join(CLUSTER_DATA, 'PG_VERSION'))) return { actions, initialised: false };
  for (const must of ['global/pg_control', 'pg_wal', 'base']) {
    if (!fs.existsSync(path.join(CLUSTER_DATA, must))) {
      throw new Error(
        `[pgctl] cluster is damaged: ${must} missing in ${CLUSTER_DATA}. ` +
          'Refusing to auto-repair (would mask data loss). Restore from backup; see infra/LOCAL_DEMO.md.',
      );
    }
  }
  for (const d of EMPTY_CLUSTER_DIRS) {
    const p = path.join(CLUSTER_DATA, d);
    if (!fs.existsSync(p)) {
      fs.mkdirSync(p, { recursive: true, mode: 0o700 });
      actions.push(`created empty dir ${d}`);
    }
  }
  const mode = fs.statSync(CLUSTER_DATA).mode & 0o777;
  if (mode !== 0o700 && mode !== 0o750) {
    fs.chmodSync(CLUSTER_DATA, 0o700);
    actions.push(`chmod 0700 data dir (was ${mode.toString(8)})`);
  }
  const pidFile = path.join(CLUSTER_DATA, 'postmaster.pid');
  if (fs.existsSync(pidFile)) {
    const pid = Number(fs.readFileSync(pidFile, 'utf8').split('\n')[0]);
    if (Number.isInteger(pid) && pid > 0 && pidAlive(pid) && pidIsOurPostmaster(pid)) {
      throw new Error(
        `[pgctl] postmaster.pid names live postgres pid ${pid} for this data dir; refusing to start a second one.`,
      );
    }
    fs.renameSync(pidFile, `${pidFile}.stale-${Date.now()}`);
    actions.push(`moved aside stale postmaster.pid (pid ${pid} not a live postmaster for this cluster)`);
  }
  return { actions, initialised: true };
}
