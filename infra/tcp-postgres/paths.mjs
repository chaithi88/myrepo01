#!/usr/bin/env node
/**
 * Paths and connection placeholders for disposable TCP Postgres (embedded-postgres).
 * SEPARATE from infra/pglite (in-process WASM) — do not conflate evidence.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

export const ROOT = path.resolve(__dirname, '../..');
export const INFRA_TCP = __dirname;
export const DATA_ROOT = path.join(INFRA_TCP, 'data');
export const CLUSTER_DATA = path.join(DATA_ROOT, 'cluster');
export const LOG_FILE = path.join(DATA_ROOT, 'postgres.log');
export const STATE_FILE = path.join(DATA_ROOT, '.tcp-pg-state.json');
export const PID_FILE = path.join(CLUSTER_DATA, 'postmaster.pid');

export const PG_USER = process.env.RG_PG_USER || 'rideguard';
export const PG_PASSWORD = process.env.RG_PG_PASSWORD || 'rideguard';
export const PG_PORT = Number(process.env.RG_PG_PORT || process.env.PGPORT || 5432);
export const PG_HOST = process.env.RG_PG_HOST || '127.0.0.1';

export const DB_CLOUD = 'rideguard_cloud';
export const DB_EDGE = 'rideguard_edge';

export const CLOUD_DATABASE_URL =
  process.env.CLOUD_DATABASE_URL ||
  `postgresql://${PG_USER}:${PG_PASSWORD}@${PG_HOST}:${PG_PORT}/${DB_CLOUD}`;
export const EDGE_DATABASE_URL =
  process.env.EDGE_DATABASE_URL ||
  `postgresql://${PG_USER}:${PG_PASSWORD}@${PG_HOST}:${PG_PORT}/${DB_EDGE}`;

export const SCHEMA_SQL = path.join(ROOT, 'database', 'schema.sql');
export const MIGRATIONS_DIR = path.join(ROOT, 'database', 'migrations');

/** Additive migrations after baseline schema.sql (skip 0001 which is \\i ../schema.sql). */
export function listAdditiveMigrations() {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.*\.sql$/i.test(f) && !f.startsWith('0001_'))
    .sort()
    .map((f) => path.join(MIGRATIONS_DIR, f));
}

export function resolveBinDir() {
  // Prefer package-resolved path so npm version bumps keep working.
  try {
    const pkgJson = require.resolve('@embedded-postgres/linux-x64/package.json');
    return path.join(path.dirname(pkgJson), 'native', 'bin');
  } catch {
    return path.join(
      INFRA_TCP,
      'node_modules',
      '@embedded-postgres',
      'linux-x64',
      'native',
      'bin',
    );
  }
}

export function bins() {
  const dir = resolveBinDir();
  return {
    dir,
    initdb: path.join(dir, 'initdb'),
    pg_ctl: path.join(dir, 'pg_ctl'),
    postgres: path.join(dir, 'postgres'),
  };
}

export function wantReset(argv = process.argv) {
  if (argv.includes('--reset')) return true;
  const r = process.env.RESET;
  return r === '1' || r === 'true' || r === 'yes';
}

export function connectionConfig(database) {
  return {
    host: PG_HOST,
    port: PG_PORT,
    user: PG_USER,
    password: PG_PASSWORD,
    database,
  };
}
