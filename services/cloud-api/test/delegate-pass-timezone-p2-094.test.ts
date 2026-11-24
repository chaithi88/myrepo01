/**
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

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-3333330940${(gSeq++).toString(16).padStart(2, '0')}`;

/** Fixed-instant windows with exact expected labels (computed by hand, not by the product code). */
const FIXED: Array<{ name: string; tz: string; schoolDate: string; start: string; end: string; label: string }> = [
  {
    name: 'Los Angeles, PDT afternoon (Chicago would say 5:00 PM CT)',
    // KEEP: timezone- and DST-fixed instants (incl. 2027-03-14 spring-forward). Do not derive from SEED_SCHOOL_DATE.
    tz: 'America/Los_Angeles', schoolDate: '2026-10-15',
    start: '2026-10-15T22:00:00.000Z', end: '2026-10-15T22:40:00.000Z',
    label: 'Thu, Oct 15, 2026, 3:00 PM – Thu, Oct 15, 2026, 3:40 PM PT',
  },
  {
    name: 'Honolulu, no DST, UTC date is the next day (Chicago would say 8:00 PM CT)',
    tz: 'Pacific/Honolulu', schoolDate: '2026-10-15',
    start: '2026-10-16T01:00:00.000Z', end: '2026-10-16T01:40:00.000Z',
    label: 'Thu, Oct 15, 2026, 3:00 PM – Thu, Oct 15, 2026, 3:40 PM HST',
  },
  {
    name: 'Honolulu during US standard time (offset unchanged at -10)',
    tz: 'Pacific/Honolulu', schoolDate: '2026-11-02',
    start: '2026-11-03T01:00:00.000Z', end: '2026-11-03T01:40:00.000Z',
    label: 'Mon, Nov 2, 2026, 3:00 PM – Mon, Nov 2, 2026, 3:40 PM HST',
  },
  {
    name: 'Los Angeles, day after DST ends (PST -8; a fixed -7 would say 4:00 PM)',
    tz: 'America/Los_Angeles', schoolDate: '2026-11-02',
    start: '2026-11-02T23:00:00.000Z', end: '2026-11-02T23:40:00.000Z',
    label: 'Mon, Nov 2, 2026, 3:00 PM – Mon, Nov 2, 2026, 3:40 PM PT',
  },
  {
    name: 'Los Angeles, window spans fall-back (1:30 AM PDT then 1:30 AM PST): specific names per end',
    tz: 'America/Los_Angeles', schoolDate: '2026-11-01',
    start: '2026-11-01T08:30:00.000Z', end: '2026-11-01T09:30:00.000Z',
    label: 'Sun, Nov 1, 2026, 1:30 AM PDT – Sun, Nov 1, 2026, 1:30 AM PST',
  },
  {
    name: 'Los Angeles, window spans spring-forward (1:30 AM PST then 3:30 AM PDT)',
    tz: 'America/Los_Angeles', schoolDate: '2027-03-14',
    start: '2027-03-14T09:30:00.000Z', end: '2027-03-14T10:30:00.000Z',
    label: 'Sun, Mar 14, 2027, 1:30 AM PST – Sun, Mar 14, 2027, 3:30 AM PDT',
  },
  {
    name: 'Chicago school unchanged (regression)',
    tz: 'America/Chicago', schoolDate: '2026-10-15',
    start: '2026-10-15T20:00:00.000Z', end: '2026-10-15T20:40:00.000Z',
    label: 'Thu, Oct 15, 2026, 3:00 PM – Thu, Oct 15, 2026, 3:40 PM CT',
  },
];

function assertValidSnapshotTimes(body: Record<string, unknown>, what: string) {
  assert.match(String(body.windowStart), ISO, `${what}.windowStart not ISO: ${String(body.windowStart)}`);
  assert.match(String(body.windowEnd), ISO, `${what}.windowEnd not ISO: ${String(body.windowEnd)}`);
  assert.match(String(body.schoolDate), DATE, `${what}.schoolDate not YYYY-MM-DD: ${String(body.schoolDate)}`);
  assert.match(String(body.generatedAt), ISO, `${what}.generatedAt`);
}

