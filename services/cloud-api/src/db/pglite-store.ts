import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { DbClient, DbDriver, DbParam, DbRow, RunResult } from './types.js';
import {
  coerceParamsForPg,
  prepareSqlForPglite,
  qmarkToPgParams,
  rewriteSqliteSqlForPg,
} from './sql-prep.js';
import { TxScope } from './txScope.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../../');
const DEFAULT_DATA_DIR = path.join(REPO_ROOT, 'infra/pglite/data/rideguard_cloud');
const SCHEMA_SQL = path.join(REPO_ROOT, 'database/schema.sql');
const MIGRATION_FILES = [
  path.join(REPO_ROOT, 'database/migrations/0002_w1_006_observation_metadata.sql'),
  path.join(REPO_ROOT, 'database/migrations/0003_p2_002_guardian_invitations.sql'),
  path.join(REPO_ROOT, 'database/migrations/0004_p2_004_release_reservation.sql'),
  path.join(REPO_ROOT, 'database/migrations/0005_p2_010_delegation_claim.sql'),
  path.join(REPO_ROOT, 'database/migrations/0006_p2_014_invitation_accept_token.sql'),
  path.join(REPO_ROOT, 'database/migrations/0007_p2_017_import_jobs.sql'),
  path.join(REPO_ROOT, 'database/migrations/0008_p2_020a_pickup_plan_change.sql'),
  path.join(REPO_ROOT, 'database/migrations/0009_p2_029a_pickup_plan_cancel_reason.sql'),
  path.join(REPO_ROOT, 'database/migrations/0010_p2_030a_staff_classroom_assignment.sql'),
  path.join(REPO_ROOT, 'database/migrations/0011_p2_031b_exceptions_api.sql'),
  path.join(REPO_ROOT, 'database/migrations/0012_p2_039_idempotency_response_status.sql'),
  path.join(REPO_ROOT, 'database/migrations/0013_p2_042_session_close.sql'),
  path.join(REPO_ROOT, 'database/migrations/0014_p2_042d_b1_resolution_proposal.sql'),
  path.join(REPO_ROOT, 'database/migrations/0015_p2_050b_dismissal_hold_detail.sql'),
  path.join(REPO_ROOT, 'database/migrations/0016_p2_059c_visit_party.sql'),
  path.join(REPO_ROOT, 'database/migrations/0017_p2_077_visit_party_source.sql'),
  path.join(REPO_ROOT, 'database/migrations/0018_p2_088_release_reservation_party.sql'),
  path.join(REPO_ROOT, 'database/migrations/0019_p2_123d_session_release_recovery.sql'),
  path.join(REPO_ROOT, 'database/migrations/0020_p2_131_dismissal_other_method.sql'),
];
const COMPAT_SQL = path.join(__dirname, 'pg-compat.sql');

export class PgliteStore implements DbClient {
  readonly driver: DbDriver = 'pglite';
  /** P2-042f: per-call-chain transaction scope + connection lock (single PGlite connection). */
  private readonly scope = new TxScope();

  private constructor(private db: PGlite) {}

  static async open(
    options: {
      dataDir?: string | null;
      memory?: boolean;
      seed?: (db: DbClient) => void | boolean | Promise<void | boolean>;
      reset?: boolean;
      migrate?: boolean;
    } = {},
  ): Promise<PgliteStore> {
    const memory = options.memory === true || options.dataDir === null;
    let dataDir = memory ? undefined : (options.dataDir ?? DEFAULT_DATA_DIR);

    if (!memory && dataDir) {
      if (options.reset && fs.existsSync(dataDir)) {
        fs.rmSync(dataDir, { recursive: true, force: true });
      }
      fs.mkdirSync(dataDir, { recursive: true });
    }

    const db = memory ? await PGlite.create() : await PGlite.create(dataDir!);
    const store = new PgliteStore(db);

    if (options.migrate !== false) {
      await store.applyMigrations();
    }

    if (options.seed) {
      await options.seed(store);
    }

    return store;
  }

  private async applyMigrations(): Promise<void> {
    const schemaRaw = fs.readFileSync(SCHEMA_SQL, 'utf8');
    const schemaPrep = prepareSqlForPglite(schemaRaw, { sourceLabel: 'database/schema.sql' });
    try {
      await this.db.exec(schemaPrep.sql);
    } catch (e) {
      // P2-094: reopening an existing on-disk store. schema.sql is not re-runnable (CREATE TABLE
      // without IF NOT EXISTS); the multi-statement exec is one implicit transaction, so nothing of
      // it applied. Same rule as infra/tcp-postgres/migrate.mjs for schema.sql; the additive
      // migrations below then bring an older store forward.
      const msg = String((e as Error).message || e);
      if (!/already exists/i.test(msg)) throw e;
    }

    for (const migPath of MIGRATION_FILES) {
      if (!fs.existsSync(migPath)) continue;
      const raw = fs.readFileSync(migPath, 'utf8');
      const prep = prepareSqlForPglite(raw, { sourceLabel: path.basename(migPath) });
      const meaningful = prep.sql
        .split('\n')
        .filter((l) => l.trim() && !l.trim().startsWith('--'))
        .join('\n')
        .trim();
      if (!meaningful) continue;
      try {
        await this.db.exec(prep.sql);
      } catch (e) {
        const msg = String((e as Error).message || e);
        if (!/already exists/i.test(msg) && !/duplicate column/i.test(msg)) {
          throw e;
        }
      }
    }

    if (fs.existsSync(COMPAT_SQL)) {
      await this.db.exec(fs.readFileSync(COMPAT_SQL, 'utf8'));
    }
  }

  private prepare(sql: string, params: DbParam[] = []): { text: string; values: unknown[] } {
    const rewritten = rewriteSqliteSqlForPg(sql);
    const text = qmarkToPgParams(rewritten);
    const values = coerceParamsForPg(rewritten, params);
    return { text, values };
  }

  /** Statements outside the current call chain's transaction wait for any open transaction. */
  private guarded<T>(fn: () => Promise<T>): Promise<T> {
    if (this.scope.inTx()) return fn();
    return this.scope.exclusive(fn);
  }

  async exec(sql: string): Promise<void> {
    await this.guarded(async () => {
      await this.db.exec(sql);
    });
  }

  async run(sql: string, params: DbParam[] = []): Promise<RunResult> {
    const { text, values } = this.prepare(sql, params);
    return this.guarded(async () => {
      const res = await this.db.query(text, values);
      return { changes: Number(res.affectedRows ?? 0) };
    });
  }

  async get<T extends object = DbRow>(sql: string, params: DbParam[] = []): Promise<T | undefined> {
    const { text, values } = this.prepare(sql, params);
    return this.guarded(async () => (await this.db.query<T>(text, values)).rows[0]);
  }

  async all<T extends object = DbRow>(sql: string, params: DbParam[] = []): Promise<T[]> {
    const { text, values } = this.prepare(sql, params);
    return this.guarded(async () => (await this.db.query<T>(text, values)).rows);
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    // Nested call from inside this call chain's transaction: join it.
    if (this.scope.inTx()) {
      return fn();
    }
    // Otherwise take the connection for the whole transaction; other call chains wait.
    return this.scope.exclusive(() =>
      this.scope.within({ conn: null }, async () => {
        await this.db.exec('BEGIN');
        try {
          const result = await fn();
          await this.db.exec('COMMIT');
          return result;
        } catch (err) {
          try {
            await this.db.exec('ROLLBACK');
          } catch {
            /* ignore */
          }
          throw err;
        }
      }),
    );
  }

  async close(): Promise<void> {
    await this.guarded(() => this.db.close());
  }
}
