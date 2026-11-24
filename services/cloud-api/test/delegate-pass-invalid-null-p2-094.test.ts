/**
 * TASK-P2-094 (separate commit) — invalid/denied delegate-pass snapshots send null (never "") for
 * schoolDate, windowStart, windowEnd and timezone. Source: Coordinator's decision relayed by
 * Architect (Oct 25), superseding P2-097's "leave emptyInvalidSnapshot as is"; not recorded as a
 * confirmed Chandra decision. Amended contract tip from Architect pending.
 *
 * Original header of the sibling file follows for context:
 * TASK-P2-094 — delegate-pass timezone gap (contract: Architect P2-097 part 1, tip 4d01ad4,
 * DelegatePassSnapshot.timezone; invalid-token null fields per Coordinator's decision via Architect).
 *
 * Before P2-094 `formatWindowLabel` hard-coded America/Chicago + " CT" (claimPresentationService.ts
 * :98-112) whatever the school's configured `school.timezone`. These tests use non-Chicago schools
 * (America/Los_Angeles, Pacific/Honolulu) including US DST edges, on all four claim routes
 * (resolve, approve-access, mint, renew).
 *
 * Drivers: RG_P2094_DRIVERS (default sqljs,pglite; pg = throwaway TCP pg via the QA harness,
 * RG_QA_PG_ADMIN_URL on a loopback non-5432 port). Synthetic data only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { sha256 } from '../src/util/hash.js';
import { contractErrors } from './helpers/contractSchema.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');


let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-3333330941${(gSeq++).toString(16).padStart(2, '0')}`;

for (const [driverIdx, driver] of drivers.entries()) {
  describe(`P2-094 invalid/denied delegate-pass null fields (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    // Distinct synthetic client IP per driver + per test keeps the in-process claims limiter out of the way.
    let ipSeq = 1;
    const ip = () => `127.0.${40 + driverIdx}.${ipSeq++}`;
    const isSqlite = () => db.driver === 'sqljs';
    const claim = (method: 'GET' | 'POST', url: string, remoteAddress: string, payload?: object) =>
      app.inject({ method, url, remoteAddress, ...(payload ? { payload } : {}) });

    async function setTz(schoolId: string, tz: string) {
      await db.run(`UPDATE school SET timezone = ? WHERE id = ?`, [tz, schoolId]);
    }
    async function newGuardian(schoolId: string, studentId: string) {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-094 guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      const perms = ['view_today', 'create_delegation'];
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${isSqlite() ? 'permissions_json' : 'permissions'}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-01-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, schoolId, id, studentId, isSqlite() ? JSON.stringify(perms) : perms],
      );
      return id;
    }
    async function newDelegationClaim(opts: { schoolId: string; studentId: string; schoolDate: string; start: string; end: string; creator?: string }) {
      const creator = opts.creator ?? (await newGuardian(opts.schoolId, opts.studentId));
      const del = randomUUID();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2094 Delegate', '+15555550940', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, opts.schoolId, opts.studentId, opts.schoolDate, opts.start, opts.end, creator],
      );
      const token = `synth-claim-p2094-${randomUUID()}`;
      await db.run(
        `INSERT INTO delegation_claim (id, tenant_id, school_id, delegation_id, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
        [randomUUID(), IDS.tenant, opts.schoolId, del, sha256(token), opts.end],
      );
      return { token, delegationId: del };
    }

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const o = await openTcpPgStore();
        db = o.db;
        dropDb = o.info.dropDatabase;
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    it('invalid-token snapshots (unknown and empty token): schoolDate, windowStart, windowEnd and timezone are null, never ""', async () => {
      for (const t of [`synth-claim-p2094-unknown-${randomUUID()}`, '%20']) {
        for (const [method, url, payload] of [
          ['GET', `/v1/claims/${t}`, undefined],
          ['POST', `/v1/claims/${t}/approve-access`, undefined],
          ['POST', `/v1/claims/${t}/presentations`, {}],
          ['POST', `/v1/claims/${t}/presentations/renew`, {}],
        ] as const) {
          const r = await claim(method, url, ip(), payload);
          assert.equal(r.statusCode, 200, `${method} ${url}: ${r.body}`);
          const b = r.json() as Record<string, unknown>;
          assert.equal(b.outcome, 'invalid');
          for (const k of ['schoolDate', 'windowStart', 'windowEnd', 'timezone']) {
            assert.ok(k in b, `${url} must send ${k}`);
            assert.equal(b[k], null, `${method} ${url} ${k} must be null, got ${JSON.stringify(b[k])}`);
          }
          assert.equal(b.presentation, null);
          assert.equal(contractErrors('DelegatePassSnapshot', b), null, `${method} ${url} vs DelegatePassSnapshot`);
        }
      }
    });

    it('denied snapshot (claim school != grant school): null schoolDate/windows/timezone, no other school leaked', async () => {
      await setTz(IDS.schoolOak, 'Pacific/Honolulu');
      const { token, delegationId } = await newDelegationClaim({ schoolId: IDS.schoolOak, studentId: IDS.studentJordan, schoolDate: schoolDateOffset(1), start: `${schoolDateOffset(1)}T22:00:00.000Z`, end: `${schoolDateOffset(1)}T22:40:00.000Z` });
      await db.run(`UPDATE delegation_claim SET school_id = ? WHERE delegation_id = ?`, [IDS.schoolPine, delegationId]);
      const b = (await claim('GET', `/v1/claims/${encodeURIComponent(token)}`, ip())).json() as Record<string, unknown>;
      assert.equal(b.outcome, 'denied');
      for (const k of ['schoolDate', 'windowStart', 'windowEnd', 'timezone']) assert.equal(b[k], null, `denied ${k}`);
      // Architect R1 (P2-097d @1cb1ea7): the schema allows null on denied (empty strings still rejected).
      assert.equal(contractErrors('DelegatePassSnapshot', b), null, 'denied vs DelegatePassSnapshot');
      assert.notEqual(contractErrors('DelegatePassSnapshot', { ...b, schoolDate: '', windowStart: '', windowEnd: '' }), null, 'denied with "" must be rejected');
      await setTz(IDS.schoolOak, 'America/Chicago');
    });

  });
}