for (const [driverIdx, driver] of drivers.entries()) {
  describe(`P2-094 delegate-pass school timezone (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    // Distinct synthetic client IP per driver + per test keeps the in-process claims limiter out of the way.
    let ipSeq = 1;
    const ip = () => `127.0.${10 + driverIdx}.${ipSeq++}`;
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
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-01-01T00:00:00.000Z' /* KEEP: relationship effective_from, not a session schoolDate */, NULL, NULL)`,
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

    for (const f of FIXED) {
      it(`resolve: windowLabel + timezone in school tz — ${f.name}`, async () => {
        await setTz(IDS.schoolOak, f.tz);
        const { token } = await newDelegationClaim({ schoolId: IDS.schoolOak, studentId: IDS.studentJordan, schoolDate: f.schoolDate, start: f.start, end: f.end });
        const res = await claim('GET', `/v1/claims/${encodeURIComponent(token)}`, ip());
        assert.equal(res.statusCode, 200, res.body);
        const body = res.json() as Record<string, unknown>;
        assert.equal(body.windowLabel, f.label);
        assert.equal(body.windowStart, f.start);
        assert.equal(body.windowEnd, f.end);
        assert.equal(body.schoolDate, f.schoolDate);
        assertValidSnapshotTimes(body, 'resolve');
        assert.equal(body.timezone, f.tz);
      });
    }

    for (const tz of ['America/Los_Angeles', 'Pacific/Honolulu']) {
      it(`all four claim routes (resolve, approve-access, mint, renew) carry timezone ${tz} and a label in that zone`, async () => {
        await setTz(IDS.schoolOak, tz);
        const now = Date.now();
        const start = new Date(now - 30 * 60_000).toISOString();
        const end = new Date(now + 60 * 60_000).toISOString();
        const { token } = await newDelegationClaim({ schoolId: IDS.schoolOak, studentId: IDS.studentJordan, schoolDate: SEED_SCHOOL_DATE, start, end });
        const enc = encodeURIComponent(token);
        const addr = ip();
        // Independent expectation: the zone's own short name and wall-clock hour for the start instant.
        const zoneAbbr = tz === 'Pacific/Honolulu' ? 'HST' : 'PT';
        const startHour = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(start));
        const chicagoHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(start));
        const r1 = await claim('GET', `/v1/claims/${enc}`, addr);
        const r2 = await claim('POST', `/v1/claims/${enc}/approve-access`, addr);
        const r3 = await claim('POST', `/v1/claims/${enc}/presentations`, addr, {});
        const r4 = await claim('POST', `/v1/claims/${enc}/presentations/renew`, addr, { previousOpaque: r3.json()?.presentation?.opaqueToken ?? null });
        for (const [name, r] of [['resolve', r1], ['approve-access', r2], ['mint', r3], ['renew', r4]] as const) {
          assert.equal(r.statusCode, 200, `${name}: ${r.body}`);
          const b = r.json() as Record<string, unknown>;
          assert.equal(b.outcome, 'eligible', `${name} outcome`);
          const label = String(b.windowLabel);
          assert.ok(label.endsWith(` ${zoneAbbr}`), `${name}.windowLabel "${label}" must end with ${zoneAbbr}`);
          assert.ok(!label.endsWith(' CT'), `${name}.windowLabel still Chicago: ${label}`);
          assert.ok(new RegExp(`(^|[^0-9])${startHour.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label), `${name}.windowLabel "${label}" must show ${startHour} (school-local start)`);
          // Whole-time match: "12:03 PM" contains "2:03 PM" as a substring (flake seen at 14:33 CDT).
          assert.ok(!new RegExp(`(^|[^0-9])${chicagoHour.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label) || chicagoHour === startHour, `${name}.windowLabel shows the Chicago hour ${chicagoHour}`);
          assert.equal(b.windowStart, start, `${name}.windowStart`);
          assert.equal(b.windowEnd, end, `${name}.windowEnd`);
          assertValidSnapshotTimes(b, name);
          assert.equal(b.timezone, tz, `${name}.timezone`);
        }
        // Display only: presentation expiry is the server TTL instant (ISO, UTC) and unchanged by timezone.
        for (const r of [r3, r4]) {
          const p = r.json().presentation as { expiresAt: string };
          assert.match(p.expiresAt, ISO);
          assert.ok(Date.parse(p.expiresAt) > now && Date.parse(p.expiresAt) <= Date.now() + 120_000);
        }
        assert.equal(r2.json().presentation, null);
      });
    }

    it('two schools with different zones: each pass uses its own school (Oak Pacific/Honolulu, Pine America/Chicago)', async () => {
      await setTz(IDS.schoolOak, 'Pacific/Honolulu');
      await setTz(IDS.schoolPine, 'America/Chicago');
      const pineStudent = await db.get<{ id: string }>(`SELECT id FROM student WHERE school_id = ? LIMIT 1`, [IDS.schoolPine]);
      assert.ok(pineStudent, 'seeded Pine student');
      const start = '2026-10-15T20:00:00.000Z';
      const end = '2026-10-15T20:40:00.000Z';
      const oak = await newDelegationClaim({ schoolId: IDS.schoolOak, studentId: IDS.studentJordan, schoolDate: '2026-10-15', start, end });
      const pine = await newDelegationClaim({ schoolId: IDS.schoolPine, studentId: String(pineStudent!.id), schoolDate: '2026-10-15', start, end });
      const a = (await claim('GET', `/v1/claims/${encodeURIComponent(oak.token)}`, ip())).json();
      const b = (await claim('GET', `/v1/claims/${encodeURIComponent(pine.token)}`, ip())).json();
      assert.equal(a.windowLabel, 'Thu, Oct 15, 2026, 10:00 AM – Thu, Oct 15, 2026, 10:40 AM HST');
      assert.equal(b.windowLabel, 'Thu, Oct 15, 2026, 3:00 PM – Thu, Oct 15, 2026, 3:40 PM CT');
      assert.equal(a.timezone, 'Pacific/Honolulu');
      assert.equal(b.timezone, 'America/Chicago');
    });

    it('a stored timezone that is not a valid IANA zone: no 500; timezone null; label shown in UTC', async () => {
      await setTz(IDS.schoolOak, 'Not/AZone');
      const { token } = await newDelegationClaim({ schoolId: IDS.schoolOak, studentId: IDS.studentJordan, schoolDate: '2026-10-15', start: '2026-10-15T22:00:00.000Z', end: '2026-10-15T22:40:00.000Z' });
      const res = await claim('GET', `/v1/claims/${encodeURIComponent(token)}`, ip());
      assert.equal(res.statusCode, 200, res.body);
      const body = res.json();
      assert.equal(body.windowLabel, 'Thu, Oct 15, 2026, 10:00 PM – Thu, Oct 15, 2026, 10:40 PM UTC');
      assertValidSnapshotTimes(body, 'bad-tz');
      assert.equal(body.timezone, null);
      await setTz(IDS.schoolOak, 'America/Chicago');
    });
  });
}
