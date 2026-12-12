/**
 * P2-123m Backend follow-up from Security P2-125s6:
 * NF-24c (same-key overlap must replay, not domain 409),
 * NF-29 (different-key unique maps to 409 quickly, never 500),
 * R-RAW-2 (live pin vs emission, including release.commit keys, and mutant-killing shapes).
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg (fail-loud).
 * Synthetic only. No contract, route, role, migration, QA, or Security-test edits.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { buildApp } from '../src/app.js';
import { IDS } from '../src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) {
  throw new Error('P2-123m: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const OAK = IDS.schoolOak;
const ADMIN = IDS.userOakAdmin;
const RCC = IDS.userOakRcc;
const VER = IDS.userOakVerifier;
const J = IDS.studentJordan;
const SESS = IDS.sessionOakEnhanced;
const COMMIT_PIN = [
  'reservationId',
  'partyType',
  'visitPartyId',
  'studentId',
  'visitId',
  'delegationId',
  'route',
  'releaseCommitId',
  'delegationVersion',
] as const;

function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function parseState(v: unknown): Record<string, unknown> | null {
  if (v == null) return null;
  if (typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  try {
    const o = JSON.parse(String(v));
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function codeOf(r: { json: () => { code?: unknown } }): string {
  try {
    return String(r.json().code ?? '');
  } catch {
    return '';
  }
}

function walkSrc(dir: string): string[] {
  const out: string[] = [];
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) out.push(...walkSrc(p));
    else if (/\.(ts|js)$/.test(n)) out.push(p);
  }
  return out;
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-123m s6 follow-up (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateN = 0;

    before(async () => {
      db = await openTestDb(driver);
      assert.equal(db.driver, driver, `opened ${db.driver}, expected ${driver} (no fallback)`);
      if (driver === 'pg') {
        const p = await db.get<{ p: number; d: string }>(`SELECT inet_server_port() AS p, current_database() AS d`);
        assert.ok(p && Number(p.p) !== 5432 && Number(p.p) !== 55480 && !/rideguard_cloud/.test(String(p.d)), 'throwaway pg only');
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    const post = (url: string, actor: string, body: object, key: string) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, OAK, key), payload: body });
    const count = async (sql: string, params: unknown[] = []) =>
      Number((await db.get<{ c: number }>(sql, params as never[]))?.c ?? 0);
    const nextDate = () => {
      dateN += 1;
      return schoolDateOffset(dateN);
    };
    async function openSession(): Promise<string> {
      const date = nextDate();
      const c = await post('/v1/sessions', ADMIN, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 }, randomUUID());
      assert.equal(c.statusCode, 201, c.body);
      const sid = String(c.json().sessionId);
      const st = await post(`/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 }, randomUUID());
      assert.equal(st.statusCode, 200, st.body);
      return sid;
    }
    async function mkGuardian(): Promise<string> {
      const g = randomUUID();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-123m g', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, OAK, g, JSON.stringify(['guardian'])],
      );
      return g;
    }
    const inv = (g: string, key: string, extra: object = {}) =>
      post('/v1/invitations', ADMIN, { guardianUserId: g, studentId: IDS.studentAlice, ...extra }, key);
    const vis = (sid: string, key: string, extra: object = {}) =>
      post('/v1/visits', RCC, { sessionId: sid, laneId: 'L1', studentIds: [IDS.studentAlice], queueImmediately: false, ...extra }, key);
    const timed = async <T extends { statusCode: number }>(f: () => Promise<T>): Promise<T & { ms: number }> => {
      const t0 = Date.now();
      const r = await f();
      return Object.assign(r, { ms: Date.now() - t0 });
    };

    it('NF-24c: same-key same-body invitations overlap replays (0 5xx, 0 domain 409, 1 row)', async () => {
      const rounds = driver === 'pg' ? 24 : 8;
      let fiveXx = 0;
      let domain409 = 0;
      let dups = 0;
      let mismatch = 0;
      for (let i = 0; i < rounds; i++) {
        const g = await mkGuardian();
        const key = randomUUID();
        const before = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id = ?`, [g]);
        const [a, b] = await Promise.all([inv(g, key), inv(g, key)]);
        if (a.statusCode >= 500 || b.statusCode >= 500) fiveXx += 1;
        const codes = [codeOf(a), codeOf(b)];
        if (codes.includes('INVITATION_OPEN')) domain409 += 1;
        const added = (await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id = ?`, [g])) - before;
        if (added !== 1) dups += 1;
        const idOf = (r: typeof a) => String(r.json().invitationId ?? '');
        if (!(a.statusCode === 201 && b.statusCode === 201 && idOf(a) === idOf(b) && idOf(a))) mismatch += 1;
      }
      assert.equal(fiveXx, 0, `invitations 5xx rounds=${fiveXx}/${rounds}`);
      assert.equal(domain409, 0, `invitations domain 409 INVITATION_OPEN rounds=${domain409}/${rounds} (must replay)`);
      assert.equal(dups, 0, `invitations dup-effect rounds=${dups}/${rounds}`);
      assert.equal(mismatch, 0, `invitations not both 201 with same id rounds=${mismatch}/${rounds}`);
      console.error(`P2-123m TALLY ${driver} NF-24c invitations: 5xx=${fiveXx}/${rounds} domain409=${domain409} dups=${dups} mismatch=${mismatch}`);
    });

    it('NF-24c: same-key same-body visits overlap replays (0 5xx, 0 domain 409, 1 row)', async () => {
      const rounds = driver === 'pg' ? 24 : 8;
      let fiveXx = 0;
      let domain409 = 0;
      let dups = 0;
      let mismatch = 0;
      for (let i = 0; i < rounds; i++) {
        const sid = await openSession();
        const key = randomUUID();
        const before = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id = ?`, [sid]);
        const [a, b] = await Promise.all([vis(sid, key), vis(sid, key)]);
        if (a.statusCode >= 500 || b.statusCode >= 500) fiveXx += 1;
        if ([codeOf(a), codeOf(b)].includes('DISMISSAL_EXISTS')) domain409 += 1;
        const added = (await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id = ?`, [sid])) - before;
        if (added !== 1) dups += 1;
        const idOf = (r: typeof a) => String(r.json().visitId ?? r.json().id ?? '');
        if (!(a.statusCode < 500 && b.statusCode < 500 && idOf(a) && idOf(a) === idOf(b) && a.statusCode === 201 && b.statusCode === 201)) {
          mismatch += 1;
        }
      }
      assert.equal(fiveXx, 0, `visits 5xx rounds=${fiveXx}/${rounds}`);
      assert.equal(domain409, 0, `visits domain 409 DISMISSAL_EXISTS rounds=${domain409}/${rounds} (must replay)`);
      assert.equal(dups, 0, `visits dup-effect rounds=${dups}/${rounds}`);
      assert.equal(mismatch, 0, `visits not both 201 with same id rounds=${mismatch}/${rounds}`);
      console.error(`P2-123m TALLY ${driver} NF-24c visits: 5xx=${fiveXx}/${rounds} domain409=${domain409} dups=${dups} mismatch=${mismatch}`);
    });

    it('NF-24c: same-key different-body is 409 IDEMPOTENCY_KEY_REUSE (not INVITATION_OPEN / DISMISSAL_EXISTS), 1 row', async () => {
      const rounds = driver === 'pg' ? 12 : 4;
      let bad = 0;
      const tallies: string[] = [];
      for (let i = 0; i < rounds; i++) {
        const g1 = await mkGuardian();
        const g2 = await mkGuardian();
        const k = randomUUID();
        const [a, b] = await Promise.all([inv(g1, k), inv(g2, k, { note: 'different body' })]);
        const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id IN (?, ?)`, [g1, g2]);
        const codes = [a, b].map((r) => `${r.statusCode}:${codeOf(r) || 'ok'}`);
        const ok =
          [a, b].filter((r) => r.statusCode === 201).length === 1 &&
          [a, b].filter((r) => r.statusCode === 409 && codeOf(r) === 'IDEMPOTENCY_KEY_REUSE').length === 1 &&
          rows === 1;
        if (!ok) {
          bad += 1;
          tallies.push(`inv ${codes.join('+')} rows=${rows}`);
        }
        const sid = await openSession();
        const k2 = randomUUID();
        const [c, d] = await Promise.all([vis(sid, k2), vis(sid, k2, { laneId: 'L2' })]);
        const vrows = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id = ?`, [sid]);
        const vcodes = [c, d].map((r) => `${r.statusCode}:${codeOf(r) || 'ok'}`);
        const vok =
          [c, d].filter((r) => r.statusCode === 201).length === 1 &&
          [c, d].filter((r) => r.statusCode === 409 && codeOf(r) === 'IDEMPOTENCY_KEY_REUSE').length === 1 &&
          vrows === 1;
        if (!vok) {
          bad += 1;
          tallies.push(`vis ${vcodes.join('+')} rows=${vrows}`);
        }
      }
      assert.equal(bad, 0, `same-key different-body bad=${bad}/${rounds * 2}: ${tallies.slice(0, 8).join(' ; ')}`);
      console.error(`P2-123m TALLY ${driver} NF-24c same-key-diff-body: bad=${bad}/${rounds * 2} (inv+vis)`);
    });

    it('NF-29: different-key conflicts are 409 INVITATION_OPEN / DISMISSAL_EXISTS quickly, 0 5xx, 1 row', async () => {
      const rounds = driver === 'pg' ? 48 : 8;
      let fiveXx = 0;
      let masked = 0;
      let dups = 0;
      let wrongCode = 0;
      const loserMs: number[] = [];
      for (let i = 0; i < rounds; i++) {
        const g = await mkGuardian();
        const [a, b] = await Promise.all([timed(() => inv(g, randomUUID())), timed(() => inv(g, randomUUID()))]);
        const rows = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id = ?`, [g]);
        if (a.statusCode >= 500 || b.statusCode >= 500) {
          fiveXx += 1;
          for (const r of [a, b]) if (r.statusCode >= 500) loserMs.push(r.ms);
        }
        if (a.statusCode < 300 && b.statusCode < 300) masked += 1;
        if (rows !== 1) dups += 1;
        const loser = a.statusCode === 201 ? b : b.statusCode === 201 ? a : null;
        if (loser && loser.statusCode < 500) {
          loserMs.push(loser.ms);
          if (!(loser.statusCode === 409 && codeOf(loser) === 'INVITATION_OPEN')) wrongCode += 1;
        }
        const sid = await openSession();
        const [c, d] = await Promise.all([timed(() => vis(sid, randomUUID())), timed(() => vis(sid, randomUUID()))]);
        const vrows = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id = ? AND visit_id IS NOT NULL`, [sid]);
        if (c.statusCode >= 500 || d.statusCode >= 500) {
          fiveXx += 1;
          for (const r of [c, d]) if (r.statusCode >= 500) loserMs.push(r.ms);
        }
        if (c.statusCode < 300 && d.statusCode < 300) masked += 1;
        if (vrows !== 1) dups += 1;
        const vloser = c.statusCode === 201 ? d : d.statusCode === 201 ? c : null;
        if (vloser && vloser.statusCode < 500) {
          loserMs.push(vloser.ms);
          if (!(vloser.statusCode === 409 && codeOf(vloser) === 'DISMISSAL_EXISTS')) wrongCode += 1;
        }
      }
      const maxMs = loserMs.length ? Math.max(...loserMs) : 0;
      const p95 = loserMs.length ? [...loserMs].sort((x, y) => x - y)[Math.min(loserMs.length - 1, Math.floor(loserMs.length * 0.95))] : 0;
      assert.equal(fiveXx, 0, `different-key 5xx rounds=${fiveXx}/${rounds * 2} loserMs=${loserMs.slice(0, 8).join(',')}`);
      assert.equal(masked, 0, `different-key masked both-2xx rounds=${masked}`);
      assert.equal(dups, 0, `different-key dup-effect rounds=${dups}`);
      assert.equal(wrongCode, 0, `different-key wrong 409 code rounds=${wrongCode}`);
      // Security observed ~785–799 ms polls before the mapping fix; different-key must not stall.
      if (driver === 'pg') {
        assert.ok(maxMs < 400, `NF-29 pg loser max ${maxMs}ms p95 ${p95}ms (must be well under ~800ms poll)`);
      }
      const sorted = [...loserMs].sort((x, y) => x - y);
      const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      console.error(`P2-123m TALLY ${driver} NF-29 different-key: 5xx=${fiveXx}/${rounds * 2} masked=${masked} dups=${dups} wrongCode=${wrongCode} nLosers=${loserMs.length} maxMs=${maxMs} p95=${p95} medMs=${med} minMs=${sorted.length ? sorted[0] : 0}`);
    });

    it('R-RAW-2: pin map, live emission, static routing, and denylist shapes (RA/RC/RD/RG/RH/RI)', async () => {
      const rawDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
      let mod: {
        CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS: readonly string[];
        insertRawAuditEvent: (db: DbClient, input: Record<string, unknown>) => Promise<void>;
        insertRawOutboxEvent: (db: DbClient, input: Record<string, unknown>) => Promise<void>;
        RAW_AUDIT_EMITTER_ALLOWED_KEYS: Record<string, readonly string[]>;
        assertNoCoreForbiddenAuditPayload: (v: unknown) => void;
        ForbiddenCoreAuditPayloadError: new (key: string) => Error & { key: string };
      };
      mod = (await import('../src/util/rawAudit.js')) as typeof mod;

      const commitPin = mod.RAW_AUDIT_EMITTER_ALLOWED_KEYS['release.commit.after_state'];
      assert.ok(commitPin, 'R-RAW-2 must pin release.commit.after_state');
      for (const k of ['releaseCommitId', 'delegationVersion'] as const) {
        assert.ok(commitPin.includes(k), `release.commit.after_state pin must include ${k} (have ${JSON.stringify(commitPin)})`);
      }
      for (const k of COMMIT_PIN) {
        assert.ok(commitPin.includes(k), `release.commit.after_state missing ${k}`);
      }

      const writers: string[] = [];
      for (const f of walkSrc(rawDir)) {
        const t = fs.readFileSync(f, 'utf8');
        const rel = path.relative(rawDir, f);
        for (const m of t.matchAll(/INSERT\s+INTO\s+["`]?(audit_event|outbox_event)\b/gi)) {
          writers.push(`${rel}:${t.slice(0, m.index ?? 0).split('\n').length}:${m[1]}`);
        }
      }
      const unguarded = writers.filter((w) => !/^util\/(rawAudit|auditEvent)\.ts:/.test(w));
      assert.equal(unguarded.length, 0, `unguarded raw writers: ${unguarded.join(' ')}`);

      const secret = 'secret-should-not-echo@synthetic.invalid';
      const beforeAudit = await count(`SELECT COUNT(*) AS c FROM audit_event`);
      const beforeOut = await count(`SELECT COUNT(*) AS c FROM outbox_event`);
      const reject = async (label: string, fn: () => Promise<void>) => {
        let threw: Error | null = null;
        try {
          await fn();
        } catch (err) {
          threw = err as Error;
        }
        assert.ok(threw, `${label} must be rejected`);
        assert.equal(threw.name, 'ForbiddenCoreAuditPayloadError', `${label} name=${threw.name} msg=${threw.message}`);
        assert.equal(/secret-should-not-echo|synthetic\.invalid/i.test(String(threw)), false, `${label} echoed a secret: ${String(threw)}`);
      };
      const base = {
        tenantId: IDS.tenant,
        schoolId: OAK,
        actorId: ADMIN,
        action: 'create_session',
        entityType: 'dismissal_session',
        entityId: randomUUID(),
        stateVersion: 1,
      };
      // RC: recursion through nested objects/arrays
      await reject('nested email (RC)', () =>
        mod.insertRawAuditEvent(db, { ...base, afterState: { wrap: { list: [{ email: secret }] } } }),
      );
      // RG: normalized / UPPER spelling
      await reject('UPPER EMAIL (RG)', () => mod.insertRawAuditEvent(db, { ...base, afterState: { EMAIL: secret } }));
      await reject('snake e_mail (RG)', () => mod.insertRawAuditEvent(db, { ...base, afterState: { e_mail: secret } }));
      // RH: outbox payload
      await reject('outbox nested email (RH)', () =>
        mod.insertRawOutboxEvent(db, {
          eventId: randomUUID(),
          tenantId: IDS.tenant,
          schoolId: OAK,
          sessionId: null,
          aggregateId: randomUUID(),
          aggregateVersion: 1,
          eventType: 's6.probe',
          payload: { ok: true, nested: { email: secret } },
        }),
      );
      // RI: JSON-string state walk
      await reject('json-string email (RI)', () =>
        mod.insertRawAuditEvent(db, { ...base, beforeState: JSON.stringify({ wrap: [{ email: secret }] }) }),
      );
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event`), beforeAudit, 'rejected audit wrote rows');
      assert.equal(await count(`SELECT COUNT(*) AS c FROM outbox_event`), beforeOut, 'rejected outbox wrote rows');

      // Live emission vs pin (RA: extra after_state key; also release.commit unpinned keys)
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM student_dismissal WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM driver_verification WHERE visit_id IN (SELECT id FROM vehicle_visit WHERE session_id = ?)`, [SESS]);
      const visit = randomUUID();
      const dis = randomUUID();
      const g = randomUUID();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-123m party', ?)`, [g, `${g}@synthetic.invalid`]);
      const col = driver === 'sqljs' ? 'permissions_json' : 'permissions';
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${col}, effective_from)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-01-01T00:00:00.000Z')`,
        [randomUUID(), IDS.tenant, OAK, g, J, driver === 'sqljs' ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
      );
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'L1', 'queued', 1)`,
        [visit, IDS.tenant, OAK, SESS],
      );
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, J]);
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [dis, IDS.tenant, OAK, SESS, J, visit],
      );
      const arrival = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g }, randomUUID());
      assert.equal(arrival.statusCode, 200, arrival.body);
      const reserve = await post(
        `/v1/visits/${visit}/students/${J}/reserve-release`,
        RCC,
        { sessionId: SESS, edgeEpoch: 1 },
        randomUUID(),
      );
      assert.equal(reserve.statusCode, 200, reserve.body);
      const commit = await post(`/v1/release-reservations/${reserve.json().reservationId}/commit-consumption`, RCC, {}, randomUUID());
      assert.equal(commit.statusCode, 200, commit.body);
      const ver = await post(
        `/v1/visits/${visit}/driver-verifications`,
        VER,
        { driverPersonId: g, approvedMethod: 'staff_visual_id_check' },
        randomUUID(),
      );
      assert.equal(ver.statusCode, 201, ver.body);
      const ho = await post(
        `/v1/dismissals/${dis}/handoff`,
        RCC,
        { expectedVersion: 1, visitId: visit, verificationId: ver.json().verificationId },
        randomUUID(),
      );
      assert.equal(ho.statusCode, 200, ho.body);
      const rtc = await post(
        `/v1/dismissals/${dis}/return-to-class`,
        RCC,
        { expectedVersion: 2, reason: 'Synthetic return to classroom', responsibleStaffId: IDS.userOakTeacher },
        randomUUID(),
      );
      assert.equal(rtc.statusCode, 200, rtc.body);

      const rows = await db.all<{ action: string; before_state: unknown; after_state: unknown }>(
        `SELECT action, before_state, after_state FROM audit_event`,
      );
      const extras: string[] = [];
      for (const r of rows) {
        for (const [col, v] of [
          ['before_state', r.before_state],
          ['after_state', r.after_state],
        ] as const) {
          const o = parseState(v);
          if (!o) continue;
          const pin = mod.RAW_AUDIT_EMITTER_ALLOWED_KEYS[`${r.action}.${col}`];
          if (!pin) continue;
          const extra = Object.keys(o).filter((k) => !pin.includes(k));
          if (extra.length) extras.push(`${r.action}.${col}: ${extra.join(',')}`);
        }
      }
      assert.equal(extras.length, 0, `live emission drift vs pin: ${extras.join(' ; ')}`);
    });
  });
}
