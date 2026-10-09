/**
 * Optional TCP Postgres adapter (pg Pool) behind DbClient.
 * Requires CLOUD_DATABASE_URL=postgresql://... — unavailable on boxes without Docker/psql.
 * Schema apply is left to infra/scripts/postgres-migrate-tcp.sh (not forked here).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { DbClient, DbDriver, DbParam, DbRow, RunResult } from './types.js';
import {
  coerceParamsForPg,
  qmarkToPgParams,
  rewriteSqliteSqlForPg,
} from './sql-prep.js';
import { TxScope } from './txScope.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMPAT_SQL = path.join(__dirname, 'pg-compat.sql');

export class PgStore implements DbClient {
  readonly driver: DbDriver = 'pg';
  /**
   * P2-042f: the open transaction's PoolClient is bound to the call chain that opened it
   * (AsyncLocalStorage), not to the store. Other requests keep using the pool (their own
   * connections, Postgres isolation) instead of running on, or joining, that client.
   */
  private readonly scope = new TxScope<pg.PoolClient>();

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
    return this.scope.frame()?.conn ?? this.pool;
  }

  async exec(sql: string): Promise<void> {
    const r = await this.runner();
    await r.query(sql);
  }

  async run(sql: string, params: DbParam[] = []): Promise<RunResult> {
    const { text, values } = this.prepare(sql, params);
    const r = await this.runner();
    const res = await r.query(text, values);
    return { changes: Number(res.rowCount ?? 0) };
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
    // Nested call from inside this call chain's transaction: join it.
    if (this.scope.inTx()) {
      return fn();
    }
    const client = await this.pool.connect();
    try {
      return await this.scope.within({ conn: client }, async () => {
        await client.query('BEGIN');
        try {
          const result = await fn();
          await client.query('COMMIT');
          return result;
        } catch (err) {
          try {
            await client.query('ROLLBACK');
          } catch {
            /* ignore */
          }
          throw err;
        }
      });
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
