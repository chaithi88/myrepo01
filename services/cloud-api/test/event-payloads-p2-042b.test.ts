/**
 * TASK-P2-042b — validate emitted outbox payloads for session.closed, session.reopened,
 * and exception.secondary_approved against the P2-041 contract schemas in packages/contracts.
 *
 * Events are produced through the real routes (in-memory sql.js and in-memory PGlite), with
 * test-local synthetic identities: a school_admin for close/reopen, a proposing
 * exception_operator, and a different exception_operator reviewer. Nothing is added to the
 * Oak seed; userOakRcc is not touched. Validation uses the same ajv (draft 2020-12) +
 * ajv-formats that packages/contracts/scripts/validate-schemas.mjs uses (already in the
 * monorepo via fastify). Contract schemas are read, never edited. RG-016 stays open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { reuseOrInsertDismissal, terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';


function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// One day after the seed date so POST /v1/sessions does not 409 SESSION_DATE_ACTIVE
// when SEED_SCHOOL_DATE is 2026-11-20 (the former literal).
const SESSION_DATE = schoolDateOffset(1);

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Ajv2020 = require('ajv/dist/2020') as new (opts: Record<string, unknown>) => {
  compile: (schema: unknown) => ((data: unknown) => boolean) & { errors?: unknown[] | null };
  errorsText: (errors?: unknown[] | null) => string;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const addFormats = require('ajv-formats') as (ajv: unknown) => void;

const here = dirname(fileURLToPath(import.meta.url));
const contractsDir = resolve(here, '../../../packages/contracts');
const eventsDir = join(contractsDir, 'events');
const fixturesDir = join(contractsDir, 'fixtures', 'events');

function loadJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateEnvelope = ajv.compile(loadJson(join(eventsDir, 'event-envelope.schema.json')));

/** Event type → contract schema + fixture, as P2-041 names them. */
const CONTRACT = {
  'session.closed': { schema: 'session-closed.payload.schema.json', fixture: 'session-closed.event.json' },
  'session.reopened': { schema: 'session-reopened.payload.schema.json', fixture: 'session-reopened.event.json' },
  'exception.secondary_approved': {
    schema: 'exception-secondary-approved.payload.schema.json',
    fixture: 'exception-secondary-approved.event.json',
  },
} as const;
type EventType = keyof typeof CONTRACT;

// P2-041c: OpenAPI component schemas (ExceptionCase, Session), converted the same way as
// packages/contracts/scripts/validate-schemas.mjs (js-yaml + nullable -> null union).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { load: (text: string) => any };
function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'nullable') continue;
    out[k] = toJsonSchema(v);
  }
  return (node as Record<string, unknown>).nullable === true ? { anyOf: [out, { type: 'null' }] } : out;
}
const openapi = yaml.load(readFileSync(join(contractsDir, 'openapi', 'openapi.yaml'), 'utf8'));
(ajv as unknown as { addSchema: (s: unknown) => void }).addSchema({
  $id: 'rideguard-openapi',
  components: { schemas: toJsonSchema(openapi.components.schemas) },
});
function validateComponent(name: string, data: unknown): string | null {
  const v = (ajv as unknown as { getSchema: (ref: string) => ReturnType<typeof ajv.compile> | undefined }).getSchema(
    `rideguard-openapi#/components/schemas/${name}`,
  );
  assert.ok(v, `OpenAPI schema ${name} missing`);
  return v(data) ? null : ajv.errorsText(v.errors);
}

const validators = Object.fromEntries(
  Object.entries(CONTRACT).map(([type, c]) => [type, ajv.compile(loadJson(join(eventsDir, c.schema)))]),
) as Record<EventType, ReturnType<typeof ajv.compile>>;

function validatePayload(type: EventType, payload: unknown): string | null {
  const v = validators[type];
  return v(payload) ? null : ajv.errorsText(v.errors);
}

/** Time field and actor field per event, used only to fill envelope fields the outbox row does not persist. */
const ENVELOPE_FROM_PAYLOAD: Record<EventType, { occurredAt: string; actorId: string }> = {
  'session.closed': { occurredAt: 'closedAt', actorId: 'actorId' },
  'session.reopened': { occurredAt: 'reopenedAt', actorId: 'actorId' },
  'exception.secondary_approved': { occurredAt: 'approvedAt', actorId: 'reviewerUserId' },
};

