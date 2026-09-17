import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '../..');
export const INFRA_PGLITE = __dirname;
export const DATA_ROOT = path.join(INFRA_PGLITE, 'data');
export const CLOUD_DATA = path.join(DATA_ROOT, 'rideguard_cloud');
export const EDGE_DATA = path.join(DATA_ROOT, 'rideguard_edge');
export const SCHEMA_SQL = path.join(ROOT, 'database', 'schema.sql');
export const MIGRATIONS_DIR = path.join(ROOT, 'database', 'migrations');
export const MIGRATION_FILES = [
  // 0001 is \i ../schema.sql — apply schema.sql directly instead
  path.join(MIGRATIONS_DIR, '0002_w1_006_observation_metadata.sql'),
];

/** Documented local placeholders (not TCP URLs — PGlite is in-process). */
export const PLACEHOLDER_URLS = {
  CLOUD_DATABASE_URL: 'pglite://rideguard_cloud',
  EDGE_DATABASE_URL: 'pglite://rideguard_edge',
  /** Matching .env.example TCP form for when real Postgres/GHA services are used */
  CLOUD_DATABASE_URL_TCP: 'postgresql://rideguard:rideguard@localhost:5432/rideguard_cloud',
  EDGE_DATABASE_URL_TCP: 'postgresql://rideguard:rideguard@localhost:5432/rideguard_edge',
};
