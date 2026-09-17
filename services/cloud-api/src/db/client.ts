import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../../');
const DEFAULT_SCHEMA = path.join(REPO_ROOT, 'database/sqlite/schema.sqlite.sql');

export type DbRow = Record<string, unknown>;

export class SqliteDb {
  private inTx = false;

  private constructor(
    private db: Database,
    private filePath: string | null,
  ) {}

  static async open(options: {
    filePath?: string | null;
    schemaPath?: string;
    seed?: (db: SqliteDb) => void;
    reset?: boolean;
  } = {}): Promise<SqliteDb> {
    const SQL = await initSqlJs({
      locateFile: (file) =>
        path.join(REPO_ROOT, 'node_modules/sql.js/dist', file),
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

    const schemaPath = options.schemaPath ?? DEFAULT_SCHEMA;
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    db.exec(schemaSql);

    if (options.seed) {
      options.seed(wrapper);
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

  exec(sql: string): void {
    this.db.exec(sql);
    if (!this.inTx) this.persist();
  }

  run(sql: string, params: SqlValue[] = []): void {
    this.db.run(sql, params);
    if (!this.inTx) this.persist();
  }

  get<T extends object = DbRow>(sql: string, params: SqlValue[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    if (!stmt.step()) {
      stmt.free();
      return undefined;
    }
    const row = stmt.getAsObject() as T;
    stmt.free();
    return row;
  }

  all<T extends object = DbRow>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  /** Run multiple statements without intermediate disk writes; persist once. */
  transaction(fn: () => void): void {
    if (this.inTx) {
      fn();
      return;
    }
    this.inTx = true;
    this.db.run('BEGIN');
    try {
      fn();
      this.db.run('COMMIT');
      this.inTx = false;
      this.persist();
    } catch (err) {
      try {
        this.db.run('ROLLBACK');
      } catch {
        /* ignore */
      }
      this.inTx = false;
      throw err;
    }
  }

  close(): void {
    this.persist();
    this.db.close();
  }
}
