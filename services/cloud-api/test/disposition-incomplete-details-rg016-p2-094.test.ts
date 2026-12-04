/**
 * TASK-P2-094 — RG-016 PRD-009.2 "RCC must identify who remains".
 * Contract: task/P2-097-architect-completion @3e45faa, components.schemas.DispositionIncompleteError and
 * packages/contracts/fixtures/responses/close-session.disposition-incomplete.*.json.
 * Close 409 DISPOSITION_INCOMPLETE = ErrorBody + details { remainingCount, remainingStudents[] } (closed),
 * complete list, displayName (case-insensitive) then studentId, names only, generic message,
 * HELD_STAFF_REQUIRED only after completeness, nothing written on refusal, close roles unchanged.
 * Drivers: RG_P2094_DRIVERS (default sqljs,pglite; add pg for the QA TCP harness). Synthetic data only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { reuseOrInsertDismissal, terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');

// ---- contract (OpenAPI + fixtures) via the same ajv 2020 setup as packages/contracts ----
const contractsDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'packages', 'contracts');
const req = createRequire(join(contractsDir, 'package.json'));
const Ajv2020 = req('ajv/dist/2020');
const addFormats = req('ajv-formats');
const yaml = req('js-yaml');
function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) if (k !== 'nullable') out[k] = toJsonSchema(v);
  return (node as { nullable?: boolean }).nullable === true ? { anyOf: [out, { type: 'null' }] } : out;
}
const doc = yaml.load(readFileSync(join(contractsDir, 'openapi', 'openapi.yaml'), 'utf8'));
const ajv = new (Ajv2020.default ?? Ajv2020)({ allErrors: true, strict: false });
(addFormats.default ?? addFormats)(ajv);
ajv.addSchema({ $id: 'rideguard-openapi', components: { schemas: toJsonSchema(doc.components.schemas) } });
const validateDIE = ajv.getSchema('rideguard-openapi#/components/schemas/DispositionIncompleteError');
const validateErrorBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
const fixturesDir = join(contractsDir, 'fixtures', 'responses');
const fixtureFiles = readdirSync(fixturesDir).filter((f) => f.startsWith('close-session.disposition-incomplete.'));
const NON_TERMINAL = ['expected', 'staging_requested', 'staging_acknowledged', 'ready_for_pickup', 'release_authorized'];

type Item = { studentId: string; displayName: string; dismissalId: string; state: string };
/** Code-unit compare (Architect R2): plain < / >, no localeCompare / Intl.Collator. */
const cu = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
/** The contract's non-schema rules (validate-schemas.mjs P2-097p4 `rules`), with the order per Architect R2. */
function contractRules(b: { message: string; details: { remainingCount: number; remainingStudents: Item[] } }) {
  const list = b.details.remainingStudents;
  if (b.details.remainingCount !== list.length) throw new Error('remainingCount must equal remainingStudents.length');
  for (let i = 1; i < list.length; i += 1) {
    const a = list[i - 1]!; const c = list[i]!;
    if ((cu(a.displayName.toLowerCase(), c.displayName.toLowerCase()) || cu(a.studentId, c.studentId)) > 0) throw new Error(`order at ${i}`);
  }
  for (const x of list) for (const t of [x.displayName, x.studentId, x.dismissalId]) if (b.message.includes(t)) throw new Error('message must be generic');
}

const RECON_ID = '0f0f0f0f-0000-4000-8000-000000009401';
const S = {
  caseyTieUpper: '0000c0c1-0000-4000-8000-000000009401', // "Casey Tie"  (lower id)
  caseyTieLower: '0000c0c2-0000-4000-8000-000000009402', // "casey tie"  (higher id)
  bianca: '0000c0c3-0000-4000-8000-000000009403',
  aaron: '0000c0c4-0000-4000-8000-000000009404',
  done: '0000c0c5-0000-4000-8000-000000009405',
  heldNoStaff: '0000c0c6-0000-4000-8000-000000009406',
  pineLeak: '0000c0c7-0000-4000-8000-000000009407',
};
const PINE_ADMIN = '0000a0a1-0000-4000-8000-000000009409';

