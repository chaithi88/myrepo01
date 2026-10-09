import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type { DbClient, DbDriver, DbParam, DbRow, RunResult } from './types.js';
import { applySqliteAdditiveColumns } from './sqlite-additive-columns.js';
import { TxScope } from './txScope.js';

export type { DbClient, DbDriver, DbParam, DbRow, RunResult } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../../');
const DEFAULT_SCHEMA = path.join(REPO_ROOT, 'database/sqlite/schema.sqlite.sql');

export class SqliteDb implements DbClient {
  readonly driver: DbDriver = 'sqljs';
  /** P2-042f: per-call-chain transaction scope + connection lock (single sql.js connection). */
  private readonly scope = new TxScope();

  private constructor(
    private db: Database,
    private filePath: string | null,
  ) {}

  static async open(
    options: {
      filePath?: string | null;
      schemaPath?: string;
      seed?: (db: DbClient) => void | boolean | Promise<void | boolean>;
      reset?: boolean;
    } = {},
  ): Promise<SqliteDb> {
    const SQL = await initSqlJs({
      locateFile: (file) => path.join(REPO_ROOT, 'node_modules/sql.js/dist', file),
    });

    const filePath = options.filePath ?? null;
    let db: Database;

    if (filePath && fs.existsSync(filePath) && !options.reset) {
      const buf = fs.readFileSync(filePath);
      db = new SQL.Database(buf);
    } else {
      db = new SQL.Database();
    }

    const wrapper = new SqliteDb(db, filePath);
    db.run('PRAGMA foreign_keys = ON;');

    // P2-042e: an existing file keeps its old table shapes under CREATE TABLE IF NOT EXISTS.
    // Add missing additive columns first (indexes in the schema may name them), then apply the
    // schema for new tables/indexes. Additive and idempotent; no-op on a new or current file.
    applySqliteAdditiveColumns(db);

    const schemaPath = options.schemaPath ?? DEFAULT_SCHEMA;
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    db.exec(schemaSql);

    if (options.seed) {
      await options.seed(wrapper);
    }

    wrapper.persist();
    return wrapper;
  }

  persist(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const data = this.db.export();
    fs.writeFileSync(this.filePath, Buffer.from(data));
  }

  /** Statements outside the current call chain's transaction wait for any open transaction. */
  private guarded<T>(fn: () => T): Promise<T> {
    if (this.scope.inTx()) return Promise.resolve(fn());
    return this.scope.exclusive(async () => fn());
  }

  async exec(sql: string): Promise<void> {
    await this.guarded(() => {
      this.db.exec(sql);
      if (!this.scope.inTx()) this.persist();
    });
  }

  async run(sql: string, params: DbParam[] = []): Promise<RunResult> {
    return this.guarded(() => {
      this.db.run(sql, params as SqlValue[]);
      // P2-058: read the count before persist() (export) can touch connection state.
      const changes = this.db.getRowsModified();
      if (!this.scope.inTx()) this.persist();
      return { changes };
    });
  }

  async get<T extends object = DbRow>(sql: string, params: DbParam[] = []): Promise<T | undefined> {
    return this.guarded(() => {
      const stmt = this.db.prepare(sql);
      stmt.bind(params as SqlValue[]);
      if (!stmt.step()) {
        stmt.free();
        return undefined;
      }
      const row = stmt.getAsObject() as T;
      stmt.free();
      return row;
    });
  }

  async all<T extends object = DbRow>(sql: string, params: DbParam[] = []): Promise<T[]> {
    return this.guarded(() => {
      const stmt = this.db.prepare(sql);
      stmt.bind(params as SqlValue[]);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      stmt.free();
      return rows;
    });
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    // Nested call from inside this call chain's transaction: join it.
    if (this.scope.inTx()) {
      return fn();
    }
    // Otherwise take the connection for the whole transaction; other call chains wait.
    return this.scope.exclusive(() =>
      this.scope.within({ conn: null }, async () => {
        this.db.run('BEGIN');
        try {
          const result = await fn();
          this.db.run('COMMIT');
          this.persist();
          return result;
        } catch (err) {
          try {
            this.db.run('ROLLBACK');
          } catch {
            /* ignore */
          }
          throw err;
        }
      }),
    );
  }

  async close(): Promise<void> {
    await this.guarded(() => {
      this.persist();
      this.db.close();
    });
  }
}

export type OpenCloudDbOptions = {
  driver?: DbDriver;
  /** sql.js file path; ignored for pglite/pg unless driver=sqljs */
  filePath?: string | null;
  /** PGlite data directory; default infra/pglite/data/rideguard_cloud */
  pgliteDataDir?: string | null;
  /** Use in-memory PGlite (tests). */
  pgliteMemory?: boolean;
  databaseUrl?: string;
  seed?: (db: DbClient) => void | boolean | Promise<void | boolean>;
  reset?: boolean;
  migrate?: boolean;
};

function inferDriver(opts: OpenCloudDbOptions): DbDriver {
  if (opts.driver) return opts.driver;
  const envDriver = process.env.CLOUD_DB_DRIVER?.toLowerCase();
  if (envDriver === 'pglite' || envDriver === 'sqljs' || envDriver === 'pg') {
    return envDriver;
  }
  const url = opts.databaseUrl ?? process.env.CLOUD_DATABASE_URL ?? '';
  if (url.startsWith('postgresql://') || url.startsWith('postgres://')) return 'pg';
  if (url.startsWith('pglite://')) return 'pglite';
  return 'sqljs';
}

/**
 * Open cloud-api persistence.
 * Default driver: sql.js (demo). Set CLOUD_DB_DRIVER=pglite|pg or a postgres URL for PG paths.
 */
export async function openCloudDb(options: OpenCloudDbOptions = {}): Promise<DbClient> {
  const driver = inferDriver(options);
  if (driver === 'sqljs') {
    return SqliteDb.open({
      filePath: options.filePath,
      seed: options.seed,
      reset: options.reset,
    });
  }
  if (driver === 'pglite') {
    const { PgliteStore } = await import('./pglite-store.js');
    return PgliteStore.open({
      dataDir: options.pgliteMemory ? null : options.pgliteDataDir,
      memory: options.pgliteMemory ?? (options.pgliteDataDir === null || options.filePath === null),
      seed: options.seed,
      reset: options.reset,
      migrate: options.migrate ?? true,
    });
  }
  const { PgStore } = await import('./pg-store.js');
  const url = options.databaseUrl ?? process.env.CLOUD_DATABASE_URL;
  if (!url || (!url.startsWith('postgresql://') && !url.startsWith('postgres://'))) {
    throw new Error(
      'CLOUD_DB_DRIVER=pg requires CLOUD_DATABASE_URL=postgresql://... (TCP Postgres). PGlite is in-process only.',
    );
  }
  return PgStore.open({
    connectionString: url,
    seed: options.seed,
    migrate: options.migrate ?? false,
  });
}