const ADMIN = '33333333-3333-4333-8333-33333334b201'; // school_admin (close/reopen, session setup)
const PROPOSER = '33333333-3333-4333-8333-33333334b202'; // exception_operator, case owner/proposer
const REVIEWER = '33333333-3333-4333-8333-33333334b203'; // exception_operator, different person
const RECON_ID = '0f0f0f0f-0000-4000-8000-00000004b201';

interface OutboxRow {
  event_id: string;
  tenant_id: string;
  school_id: string;
  session_id: string | null;
  aggregate_id: string;
  aggregate_version: number;
  event_type: string;
  payload: unknown;
  recorded_at: unknown;
}

function toIso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString();
}

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-042b emitted event payloads match P2-041 contracts (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let sessionId = '';
    let sessionVersion = 0;
    let caseId = '';

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actorId, IDS.schoolOak, randomUUID()),
        payload: body as object | undefined,
      });

    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-042b ${roles.join('+')}`,
        `${id.slice(-8)}@synthetic.invalid`,
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
      );
    }

    async function outbox(type: EventType, aggregateId: string): Promise<OutboxRow[]> {
      const col = db.driver === 'sqljs' ? 'payload_json' : 'payload';
      const rows = await db.all<OutboxRow & Record<string, unknown>>(
        `SELECT event_id, tenant_id, school_id, session_id, aggregate_id, aggregate_version, event_type,
                ${col} AS payload, recorded_at
         FROM outbox_event WHERE event_type = ? AND aggregate_id = ? ORDER BY aggregate_version`,
        [type, aggregateId],
      );
      return rows.map((r) => ({
        ...r,
        payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
      }));
    }

    /**
     * Validate the stored payload against the contract payload schema, and the envelope built from
     * the persisted outbox columns against event-envelope.schema.json. occurredAt/actorId come from
     * the payload; source/schemaVersion/correlationId are not persisted (see handoff follow-up).
     */
    function assertContract(type: EventType, row: OutboxRow) {
      assert.equal(row.event_type, type);
      const fixture = loadJson(join(fixturesDir, CONTRACT[type].fixture));
      assert.equal(fixture.type, type, 'emitted event_type must equal the P2-041 fixture type');
      const err = validatePayload(type, row.payload);
      assert.equal(err, null, `${type} payload drift: ${err}\n${JSON.stringify(row.payload, null, 2)}`);
      const payload = row.payload as Record<string, unknown>;
      // Fixture and emitted payload carry exactly the same key set.
      assert.deepEqual(Object.keys(payload).sort(), Object.keys(fixture.payload as object).sort());
      const map = ENVELOPE_FROM_PAYLOAD[type];
      const envelope = {
        tenantId: String(row.tenant_id),
        schoolId: String(row.school_id),
        sessionId: String(row.session_id ?? ''),
        eventId: String(row.event_id),
        schemaVersion: 1,
        type: String(row.event_type),
        aggregateId: String(row.aggregate_id),
        aggregateVersion: Number(row.aggregate_version),
        occurredAt: String(payload[map.occurredAt]),
        recordedAt: toIso(row.recorded_at),
        source: 'cloud',
        actorId: String(payload[map.actorId]),
        correlationId: String(row.event_id),
        payload,
      };
      assert.equal(
        validateEnvelope(envelope),
        true,
        `${type} envelope drift: ${ajv.errorsText(validateEnvelope.errors)}`,
      );
      // Envelope columns and payload agree.
      assert.equal(envelope.tenantId, payload.tenantId);
      assert.equal(envelope.schoolId, payload.schoolId);
      assert.equal(envelope.sessionId, payload.sessionId);
    }

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(PROPOSER, ['exception_operator']);
      await insertUser(REVIEWER, ['exception_operator']);
      app = await buildApp(db);
      await app.ready();
    });

    after(async () => {
      await app.close();
      await db.close();
    });

    it('contract schemas exist for all three P2-041 event types and fixtures validate', () => {
      for (const [type, c] of Object.entries(CONTRACT) as Array<[EventType, (typeof CONTRACT)[EventType]]>) {
        const fixture = loadJson(join(fixturesDir, c.fixture));
        assert.equal(validatePayload(type, fixture.payload), null, `${type} fixture`);
        assert.equal(validateEnvelope(fixture), true, `${type} fixture envelope`);
      }
    });

    it('session.closed via POST /v1/sessions/{id}/close (school_admin)', async () => {
      const create = await inject('POST', '/v1/sessions', ADMIN, {
        schoolId: IDS.schoolOak,
        schoolDate: SESSION_DATE,
        mode: 'STANDARD',
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      sessionId = create.json().sessionId;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      await terminalizeSessionDismissals(db, sessionId);
      sessionVersion = 2;

      const close = await inject('POST', `/v1/sessions/${sessionId}/close`, ADMIN, {
        expectedVersion: sessionVersion,
        reconciliationReportId: RECON_ID,
        unresolvedCaseAcknowledgements: [],
      });
      assert.equal(close.statusCode, 200, close.body);
      sessionVersion += 1;
      const rows = await outbox('session.closed', sessionId);
      assert.equal(rows.length, 1);
      assertContract('session.closed', rows[0]!);
      const p = rows[0]!.payload as Record<string, unknown>;
      assert.equal(p.actorId, ADMIN);
      assert.equal(p.closureReportId, close.json().closureReport.closureReportId);
      assert.equal(p.version, sessionVersion);
      assert.equal(rows[0]!.aggregate_version, sessionVersion);
    });

    it('session.reopened via POST /v1/sessions/{id}/reopen (school_admin)', async () => {
      const reopen = await inject('POST', `/v1/sessions/${sessionId}/reopen`, ADMIN, {
        expectedVersion: sessionVersion,
        reason: 'Reconciliation found a late correction',
      });
      assert.equal(reopen.statusCode, 200, reopen.body);
      sessionVersion += 1;
      const rows = await outbox('session.reopened', sessionId);
      assert.equal(rows.length, 1);
      assertContract('session.reopened', rows[0]!);
      const p = rows[0]!.payload as Record<string, unknown>;
      assert.equal(p.actorId, ADMIN);
      assert.equal(p.reason, 'Reconciliation found a late correction');
      // P2-041c: the reopened Session response passes the frozen Session schema (status 'reopened').
      assert.equal(reopen.json().session.status, 'reopened');
      assert.equal(validateComponent('Session', reopen.json().session), null);
      assert.equal(p.closureReportId, reopen.json().closureReportId);
      assert.equal(p.version, sessionVersion);
    });

    it('exception.secondary_approved via POST /v1/exceptions/{id}/secondary-approvals (distinct reviewer)', async () => {
      const created = await inject('POST', '/v1/exceptions', PROPOSER, {
        sessionId,
        type: 'custody_restriction',
        severity: 'critical',
        reason: 'Synthetic P2-042b case.',
        ownerUserId: PROPOSER,
      });
      assert.equal(created.statusCode, 201, created.body);
      caseId = created.json().exceptionId;
      // P2-042d: the proposer stores the proposal; the distinct reviewer approves it by id.
      const proposal = await inject('POST', `/v1/exceptions/${caseId}/resolution-proposals`, PROPOSER, {
        expectedVersion: 1,
        proposedResolution: 'retain_missing_student',
      });
      assert.equal(proposal.statusCode, 201, proposal.body);
      const res = await inject('POST', `/v1/exceptions/${caseId}/secondary-approvals`, REVIEWER, {
        expectedVersion: 2,
        proposalId: proposal.json().proposal.proposalId,
      });
      assert.equal(res.statusCode, 201, res.body);
      assert.equal((await outbox('exception.secondary_approved', caseId)).length, 1);
      const rows = await outbox('exception.secondary_approved', caseId);
      assert.equal(rows.length, 1);
      assertContract('exception.secondary_approved', rows[0]!);
      const p = rows[0]!.payload as Record<string, unknown>;
      assert.equal(p.reviewerUserId, REVIEWER);
      assert.equal(p.proposerUserId, PROPOSER);
      assert.notEqual(p.reviewerUserId, p.proposerUserId);
      assert.equal(p.reviewerRole, 'exception_operator');
      assert.equal(p.approvalId, res.json().approval.approvalId);
      assert.equal(p.authorizesResolution, false);
    });

    it('session-less exception: sessionId is null (never \'\') in GET detail/list, approval event, and outbox row', async () => {
      // POST /v1/exceptions requires a session (unchanged), so a session-less case is inserted directly,
      // the way legacy/imported rows can exist (exception_case.session_id is nullable).
      // ('' cannot be stored: session_id is an FK on sql.js and UUID on Postgres; the DTO maps '' to null anyway.)
      const legacy = [randomUUID()];
      for (const id of legacy) {
        await db.run(
          `INSERT INTO exception_case (
             id, tenant_id, school_id, session_id, exception_type, severity, owner_user_id, state, reason, version,
             prior_actions_json, allowed_resolutions_json, evidence_refs_json, secondary_reviewer_required,
             opened_at, created_at, actor_id, actor_role
           ) VALUES (?, ?, ?, ?, 'custody_restriction', 'high', ?, 'in_progress', 'Synthetic P2-042b session-less case.', 1,
             '[]', '[]', '[]', 1, ?, ?, ?, 'exception_operator')`,
          [
            id,
            IDS.tenant,
            IDS.schoolOak,
            null,
            PROPOSER,
            new Date().toISOString(),
            new Date().toISOString(),
            PROPOSER,
          ],
        );
      }
      for (const id of legacy) {
        const detail = await inject('GET', `/v1/exceptions/${id}`, PROPOSER);
        assert.equal(detail.statusCode, 200, detail.body);
        assert.equal(detail.json().sessionId, null, 'detail sessionId');
        assert.ok(detail.body.includes('"sessionId":null'));
        // P2-041c: the real response passes ExceptionCase (sessionId uuid|null; '' would fail).
        assert.equal(validateComponent('ExceptionCase', detail.json()), null);
        assert.notEqual(validateComponent('ExceptionCase', { ...detail.json(), sessionId: '' }), null);
      }
      const list = await inject('GET', '/v1/exceptions', PROPOSER);
      assert.equal(list.statusCode, 200, list.body);
      const listed = (list.json().exceptions as Array<{ exceptionId: string; sessionId: unknown }>).filter((e) =>
        legacy.includes(e.exceptionId),
      );
      assert.equal(listed.length, legacy.length);
      for (const e of listed) {
        assert.equal(e.sessionId, null, 'list sessionId');
        assert.equal(validateComponent('ExceptionCase', e), null);
      }
      for (const e of list.json().exceptions as Array<{ sessionId: unknown }>) assert.notEqual(e.sessionId, '');

      // Event payload carrying sessionId: null (and outbox session_id NULL, which PG UUID accepts; '' would not).
      const proposal = await inject('POST', `/v1/exceptions/${legacy[0]}/resolution-proposals`, PROPOSER, {
        expectedVersion: 1,
        proposedResolution: 'retain_missing_student',
      });
      assert.equal(proposal.statusCode, 201, proposal.body);
      const approve = await inject('POST', `/v1/exceptions/${legacy[0]}/secondary-approvals`, REVIEWER, {
        expectedVersion: 2,
        proposalId: proposal.json().proposal.proposalId,
      });
      assert.equal(approve.statusCode, 201, approve.body);
      const rows = await outbox('exception.secondary_approved', legacy[0]!);
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.session_id, null);
      assert.equal((rows[0]!.payload as Record<string, unknown>).sessionId, null);
      const audit = await db.get<{ session_id: unknown }>(
        `SELECT session_id FROM audit_event WHERE entity_id = ? AND action = 'exception_secondary_approval'`,
        [legacy[0]],
      );
      assert.equal(audit?.session_id, null);
      // Resolve stays exception_operator only and retain_missing_student stays non-executable.
      const resolve = await inject('POST', `/v1/exceptions/${legacy[0]}/resolve`, PROPOSER, {
        expectedVersion: 3,
        resolution: 'retain_missing_student',
        reason: 'synthetic attempt',
      });
      assert.equal(resolve.statusCode, 422, resolve.body);
      const after = await inject('GET', `/v1/exceptions/${legacy[0]}`, PROPOSER);
      assert.equal(after.json().sessionId, null);
      assert.notEqual(after.json().status, 'resolved');
    });

    it('validator is strict: a drifted payload (extra, missing, wrong const) is rejected', async () => {
      const [closed] = await outbox('session.closed', sessionId);
      const good = closed!.payload as Record<string, unknown>;
      assert.notEqual(validatePayload('session.closed', { ...good, custodyNarrative: 'x' }), null);
      const { auditId: _a, ...missing } = good;
      assert.notEqual(validatePayload('session.closed', missing), null);
      assert.notEqual(validatePayload('session.closed', { ...good, delegatedRccClose: true }), null);
      const [approved] = await outbox('exception.secondary_approved', caseId);
      const ap = approved!.payload as Record<string, unknown>;
      assert.notEqual(validatePayload('exception.secondary_approved', { ...ap, sessionId: '' }), null);
      assert.notEqual(validatePayload('exception.secondary_approved', { ...ap, authorizesResolution: true }), null);
    });
  });
}
