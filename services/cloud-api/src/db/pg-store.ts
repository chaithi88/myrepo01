/**
 * Optional TCP Postgres adapter (pg Pool) behind DbClient.
 * Requires CLOUD_DATABASE_URL=postgresql://... — unavailable on boxes without Docker/psql.
 * Schema apply is left to infra/scripts/postgres-migrate-tcp.sh (not forked here).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { DbClient, DbDriver, DbParam, DbRow } from './types.js';
import {
  coerceParamsForPg,
  qmarkToPgParams,
  rewriteSqliteSqlForPg,
} from './sql-prep.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMPAT_SQL = path.join(__dirname, 'pg-compat.sql');

export class PgStore implements DbClient {
  readonly driver: DbDriver = 'pg';
  private inTx = false;
  private client: pg.PoolClient | null = null;

  private constructor(private pool: pg.Pool) {}

  static async open(options: {
    connectionString: string;
    seed?: (db: DbClient) => void | boolean | Promise<void | boolean>;
    migrate?: boolean;
  }): Promise<PgStore> {
    const pool = new pg.Pool({ connectionString: options.connectionString });
    // Probe connectivity early so failures are loud.
    const probe = await pool.connect();
    probe.release();
    const store = new PgStore(pool);

    if (options.migrate && fs.existsSync(COMPAT_SQL)) {
      // Light compat only — full schema via DevOps TCP migrate scripts.
      await store.exec(fs.readFileSync(COMPAT_SQL, 'utf8'));
    }

    if (options.seed) {
      await options.seed(store);
    }
    return store;
  }

  private prepare(sql: string, params: DbParam[] = []): { text: string; values: unknown[] } {
    const rewritten = rewriteSqliteSqlForPg(sql);
    const text = qmarkToPgParams(rewritten);
    const values = coerceParamsForPg(rewritten, params);
    return { text, values };
  }

  private async runner(): Promise<pg.Pool | pg.PoolClient> {
    return this.client ?? this.pool;
  }

  async exec(sql: string): Promise<void> {
    const r = await this.runner();
    await r.query(sql);
  }

  async run(sql: string, params: DbParam[] = []): Promise<void> {
    const { text, values } = this.prepare(sql, params);
    const r = await this.runner();
    await r.query(text, values);
  }

  async get<T extends object = DbRow>(sql: string, params: DbParam[] = []): Promise<T | undefined> {
    const { text, values } = this.prepare(sql, params);
    const r = await this.runner();
    const res = await r.query<T>(text, values);
    return res.rows[0];
  }

  async all<T extends object = DbRow>(sql: string, params: DbParam[] = []): Promise<T[]> {
    const { text, values } = this.prepare(sql, params);
    const r = await this.runner();
    const res = await r.query<T>(text, values);
    return res.rows;
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inTx && this.client) {
      return fn();
    }
    const client = await this.pool.connect();
    this.client = client;
    this.inTx = true;
    try {
      await client.query('BEGIN');
      const result = await fn();
      await client.query('COMMIT');
      this.inTx = false;
      this.client = null;
      client.release();
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* ignore */
      }
      this.inTx = false;
      this.client = null;
      client.release();
      throw err;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