for (const driver of drivers) {
  describe(`P2-094 RG-016 PRD-009.2 DISPOSITION_INCOMPLETE details (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    let sessionId = '';
    const dismissal: Record<string, string> = {};

    const inject = (method: string, url: string, actorId: string, body?: unknown, schoolId: string = IDS.schoolOak, idem?: string) =>
      app.inject({ method: method as 'POST', url, headers: authHeaders(actorId, schoolId, idem ?? randomUUID()), payload: body as object | undefined });
    const close = (actorId: string = IDS.userOakAdmin, schoolId: string = IDS.schoolOak, idem?: string) =>
      inject('POST', `/v1/sessions/${sessionId}/close`, actorId,
        { expectedVersion: 2, reconciliationReportId: RECON_ID, unresolvedCaseAcknowledgements: [] }, schoolId, idem);
    const addStudent = (id: string, name: string, school: string = IDS.schoolOak, externalId: string | null = null) =>
      db.run(`INSERT INTO student (id, tenant_id, school_id, external_id, display_name, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [id, IDS.tenant, school, externalId, name]);
    const addDismissal = async (studentId: string, state: string, school: string = IDS.schoolOak) => {
      const id = await reuseOrInsertDismissal(db, { sessionId, studentId, state, schoolId: school });
      dismissal[studentId] = id;
      return id;
    };
    const counts = async () => {
      const a = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_event`);
      const i = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM idempotency_record`);
      const s = await db.get<{ version: number; status: string }>(`SELECT version, status FROM dismissal_session WHERE id = ?`, [sessionId]);
      return { audit: Number(a!.n), idem: Number(i!.n), version: Number(s!.version), status: String(s!.status) };
    };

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
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [PINE_ADMIN, 'P2094 Pine Admin', 'p2094-pine-admin@synthetic.invalid']);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolPine, PINE_ADMIN, JSON.stringify(['school_admin'])]);
      const create = await inject('POST', '/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(1), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(create.statusCode, 201, create.body);
      sessionId = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, IDS.userOakAdmin, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      // Start-time rows for Alice/Bob/Riley would otherwise appear in the incomplete list
      // and Jordan would UNIQUE on addDismissal. Terminalize seed rows; addDismissal reuses Jordan.
      await terminalizeSessionDismissals(db, sessionId);

      await addStudent(S.caseyTieLower, 'casey tie');
      await addStudent(S.caseyTieUpper, 'Casey Tie');
      await addStudent(S.bianca, 'bianca Synth');
      await addStudent(S.aaron, 'Aaron Synth', IDS.schoolOak, 'EXT-P2094-SECRET-ID');
      await addStudent(S.done, 'Dana Done');
      await addStudent(S.heldNoStaff, 'Eli Held');
      await addStudent(S.pineLeak, 'Pine Leak Student', IDS.schoolPine);
      await addDismissal(S.caseyTieLower, 'expected');
      await addDismissal(S.caseyTieUpper, 'ready_for_pickup');
      await addDismissal(S.bianca, 'staging_requested');
      await addDismissal(S.aaron, 'release_authorized');
      await addDismissal(IDS.studentJordan, 'staging_acknowledged'); // seed student with guardians/plan
      await addDismissal(S.done, 'handed_over');
      await addDismissal(S.heldNoStaff, 'held'); // terminal, but no named staff
      // Another school's row sharing this session id must never be listed (school+tenant scope).
      await addDismissal(S.pineLeak, 'expected', IDS.schoolPine);
    });
    after(async () => {
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    it('contract fixtures behave as Architect froze them (sanity for this validator copy)', () => {
      assert.ok(fixtureFiles.includes('close-session.disposition-incomplete.error.json'), fixtureFiles.join(','));
      for (const f of fixtureFiles) {
        const x = JSON.parse(readFileSync(join(fixturesDir, f), 'utf8'));
        let ok = validateDIE(x) as boolean;
        if (ok) { try { contractRules(x); } catch { ok = false; } }
        assert.equal(ok, !f.endsWith('.invalid.json'), `${f}: ${JSON.stringify(validateDIE.errors)}`);
      }
    });

    it('school_admin close: 409 body validates against DispositionIncompleteError + ErrorBody and the contract rules', async () => {
      const res = await close();
      assert.equal(res.statusCode, 409, res.body);
      const b = res.json();
      assert.ok(validateDIE(b), JSON.stringify(validateDIE.errors));
      assert.ok(validateErrorBody(b), JSON.stringify(validateErrorBody.errors));
      contractRules(b);
      // Same top-level keys as the valid fixture.
      const good = JSON.parse(readFileSync(join(fixturesDir, 'close-session.disposition-incomplete.error.json'), 'utf8'));
      assert.deepEqual(Object.keys(b).sort(), Object.keys(good).sort());
      assert.deepEqual(Object.keys(b.details).sort(), Object.keys(good.details).sort());
    });

    it('complete list, count, order (case tie → studentId), stored state, generic message', async () => {
      const b = (await close()).json();
      assert.equal(b.code, 'DISPOSITION_INCOMPLETE');
      assert.equal(b.message, 'Session has students without a terminal disposition');
      const jordan = await db.get<{ display_name: string }>(`SELECT display_name FROM student WHERE id = ?`, [IDS.studentJordan]);
      const expected: Item[] = [
        { studentId: S.aaron, displayName: 'Aaron Synth', dismissalId: dismissal[S.aaron]!, state: 'release_authorized' },
        { studentId: S.bianca, displayName: 'bianca Synth', dismissalId: dismissal[S.bianca]!, state: 'staging_requested' },
        { studentId: S.caseyTieUpper, displayName: 'Casey Tie', dismissalId: dismissal[S.caseyTieUpper]!, state: 'ready_for_pickup' },
        { studentId: S.caseyTieLower, displayName: 'casey tie', dismissalId: dismissal[S.caseyTieLower]!, state: 'expected' },
        { studentId: IDS.studentJordan, displayName: String(jordan!.display_name), dismissalId: dismissal[IDS.studentJordan]!, state: 'staging_acknowledged' },
      ].sort((x, y) => cu(x.displayName.toLowerCase(), y.displayName.toLowerCase()) || cu(x.studentId, y.studentId));
      assert.deepEqual(b.details.remainingStudents, expected);
      assert.equal(b.details.remainingCount, 5);
      const ids = b.details.remainingStudents.map((x: Item) => x.studentId);
      assert.ok(ids.indexOf(S.caseyTieUpper) === ids.indexOf(S.caseyTieLower) - 1, 'case tie broken by studentId');
      for (const x of b.details.remainingStudents as Item[]) assert.ok(NON_TERMINAL.includes(x.state), x.state);
    });

    it('no other-school student and no PII beyond the name (keys closed; no guardian/contact/external id)', async () => {
      const res = await close();
      const text = res.body;
      const b = res.json();
      assert.ok(!text.includes(S.pineLeak) && !text.includes('Pine Leak Student'), 'other school leaked');
      assert.ok(!text.includes(dismissal[S.pineLeak]!), 'other school dismissal leaked');
      for (const x of b.details.remainingStudents) assert.deepEqual(Object.keys(x).sort(), ['dismissalId', 'displayName', 'state', 'studentId']);
      const guardians = await db.all<{ display_name: string; email: string; id: string }>(`SELECT id, display_name, email FROM app_user WHERE id IN (?, ?, ?)`,
        [IDS.userOakGuardianAvery, IDS.userOakGuardianCasey, IDS.userPineGuardian]);
      for (const g of guardians) {
        for (const v of [g.id, g.email, g.display_name]) assert.ok(!text.includes(String(v)), `guardian data leaked: ${v}`);
      }
      assert.ok(!text.includes('EXT-P2094-SECRET-ID'), 'external_id leaked');
      assert.ok(!/restriction|custody|guardian|contact|phone|email/i.test(JSON.stringify(b.details)), 'PII-like key/value in details');
      for (const x of b.details.remainingStudents as Item[]) {
        assert.ok(!b.message.includes(x.displayName) && !b.message.includes(x.studentId) && !b.message.includes(x.dismissalId));
      }
    });

    it('refusal writes nothing: session version/status, audit_event and idempotency_record unchanged', async () => {
      const before0 = await counts();
      const idem = randomUUID();
      const res = await close(IDS.userOakAdmin, IDS.schoolOak, idem);
      assert.equal(res.statusCode, 409);
      assert.deepEqual(await counts(), before0);
      // Not cached: the same key re-evaluates (still 409 with the same list), not a replay mismatch.
      const again = await close(IDS.userOakAdmin, IDS.schoolOak, idem);
      assert.equal(again.statusCode, 409, again.body);
      assert.deepEqual(again.json().details, res.json().details);
      assert.equal(before0.status, 'active');
    });

    it('non-close role keeps 403 ROLE_DENIED with no details; other school admin gets 404 with no details', async () => {
      for (const actor of [IDS.userOakRcc, IDS.userOakTeacher, IDS.userOakGuardianAvery]) {
        const r = await close(actor);
        assert.equal(r.statusCode, 403, r.body);
        assert.equal(r.json().code, 'ROLE_DENIED');
        assert.equal(r.json().details, undefined);
      }
      const pine = await close(PINE_ADMIN, IDS.schoolPine);
      assert.equal(pine.statusCode, 404, pine.body);
      assert.equal(pine.json().code, 'SESSION_NOT_FOUND');
      assert.equal(pine.json().details, undefined);
      assert.ok(!pine.body.includes('Casey'));
    });

    it('HELD_STAFF_REQUIRED only after completeness passes (and carries no details)', async () => {
      // Held-without-staff exists the whole time, yet DISPOSITION_INCOMPLETE wins while anything is non-terminal.
      assert.equal((await close()).json().code, 'DISPOSITION_INCOMPLETE');
      await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE session_id = ? AND school_id = ? AND state <> 'held' AND state <> 'handed_over'`, [sessionId, IDS.schoolOak]);
      // Down to one non-terminal: list of exactly one.
      await db.run(`UPDATE student_dismissal SET state = 'expected' WHERE id = ?`, [dismissal[S.bianca]!]);
      const one = (await close()).json();
      assert.equal(one.code, 'DISPOSITION_INCOMPLETE');
      assert.equal(one.details.remainingCount, 1);
      assert.equal(one.details.remainingStudents[0].studentId, S.bianca);
      assert.ok(validateDIE(one));
      await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE id = ?`, [dismissal[S.bianca]!]);
      const held = await close();
      assert.equal(held.statusCode, 409, held.body);
      assert.equal(held.json().code, 'HELD_STAFF_REQUIRED');
      assert.equal(held.json().details, undefined);
      assert.ok(!validateDIE(held.json()), 'other 409 codes must not match DispositionIncompleteError');
    });
  });
}
