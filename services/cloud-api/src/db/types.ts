/** Shared persistence surface for sql.js / PGlite / pg adapters (W1-022). */
export type DbDriver = 'sqljs' | 'pglite' | 'pg';

export type DbParam = string | number | boolean | null | Uint8Array | Date | DbParam[];

export type DbRow = Record<string, unknown>;

export interface DbClient {
  readonly driver: DbDriver;

  exec(sql: string): Promise<void>;
  run(sql: string, params?: DbParam[]): Promise<void>;
  get<T extends object = DbRow>(sql: string, params?: DbParam[]): Promise<T | undefined>;
  all<T extends object = DbRow>(sql: string, params?: DbParam[]): Promise<T[]>;
  /** Run multiple statements in one transaction; nested calls join the outer tx. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
