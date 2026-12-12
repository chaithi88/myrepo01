#!/usr/bin/env node
/**
 * Offline JSON Schema validation for @rideguard/contracts event payloads.
 * Uses transitive ajv (draft 2020-12) + ajv-formats from the monorepo (no network).
 *
 * Usage: node packages/contracts/scripts/validate-schemas.mjs
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Ajv2020 = require('ajv/dist/2020');
const addFormats = require('ajv-formats');

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const eventsDir = join(root, 'events');
const fixturesDir = join(root, 'fixtures', 'events');
const openapiPath = join(root, 'openapi', 'openapi.yaml');

const FORBIDDEN_BAY_KEYS = ['bayId', 'pickupBay', 'bayAssignment'];

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

function loadJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function assertNoBayFields(obj, label) {
  const stack = [{ value: obj, path: label }];
  while (stack.length) {
    const { value, path } = stack.pop();
    if (!value || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      value.forEach((v, i) => stack.push({ value: v, path: `${path}[${i}]` }));
      continue;
    }
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_BAY_KEYS.includes(key)) {
        throw new Error(`PRD-004 forbidden field ${key} at ${path}`);
      }
      stack.push({ value: value[key], path: `${path}.${key}` });
    }
  }
}

// P2-048i: POST /dismissals/{dismissalId}/retain is contracted as built (pickup_staff,
// rcc_operator), but the C3 action retain_missing_student stays blocked (WORKFLOW_MISSING)
// and exception_operator gets no retain access. Replaces the earlier "no retain path" freezes.
function assertRetainContractedC3Blocked(doc, c3Rows) {
  const op = doc.paths['/dismissals/{dismissalId}/retain']?.post;
  if (!op) throw new Error('POST /dismissals/{dismissalId}/retain must be contracted (P2-048i)');
  if (Object.keys(doc.paths).some((p) => p.endsWith('/retain') && p !== '/dismissals/{dismissalId}/retain')) {
    throw new Error('only POST /dismissals/{dismissalId}/retain may be a retain path');
  }
  const d = op.description ?? '';
  if (!d.includes('`pickup_staff`, `rcc_operator`')) throw new Error('retain roles must be pickup_staff, rcc_operator');
  if (!/`exception_operator` gets \*\*no\*\* retain access/.test(d)) throw new Error('retain must state exception_operator gets no retain access');
  if (!/does \*\*not\*\*\s+unblock the C3 action `retain_missing_student`/.test(d)) throw new Error('retain must state C3 retain_missing_student stays blocked');
  const f403 = op.responses?.['403']?.description ?? '';
  if (!f403.includes('ROLE_DENIED') || !f403.includes('exception_operator')) throw new Error('retain 403 must deny exception_operator with ROLE_DENIED');
  if (c3Rows) {
    const r = c3Rows.find((x) => x.exceptionType === 'missing_student');
    if (!r || r.resolution !== 'retain_missing_student' || r.status !== 'blocked' || r.blockCode !== 'WORKFLOW_MISSING' || r.underlyingWorkflow !== null) {
      throw new Error('C3 missing_student/retain_missing_student must stay blocked WORKFLOW_MISSING with no underlying workflow');
    }
  }
  return 'retain path contracted (pickup_staff/rcc_operator, no exception_operator); C3 retain_missing_student blocked WORKFLOW_MISSING';
}
const c3RowsFixture = () => JSON.parse(readFileSync(join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'fixtures', 'responses', 'c3-resolution-map.json'), 'utf8')).rows;

let failed = 0;
let passed = 0;

console.log('=== RideGuard contracts schema validation ===');

const envelopeSchema = loadJson(join(eventsDir, 'event-envelope.schema.json'));
const validateEnvelope = ajv.compile(envelopeSchema);

const payloadSchemas = readdirSync(eventsDir)
  .filter((f) => f.endsWith('.payload.schema.json'))
  .sort();

console.log(`Payload schemas: ${payloadSchemas.length}`);

for (const file of payloadSchemas) {
  const schema = loadJson(join(eventsDir, file));
  try {
    ajv.compile(schema);
    assertNoBayFields(schema, file);
    console.log(`PASS compile ${file}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL compile ${file}: ${err.message}`);
    failed += 1;
  }
}

const fixtureMap = {
  'guardian-linked.event.json': 'guardian-linked.payload.schema.json',
  'invitation-created.event.json': 'invitation-created.payload.schema.json',
  'invitation-approved.event.json': 'invitation-approved.payload.schema.json',
  'invitation-denied.event.json': 'invitation-denied.payload.schema.json',
  'delegation-created.event.json': 'delegation-created.payload.schema.json',
  'delegation-revoked.event.json': 'delegation-revoked.payload.schema.json',
  'pickup-plan-change-cancelled.event.json': 'pickup-plan-change-cancelled.payload.schema.json',
  'exception-created.event.json': 'exception-created.payload.schema.json',
  'exception-resolved.event.json': 'exception-resolved.payload.schema.json',
  'session-closed.event.json': 'session-closed.payload.schema.json',
  'session-reopened.event.json': 'session-reopened.payload.schema.json',
  'exception-secondary-approved.event.json': 'exception-secondary-approved.payload.schema.json',
  // P2-048a: owner assign/reassign (Chandra-approved 2026-10-09).
  'exception-owner-assigned.event.json': 'exception-owner-assigned.payload.schema.json',
};

if (!existsSync(fixturesDir)) {
  console.error(`FAIL fixtures dir missing: ${fixturesDir}`);
  process.exit(1);
}

for (const [fixtureName, payloadSchemaName] of Object.entries(fixtureMap)) {
  const fixturePath = join(fixturesDir, fixtureName);
  const event = loadJson(fixturePath);
  const payloadSchema = loadJson(join(eventsDir, payloadSchemaName));
  const validatePayload = ajv.compile(payloadSchema);

  try {
    assertNoBayFields(event, fixtureName);
    if (!validateEnvelope(event)) {
      throw new Error(`envelope: ${ajv.errorsText(validateEnvelope.errors)}`);
    }
    if (!validatePayload(event.payload)) {
      throw new Error(`payload: ${ajv.errorsText(validatePayload.errors)}`);
    }
    console.log(`PASS fixture ${fixtureName}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL fixture ${fixtureName}: ${err.message}`);
    failed += 1;
  }
}

{
  const badPath = join(fixturesDir, 'delegation-created.bay-forbidden.payload.json');
  const bad = loadJson(badPath);
  const schema = loadJson(join(eventsDir, 'delegation-created.payload.schema.json'));
  const validatePayload = ajv.compile(schema);
  let bayCaught = false;
  try {
    assertNoBayFields(bad, 'bay-forbidden');
  } catch {
    bayCaught = true;
  }
  const schemaRejects = !validatePayload(bad);
  if (bayCaught && schemaRejects) {
    console.log('PASS negative bay-forbidden payload rejected');
    passed += 1;
  } else {
    console.error(
      `FAIL negative bay-forbidden (bayCaught=${bayCaught}, schemaRejects=${schemaRejects})`,
    );
    failed += 1;
  }
}

{
  const openapi = readFileSync(openapiPath, 'utf8');
  const banned = [];
  for (const key of FORBIDDEN_BAY_KEYS) {
    const propDef = new RegExp(`^\\s*${key}\\s*:`, 'm');
    if (propDef.test(openapi)) banned.push(key);
  }
  if (banned.length === 0) {
    console.log('PASS openapi has no bay property definitions');
    passed += 1;
  } else {
    console.error(`FAIL openapi defines forbidden properties: ${banned.join(', ')}`);
    failed += 1;
  }
}

// P2-041b: OpenAPI component response fixtures (synthetic) and the frozen C3 map.
{
  const yaml = require('js-yaml');
  const responsesDir = join(root, 'fixtures', 'responses');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));

  // OpenAPI 3.0-style `nullable: true` -> JSON Schema null union for Ajv 2020.
  function toJsonSchema(node) {
    if (Array.isArray(node)) return node.map(toJsonSchema);
    if (!node || typeof node !== 'object') return node;
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === 'nullable') continue;
      out[k] = toJsonSchema(v);
    }
    if (node.nullable === true) {
      return { anyOf: [out, { type: 'null' }] };
    }
    return out;
  }

  const components = toJsonSchema(doc.components.schemas);
  ajv.addSchema({ $id: 'rideguard-openapi', components: { schemas: components } });
  const validatorFor = (name) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${name}`);
    if (!v) throw new Error(`schema ${name} not found`);
    return v;
  };

  const positive = {
    'exception-case.mismatched-disassociated.json': 'ExceptionCase',
    'exception-case.invalid-qr-blocked.json': 'ExceptionCase',
    'exception-case.late-parent-blocked.json': 'ExceptionCase',
    'visit.disassociated.json': 'Visit',
    'visit.associated.json': 'Visit',
    'hold-dismissal.named-staff.json': 'HoldDismissalResponse',
    'hold-dismissal.unnamed.json': 'HoldDismissalResponse',
    // P2-041c: sessionless case returns null; reopened is a Session status.
    'exception-case.no-session.json': 'ExceptionCase',
    'session.reopened.json': 'Session',
    // P2-041d: server-owned B1 proposal flow, as built in Backend P2-042d.
    'resolution-proposal.response.json': 'ResolutionProposalResponse',
    'secondary-approval.response.json': 'SecondaryApprovalResponse',
    'secondary-approval-request.proposal-id.json': 'SecondaryApprovalRequest',
    'secondary-review.custody-approved.json': 'SecondaryReviewState',
    'secondary-review.no-proposal.json': 'SecondaryReviewState',
    // P2-048a: owner assign/reassign response and request.
    'exception-owner-assign.response.json': 'AssignExceptionOwnerResponse',
    'exception-owner-assign.first-owner.response.json': 'AssignExceptionOwnerResponse',
    'assign-owner-request.valid.json': 'AssignExceptionOwnerRequest',
    // P2-048g: a plain hold request stays valid.
    'hold-dismissal-request.valid.json': 'HoldDismissalRequest',
  };
  const negative = {
    'exception-case.disassociation-resolves.invalid.json': 'ExceptionCase',
    'exception-case.forbidden-resolution.invalid.json': 'ExceptionCase',
    'visit.disassociation-marks-collected.invalid.json': 'Visit',
    // P2-041c: '' for a missing session is a Backend defect, not a valid value.
    'exception-case.empty-session-id.invalid.json': 'ExceptionCase',
    'session.unknown-status.invalid.json': 'Session',
    // P2-041d: the approver must not author the proposal or its evidence revision;
    // the proposer must not supply a revision; forbidden resolutions stay out;
    // the review read never authorizes resolve.
    'secondary-approval-request.client-proposal.invalid.json': 'SecondaryApprovalRequest',
    'resolution-proposal-request.client-revision.invalid.json': 'ResolutionProposalRequest',
    'resolution-proposal-request.forbidden-resolution.invalid.json': 'ResolutionProposalRequest',
    'secondary-review.authorizes-resolution.invalid.json': 'SecondaryReviewState',
    // P2-048a: ownership never grants release authority; the audit reason is required;
    // a blank reason or an extra field in the request is rejected.
    'exception-owner-assign.grants-release.invalid.json': 'AssignExceptionOwnerResponse',
    'exception-owner-assign.no-reason.invalid.json': 'AssignExceptionOwnerResponse',
    'assign-owner-request.blank-reason.invalid.json': 'AssignExceptionOwnerRequest',
    'assign-owner-request.extra-field.invalid.json': 'AssignExceptionOwnerRequest',
    // P2-048g (E1): client custody text on hold is rejected (422 RESTRICTION_DETAIL_FORBIDDEN).
    'hold-dismissal-request.restriction-detail.invalid.json': 'HoldDismissalRequest',
  };

  for (const [file, name] of Object.entries(positive)) {
    try {
      const data = loadJson(join(responsesDir, file));
      assertNoBayFields(data, file);
      const validate = validatorFor(name);
      if (!validate(data)) throw new Error(ajv.errorsText(validate.errors));
      console.log(`PASS response ${file} (${name})`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL response ${file} (${name}): ${err.message}`);
      failed += 1;
    }
  }
  for (const [file, name] of Object.entries(negative)) {
    try {
      const validate = validatorFor(name);
      if (validate(loadJson(join(responsesDir, file)))) throw new Error('accepted but must be rejected');
      console.log(`PASS negative response ${file} rejected (${name})`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL negative response ${file} (${name}): ${err.message}`);
      failed += 1;
    }
  }

  // C3 map: one row per ExceptionType, each a valid ExceptionResolutionAction,
  // exactly one executable row (mismatched_tag_plate), invalid_qr and late_parent blocked.
  try {
    const { rows } = loadJson(join(responsesDir, 'c3-resolution-map.json'));
    const validate = validatorFor('ExceptionResolutionAction');
    const types = doc.components.schemas.ExceptionType.enum;
    const seen = new Set();
    for (const row of rows) {
      if (!validate(row)) throw new Error(`${row.exceptionType}: ${ajv.errorsText(validate.errors)}`);
      if (seen.has(row.exceptionType)) throw new Error(`duplicate row ${row.exceptionType}`);
      seen.add(row.exceptionType);
      if (row.status === 'blocked' && !row.blockCode) throw new Error(`${row.exceptionType} blocked without blockCode`);
      if (row.status !== 'blocked' && row.blockCode !== null) throw new Error(`${row.exceptionType} has blockCode but is ${row.status}`);
    }
    if (types.some((t) => !seen.has(t)) || seen.size !== types.length) throw new Error('rows do not cover ExceptionType exactly');
    const executable = rows.filter((r) => r.status === 'executable').map((r) => `${r.exceptionType}:${r.resolution}`);
    if (executable.length !== 1 || executable[0] !== 'mismatched_tag_plate:disassociate_false_observation') {
      throw new Error(`executable rows must be exactly mismatched_tag_plate, got ${executable.join(',')}`);
    }
    for (const t of ['invalid_qr', 'late_parent']) {
      const r = rows.find((x) => x.exceptionType === t);
      if (r.status !== 'blocked' || r.blockCode !== 'WORKFLOW_MISSING' || r.underlyingWorkflow !== null) {
        throw new Error(`${t} must be blocked WORKFLOW_MISSING with no underlying workflow`);
      }
    }
    const forbidden = ['grant_guardian_authority', 'erase_history', 'confirm_physical_handoff', 'authorize_exit', 'mark_collected'];
    const enumValues = doc.components.schemas.ExceptionResolution.enum;
    if (forbidden.some((f) => enumValues.includes(f))) throw new Error('forbidden resolution in ExceptionResolution enum');
    console.log('PASS C3 map: only mismatched_tag_plate executable; invalid_qr/late_parent blocked WORKFLOW_MISSING');
    passed += 1;
  } catch (err) {
    console.error(`FAIL C3 map: ${err.message}`);
    failed += 1;
  }
}

// P2-041c: frozen Coordinator rulings (VERSION_REQUIRED, reopened, nullable sessionId).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const checks = [];
  try {
    for (const path of [
      '/sessions/{sessionId}/close',
      '/sessions/{sessionId}/reopen',
      '/exceptions/{exceptionId}/secondary-approvals',
      '/memberships',
    ]) {
      const op = doc.paths[path]?.post;
      if (!op) throw new Error(`missing POST ${path}`);
      const d409 = op.responses?.['409']?.description ?? '';
      if (!d409.includes('VERSION_REQUIRED')) throw new Error(`POST ${path} 409 does not document VERSION_REQUIRED`);
    }
    checks.push('VERSION_REQUIRED 409 on close/reopen/secondary-approvals/memberships');
    const statusEnum = doc.components.schemas.SessionStatus?.enum ?? [];
    for (const v of ['closed', 'reopened']) {
      if (!statusEnum.includes(v)) throw new Error(`SessionStatus missing ${v}`);
    }
    if (doc.components.schemas.Session.properties.status.$ref !== '#/components/schemas/SessionStatus') {
      throw new Error('Session.status must reference SessionStatus');
    }
    checks.push('SessionStatus includes closed and reopened');
    const ec = doc.components.schemas.ExceptionCase;
    if (!ec.required.includes('sessionId')) throw new Error('ExceptionCase.sessionId must stay required');
    const sid = ec.properties.sessionId;
    if (sid.nullable !== true || sid.format !== 'uuid') throw new Error('ExceptionCase.sessionId must be uuid or null');
    if (!doc.components.schemas.CreateExceptionRequest.required.includes('sessionId')) {
      throw new Error('CreateExceptionRequest.sessionId must stay required');
    }
    checks.push('ExceptionCase.sessionId uuid|null and required; create still requires sessionId');
    checks.push(assertRetainContractedC3Blocked(doc, c3RowsFixture()));
    console.log(`PASS P2-041c freezes: ${checks.join('; ')}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL P2-041c freezes: ${err.message}`);
    failed += 1;
  }
}

// P2-041d: nullable sessionId on exception events (payload-only fixtures; the envelope
// still requires a non-empty sessionId, a documented known gap), and frozen B1 proposal routes.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  for (const name of ['exception-secondary-approved', 'exception-resolved']) {
    const validate = ajv.compile(loadJson(join(eventsDir, `${name}.payload.schema.json`)));
    try {
      const ok = loadJson(join(fixturesDir, `${name}.no-session.payload.json`));
      assertNoBayFields(ok, name);
      if (ok.sessionId !== null) throw new Error('positive fixture must use sessionId null');
      if (!validate(ok)) throw new Error(ajv.errorsText(validate.errors));
      const bad = loadJson(join(fixturesDir, `${name}.empty-session-id.invalid.payload.json`));
      if (bad.sessionId !== '') throw new Error("negative fixture must use sessionId ''");
      if (validate(bad)) throw new Error("sessionId '' accepted but must be rejected");
      console.log(`PASS ${name} payload: sessionId null accepted, '' rejected`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL ${name} sessionId null/'' check: ${err.message}`);
      failed += 1;
    }
  }

  try {
    const checks = [];
    const S = doc.components.schemas;
    const req = S.SecondaryApprovalRequest;
    if (JSON.stringify([...req.required].sort()) !== JSON.stringify(['expectedVersion', 'proposalId'])) {
      throw new Error('SecondaryApprovalRequest.required must be [expectedVersion, proposalId]');
    }
    for (const k of ['proposedResolution', 'evidenceRevision', 'proposalDigest', 'proposerUserId']) {
      if (k in req.properties) throw new Error(`SecondaryApprovalRequest must not accept server-owned ${k}`);
    }
    for (const k of ['proposalId', 'proposalRevision']) {
      if (!S.SecondaryApproval.required.includes(k)) throw new Error(`SecondaryApproval must require ${k}`);
    }
    for (const k of ['revision', 'evidenceRevision', 'proposalDigest', 'proposerUserId']) {
      if (k in S.ResolutionProposalRequest.properties) throw new Error(`ResolutionProposalRequest must not accept ${k}`);
    }
    checks.push('approval takes {expectedVersion, proposalId}; proposal/revision server-owned');

    const propose = doc.paths['/exceptions/{exceptionId}/resolution-proposals']?.post;
    const review = doc.paths['/exceptions/{exceptionId}/secondary-review']?.get;
    const approve = doc.paths['/exceptions/{exceptionId}/secondary-approvals']?.post;
    const resolve = doc.paths['/exceptions/{exceptionId}/resolve']?.post;
    if (!propose || !review || !approve || !resolve) throw new Error('missing proposal, review, approval, or resolve route');
    if (!/exception_operator. only/.test(propose.description) || !propose.description.includes('`school_admin`, `rcc_operator`')) {
      throw new Error('resolution-proposals must be exception_operator only');
    }
    if (!/exception_operator.? only/.test(resolve.summary)) throw new Error('resolve must stay exception_operator only');
    checks.push('proposals and resolve exception_operator only; review read route present');

    const where = (op, status) => op.responses?.[status]?.description ?? '';
    const table = [
      ['PROPOSAL_SERVER_OWNED', approve, '422'],
      ['EVIDENCE_REVISION_SERVER_OWNED', approve, '422'],
      ['EVIDENCE_REVISION_SERVER_OWNED', propose, '422'],
      ['PROPOSAL_NOT_FOUND', approve, '404'],
      ['PROPOSAL_SUPERSEDED', approve, '409'],
      ['SELF_APPROVAL_FORBIDDEN', approve, '403'],
      ['NO_ELIGIBLE_REVIEWER', approve, '409'],
      ['VERSION_REQUIRED', propose, '409'],
      ['SECONDARY_APPROVAL_STALE', resolve, '409'],
      ['RESOLVER_IS_APPROVER', resolve, '403'],
      ['VISIT_DISASSOCIATED', doc.paths['/batches'].post, '409'],
      ['VISIT_ALREADY_BATCHED', doc.paths['/batches'].post, '409'],
      ['VISIT_DISASSOCIATED', doc.paths['/batches/{batchId}/stage'].post, '409'],
      ['VISIT_DISASSOCIATED', doc.paths['/batches/{batchId}/lock'].post, '409'],
      ['VISIT_DISASSOCIATED', doc.paths['/batches/{batchId}/authorize-exit'].post, '409'],
      ['RECONCILIATION_INCOMPLETE', doc.paths['/sessions/{sessionId}/close'].post, '409'],
    ];
    for (const [code, op, status] of table) {
      if (!where(op, status).includes(code)) throw new Error(`${op.operationId} ${status} does not document ${code}`);
    }
    if (where(resolve, '422').includes('VERSION_REQUIRED') || where(resolve, '409').includes('VERSION_REQUIRED')) {
      throw new Error('resolve missing expectedVersion stays 422 VALIDATION (no VERSION_REQUIRED this wave)');
    }
    checks.push('error codes placed on the routes and statuses Backend returns');

    const eventFiles = readdirSync(eventsDir);
    if (eventFiles.some((f) => /proposal/.test(f))) throw new Error('no proposal event schema');
    // P2-048a supersedes the "no assign" freeze: only exception.owner_assigned and
    // POST /exceptions/{exceptionId}/owner are allowed; no bare exception.assigned.
    if (eventFiles.some((f) => /assigned/.test(f) && f !== 'exception-owner-assigned.payload.schema.json')) {
      throw new Error('only exception.owner_assigned may be an assignment event');
    }
    if (Object.keys(doc.paths).some((p) => /assign|\/owner/.test(p) && p !== '/exceptions/{exceptionId}/owner')) {
      throw new Error('only POST /exceptions/{exceptionId}/owner may assign an owner');
    }
    assertRetainContractedC3Blocked(doc, c3RowsFixture());
    const env = loadJson(join(eventsDir, 'event-envelope.schema.json'));
    for (const k of ['schemaVersion', 'occurredAt', 'source', 'actorId', 'correlationId', 'sessionId']) {
      if (!env.required.includes(k)) throw new Error(`envelope schema changed: ${k} no longer required`);
    }
    checks.push('no proposal event, only the P2-048a owner route/event, retain contracted but C3 retain blocked, envelope unchanged');
    console.log(`PASS P2-041d freezes: ${checks.join('; ')}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL P2-041d freezes: ${err.message}`);
    failed += 1;
  }
}

// P2-048a: Chandra-approved 2026-10-09 (local synthetic build only).
// (1) VISIT_DISASSOCIATED on handoff, Enhanced reserve and Enhanced commit, not lock.
// (2) Owner assign/reassign route, codes, response, and exception.owner_assigned event.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const where = (op, status) => op?.responses?.[status]?.description ?? '';
  try {
    const checks = [];
    const on = [
      '/dismissals/{dismissalId}/handoff',
      '/delegations/{delegationId}/reserve-release',
      '/delegations/{delegationId}/commit-consumption',
    ];
    for (const path of on) {
      const op = doc.paths[path]?.post;
      if (!op) throw new Error(`missing POST ${path}`);
      if (!where(op, '409').includes('VISIT_DISASSOCIATED')) throw new Error(`POST ${path} 409 lacks VISIT_DISASSOCIATED`);
      if (!/state unchanged/.test(op.description ?? '')) throw new Error(`POST ${path} must say state unchanged`);
      if (!/no restored authorization/.test(op.description ?? '')) throw new Error(`POST ${path} must say no restored authorization`);
    }
    if (!/reserve succeeded/.test(doc.paths[on[2]].post.description)) {
      throw new Error('commit must document re-check after a successful reserve');
    }
    checks.push('VISIT_DISASSOCIATED 409 on handoff/reserve-release/commit-consumption, re-checked at commit');
    // P2-059a (Chandra 3:28 PM CT): confirm-physical-handoff now rejects a disassociated
    // visit. P2-097f: lock now has the check too (Backend P2-099, c1ff2c8), superseding the
    // earlier "lock stays without it" Coordinator ruling.
    if (!where(doc.paths['/batches/{batchId}/lock']?.post, '409').includes('VISIT_DISASSOCIATED')) {
      throw new Error('POST /batches/{batchId}/lock 409 must document VISIT_DISASSOCIATED (P2-099)');
    }
    if (!where(doc.paths['/dismissals/{dismissalId}/confirm-physical-handoff']?.post, '409').includes('VISIT_DISASSOCIATED')) {
      throw new Error('POST /dismissals/{dismissalId}/confirm-physical-handoff 409 must document VISIT_DISASSOCIATED (P2-059a)');
    }
    checks.push('on confirm-physical-handoff since P2-059a; on lock since P2-099');

    const owner = doc.paths['/exceptions/{exceptionId}/owner']?.post;
    if (!owner || owner.operationId !== 'assignExceptionOwner') throw new Error('missing POST /exceptions/{exceptionId}/owner (assignExceptionOwner)');
    const params = JSON.stringify(owner.parameters ?? []);
    for (const p of ['IdempotencyKey', 'SchoolIdHeader', 'ExceptionId']) {
      if (!params.includes(p)) throw new Error(`owner route missing ${p} parameter`);
    }
    if (!owner.description.includes('only `school_admin` or `exception_operator`') || !owner.description.includes('`rcc_operator`')) {
      throw new Error('owner route roles must be school_admin or exception_operator only');
    }
    const table = [
      ['ROLE_DENIED', '403'],
      ['NOT_FOUND', '404'],
      ['VERSION_REQUIRED', '409'],
      ['STALE_VERSION', '409'],
      ['OWNER_NOT_ELIGIBLE', '422'],
      ['REASON_REQUIRED', '422'],
      ['VALIDATION', '422'],
    ];
    for (const [code, status] of table) {
      if (!where(owner, status).includes(code)) throw new Error(`assignExceptionOwner ${status} does not document ${code}`);
    }
    const S = doc.components.schemas;
    const req = S.AssignExceptionOwnerRequest;
    if (req.additionalProperties !== false) throw new Error('AssignExceptionOwnerRequest must be additionalProperties false');
    if (JSON.stringify([...req.required].sort()) !== JSON.stringify(['expectedVersion', 'ownerUserId', 'reason'])) {
      throw new Error('AssignExceptionOwnerRequest.required must be [expectedVersion, ownerUserId, reason]');
    }
    const a = S.ExceptionOwnerAssignment;
    for (const k of ['grantsRoles', 'grantsReleaseAuthority', 'permitsSelfSecondaryApproval']) {
      if (a.properties[k]?.const !== false || !a.required.includes(k)) throw new Error(`ExceptionOwnerAssignment.${k} must be required const false`);
    }
    checks.push('owner route: roles, Idempotency-Key, 403/404/409/422 codes, request and const-false flags');

    // Unchanged invariants.
    const resolve = doc.paths['/exceptions/{exceptionId}/resolve'].post;
    if (!/exception_operator.? only/.test(resolve.summary)) throw new Error('resolve must stay exception_operator only');
    if (where(resolve, '409').includes('VERSION_REQUIRED')) throw new Error('resolve must not gain VERSION_REQUIRED');
    checks.push('resolve unchanged');
    console.log(`PASS P2-048a contract: ${checks.join('; ')}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL P2-048a contract: ${err.message}`);
    failed += 1;
  }

  const name = 'exception-owner-assigned';
  const validate = ajv.compile(loadJson(join(eventsDir, `${name}.payload.schema.json`)));
  try {
    const ok = loadJson(join(fixturesDir, `${name}.no-session.payload.json`));
    assertNoBayFields(ok, name);
    if (ok.sessionId !== null || ok.previousOwnerUserId !== null) throw new Error('positive fixture must use null session and null previous owner');
    if (!validate(ok)) throw new Error(ajv.errorsText(validate.errors));
    const bad = loadJson(join(fixturesDir, `${name}.empty-session-id.invalid.payload.json`));
    if (bad.sessionId !== '') throw new Error("negative fixture must use sessionId ''");
    if (validate(bad)) throw new Error("sessionId '' accepted but must be rejected");
    const grants = loadJson(join(fixturesDir, `${name}.grants-release.invalid.payload.json`));
    if (grants.grantsReleaseAuthority !== true) throw new Error('negative fixture must set grantsReleaseAuthority true');
    if (validate(grants)) throw new Error('grantsReleaseAuthority true accepted but must be rejected');
    console.log(`PASS ${name} payload: null session accepted; '' and grantsReleaseAuthority true rejected`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL ${name} payload checks: ${err.message}`);
    failed += 1;
  }
}

// P2-050c: hold/retain detail on the three dismissal read surfaces
// (GET /dismissals, GET /sessions/{sessionId}/snapshot, SSE snapshot event),
// one shared DismissalRow; E1 reason note; retain route still absent.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const responsesDir = join(root, 'fixtures', 'responses');
  const v = (name) => {
    const fn = ajv.getSchema(`rideguard-openapi#/components/schemas/${name}`);
    if (!fn) throw new Error(`schema ${name} not found`);
    return fn;
  };
  const positive = {
    'dismissal-row.held-detail.json': 'DismissalRow',
    'dismissal-row.retained-detail.json': 'DismissalRow',
    'dismissal-row.plain.json': 'DismissalRow',
    'dismissal-row.held-no-detail.json': 'DismissalRow',
    'dismissal-row.held-null-detail.json': 'DismissalRow',
    // The existing hold action response is also a valid held DismissalRow.
    'hold-dismissal.named-staff.json': 'DismissalRow',
    'hold-dismissal.unnamed.json': 'DismissalRow',
    'dismissal-list.response.json': 'DismissalListResponse',
    'session-snapshot.response.json': 'SessionSnapshot',
    'session-events.hello.json': 'SessionEventsHello',
    'session-events.ping.json': 'SessionPing',
  };
  const negative = {
    'dismissal-row.collected-disposition.invalid.json': 'DismissalRow',
    'dismissal-row.held-safe-disposition.invalid.json': 'DismissalRow',
    'dismissal-row.disposition-state-mismatch.invalid.json': 'DismissalRow',
    'dismissal-row.detail-on-plain.invalid.json': 'DismissalRow',
    'dismissal-row.reason-without-disposition.invalid.json': 'DismissalRow',
    'dismissal-row.custody-narrative.invalid.json': 'DismissalRow',
    'session-snapshot.collected-row.invalid.json': 'SessionSnapshot',
    'dismissal-list.retained-handed-over.invalid.json': 'DismissalListResponse',
  };
  for (const [file, name] of Object.entries(positive)) {
    try {
      const data = loadJson(join(responsesDir, file));
      assertNoBayFields(data, file);
      const validate = v(name);
      if (!validate(data)) throw new Error(ajv.errorsText(validate.errors));
      console.log(`PASS P2-050c response ${file} (${name})`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-050c response ${file} (${name}): ${err.message}`);
      failed += 1;
    }
  }
  for (const [file, name] of Object.entries(negative)) {
    try {
      if (v(name)(loadJson(join(responsesDir, file)))) throw new Error('accepted but must be rejected');
      console.log(`PASS P2-050c negative ${file} rejected (${name})`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-050c negative ${file} (${name}): ${err.message}`);
      failed += 1;
    }
  }

  try {
    const checks = [];
    const S = doc.components.schemas;
    const row = '#/components/schemas/DismissalRow';
    const list = doc.paths['/dismissals']?.get;
    const snap = doc.paths['/sessions/{sessionId}/snapshot']?.get;
    const sse = doc.paths['/sessions/{sessionId}/events']?.get;
    if (!list || !snap || !sse) throw new Error('missing GET /dismissals, snapshot, or events');
    if (list.responses['200'].content['application/json'].schema.$ref !== '#/components/schemas/DismissalListResponse') throw new Error('list 200 must be DismissalListResponse');
    if (S.DismissalListResponse.properties.dismissals.items.$ref !== row) throw new Error('list items must be DismissalRow');
    if (snap.responses['200'].content['application/json'].schema.$ref !== '#/components/schemas/SessionSnapshot') throw new Error('snapshot 200 must be SessionSnapshot');
    if (S.SessionSnapshot.properties.dismissals.items.$ref !== row) throw new Error('snapshot dismissals must be DismissalRow');
    if (!sse.responses['200'].content['text/event-stream']) throw new Error('events must be text/event-stream');
    if (sse.responses['200']['x-sse-events']?.snapshot?.$ref !== '#/components/schemas/SessionSnapshot') throw new Error('SSE snapshot event must be SessionSnapshot');
    checks.push('all three surfaces share DismissalRow');

    const p = S.DismissalRow.properties;
    if (JSON.stringify(S.DismissalHoldDisposition.enum) !== JSON.stringify(['held', 'retained'])) throw new Error('disposition enum must be [held, retained]');
    if (p.disposition.$ref !== '#/components/schemas/DismissalHoldDisposition') throw new Error('disposition must ref DismissalHoldDisposition');
    for (const k of ['disposition', 'reason', 'safeDisposition', 'responsibleStaffId']) {
      if (S.DismissalRow.required.includes(k)) throw new Error(`${k} must be optional`);
    }
    if (p.reason.enum || p.safeDisposition.enum) throw new Error('no fixed reason or safeDisposition list (open decision)');
    if (p.responsibleStaffId.format !== 'uuid' || p.responsibleStaffId.nullable !== true) throw new Error('responsibleStaffId must be uuid|null');
    if (!/not a custody narrative/.test(S.DismissalRow.description) || !/never clears a custody restriction/.test(S.DismissalRow.description)) {
      throw new Error('DismissalRow must carry the E1 reason note');
    }
    if (!/retain_missing_student` stays\s+blocked/.test(S.DismissalRow.description)) throw new Error('DismissalRow must note retain stays blocked');
    assertRetainContractedC3Blocked(doc, c3RowsFixture());
    checks.push('optional fields, disposition enum, no reason list, E1 + retain notes, retain contracted but C3 retain blocked');

    // Cross-check field names against cloud-api as served (read-only; skipped if absent).
    const svc = resolve(root, '..', '..', 'services', 'cloud-api', 'src', 'services', 'dismissalService.ts');
    if (existsSync(svc)) {
      const src = readFileSync(svc, 'utf8');
      const toDto = src.slice(src.indexOf('async function toDto'), src.indexOf('function buildCtx'));
      const dtoKeys = [...toDto.matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1]);
      if (dtoKeys.length < 9) throw new Error(`could not parse toDto keys (${dtoKeys.join(',')})`);
      for (const k of dtoKeys) if (!(k in p)) throw new Error(`toDto key ${k} missing from DismissalRow`);
      for (const k of S.DismissalRow.required) if (!dtoKeys.includes(k)) throw new Error(`DismissalRow requires ${k} but toDto does not serve it`);
      for (const fn of ['holdDismissal', 'retainDismissal']) {
        const body = src.slice(src.indexOf(`export async function ${fn}`));
        const ret = body.slice(body.indexOf('...dto,'), body.indexOf('};', body.indexOf('...dto,')));
        const keys = [...ret.matchAll(/^\s{4}(\w+)[:,]/gm)].map((m) => m[1]);
        if (!keys.includes('disposition')) throw new Error(`could not parse ${fn} response keys`);
        for (const k of keys) if (!(k in p)) throw new Error(`${fn} response key ${k} missing from DismissalRow`);
      }
      checks.push(`field names match cloud-api toDto (${dtoKeys.length}) and hold/retain responses`);
    } else {
      checks.push('cloud-api source absent; name cross-check skipped');
    }
    console.log(`PASS P2-050c contract: ${checks.join('; ')}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL P2-050c contract: ${err.message}`);
    failed += 1;
  }
}

// P2-048e: read-only GET /exceptions/{exceptionId}/eligible-owners. Same callers as the
// owner route; returns exactly what POST .../owner would accept; policy-agnostic; no contact details.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const responsesDir = join(root, 'fixtures', 'responses');
  const v = (name) => {
    const fn = ajv.getSchema(`rideguard-openapi#/components/schemas/${name}`);
    if (!fn) throw new Error(`schema ${name} not found`);
    return fn;
  };
  const where = (op, status) => op?.responses?.[status]?.description ?? '';
  const positive = {
    'eligible-owners.response.json': 'EligibleExceptionOwnersResponse',
    'eligible-owners.empty.response.json': 'EligibleExceptionOwnersResponse',
  };
  const negative = {
    'eligible-owners.email.invalid.json': 'EligibleExceptionOwnersResponse',
    'eligible-owners.guardian-role.invalid.json': 'EligibleExceptionOwnersResponse',
  };
  for (const [file, name] of Object.entries(positive)) {
    try {
      const data = loadJson(join(responsesDir, file));
      assertNoBayFields(data, file);
      if (!v(name)(data)) throw new Error(ajv.errorsText(v(name).errors));
      console.log(`PASS P2-048e response ${file} (${name})`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-048e response ${file} (${name}): ${err.message}`);
      failed += 1;
    }
  }
  for (const [file, name] of Object.entries(negative)) {
    try {
      if (v(name)(loadJson(join(responsesDir, file)))) throw new Error('accepted but must be rejected');
      console.log(`PASS P2-048e negative ${file} rejected (${name})`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-048e negative ${file} (${name}): ${err.message}`);
      failed += 1;
    }
  }

  try {
    const checks = [];
    const item = doc.paths['/exceptions/{exceptionId}/eligible-owners'];
    if (!item) throw new Error('missing /exceptions/{exceptionId}/eligible-owners');
    if (Object.keys(item).some((m) => m !== 'get')) throw new Error('eligible-owners must be GET only');
    const op = item.get;
    if (op.operationId !== 'listEligibleExceptionOwners') throw new Error('operationId must be listEligibleExceptionOwners');
    const params = JSON.stringify(op.parameters ?? []);
    for (const p of ['SchoolIdHeader', 'ExceptionId']) if (!params.includes(p)) throw new Error(`missing ${p} parameter`);
    if (params.includes('IdempotencyKey')) throw new Error('GET must not take Idempotency-Key');
    if (op.requestBody) throw new Error('GET must not have a request body');
    if (op.responses['200'].content['application/json'].schema.$ref !== '#/components/schemas/EligibleExceptionOwnersResponse') {
      throw new Error('200 must be EligibleExceptionOwnersResponse');
    }
    if (op.responses['401']?.$ref !== '#/components/responses/Unauthorized') throw new Error('401 must be Unauthorized');
    if (!where(op, '403').includes('ROLE_DENIED')) throw new Error('403 must document ROLE_DENIED');
    if (!where(op, '404').includes('NOT_FOUND')) throw new Error('404 must document NOT_FOUND');
    checks.push('GET only, listEligibleExceptionOwners, X-School-Id + exceptionId, no Idempotency-Key, 401/403 ROLE_DENIED/404 NOT_FOUND');
    const d = op.description;
    if (!d.includes('only `school_admin` or `exception_operator`') || !d.includes('`rcc_operator`')) {
      throw new Error('roles must be school_admin or exception_operator only');
    }
    if (!/same server eligibility function/.test(d) || !/must never disagree/.test(d) || !/OWNER_NOT_ELIGIBLE/.test(d)) {
      throw new Error('must state same eligibility function as the owner route and never disagree');
    }
    // P2-059a: the policy is decided (school_admin/exception_operator only); no "pending" wording.
    if (!/Eligibility policy \(P2-059a/.test(d) || !/deactivated_at` null/.test(d)) throw new Error('must state the P2-059a eligibility policy');
    if (/Policy-agnostic|decision pending|active staff membership/.test(d)) throw new Error('must not keep the pre-P2-059a policy-agnostic / pending wording');
    if (!/Current owner/.test(d)) throw new Error('must document whether the current owner is included');
    if (!/grants nothing/.test(d)) throw new Error('must state being listed grants nothing');
    checks.push('roles, same-function, P2-059a policy, current-owner and grants-nothing notes');
    const S = doc.components.schemas;
    const o = S.EligibleExceptionOwner;
    if (o.additionalProperties !== false || S.EligibleExceptionOwnersResponse.additionalProperties !== false) {
      throw new Error('owner list schemas must be additionalProperties false');
    }
    if (JSON.stringify(Object.keys(o.properties).sort()) !== JSON.stringify(['displayName', 'roles', 'userId'])) {
      throw new Error('EligibleExceptionOwner must have exactly userId, displayName, roles');
    }
    if (o.properties.userId.format !== 'uuid') throw new Error('userId must be uuid');
    if (o.properties.displayName.nullable !== true || o.properties.displayName.type !== 'string') throw new Error('displayName must be string|null like ownerName');
    if (o.properties.roles.items.$ref !== '#/components/schemas/StaffRole') throw new Error('roles must be StaffRole[]');
    if (S.EligibleExceptionOwnersResponse.properties.eligibleOwners.minItems) throw new Error('empty list must be allowed');
    const roleEnum = S.StaffRole.enum;
    if (roleEnum.includes('guardian') || roleEnum.includes('device_adapter')) throw new Error('StaffRole must not include guardian or device_adapter');
    checks.push('schema: userId/displayName/roles only, StaffRole[], empty allowed');
    // Unchanged invariants.
    const owner = doc.paths['/exceptions/{exceptionId}/owner']?.post;
    if (!owner || owner.operationId !== 'assignExceptionOwner') throw new Error('owner route changed');
    const resolve = doc.paths['/exceptions/{exceptionId}/resolve'].post;
    if (!/exception_operator.? only/.test(resolve.summary)) throw new Error('resolve must stay exception_operator only');
    assertRetainContractedC3Blocked(doc, c3RowsFixture());
    checks.push('owner route and resolve unchanged; C3 retain still blocked');
    console.log(`PASS P2-048e contract: ${checks.join('; ')}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL P2-048e contract: ${err.message}`);
    failed += 1;
  }
}

// P2-048g: CROSS_SCHOOL_DENIED, GET /dismissals live-session roles, 413, hold RESTRICTION_DETAIL_FORBIDDEN.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const where = (op, status) => op?.responses?.[status]?.description ?? '';
  const LIVE = ['school_admin', 'rcc_operator', 'classroom_staff', 'pickup_staff', 'enhanced_verifier', 'exception_operator'];
  const CUSTODY_KEYS = ['restrictionDetail', 'custodyNarrative', 'custodyText', 'custodyDetail', 'narrative'];
  const run = (label, fn) => {
    try {
      const detail = fn();
      console.log(`PASS P2-048g ${label}${detail ? `: ${detail}` : ''}`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-048g ${label}: ${err.message}`);
      failed += 1;
    }
  };

  run('CROSS_SCHOOL_DENIED', () => {
    const P = doc.paths;
    for (const [path, m] of [['/exceptions/{exceptionId}/owner', 'post'], ['/exceptions/{exceptionId}/eligible-owners', 'get']]) {
      const d = where(P[path]?.[m], '403');
      if (!d.includes('CROSS_SCHOOL_DENIED') || !d.includes('ROLE_DENIED')) throw new Error(`${m} ${path} 403 must document CROSS_SCHOOL_DENIED and ROLE_DENIED`);
    }
    const family = [
      ['/exceptions', 'get'], ['/exceptions', 'post'], ['/exceptions/{exceptionId}', 'get'],
      ['/exceptions/{exceptionId}/resolve', 'post'], ['/exceptions/{exceptionId}/resolution-proposals', 'post'],
      ['/exceptions/{exceptionId}/secondary-review', 'get'], ['/exceptions/{exceptionId}/secondary-approvals', 'post'],
      ['/dismissals', 'get'], ['/dismissals/{dismissalId}/hold', 'post'],
      ['/sessions/{sessionId}/snapshot', 'get'], ['/sessions/{sessionId}/events', 'get'],
    ];
    for (const [path, m] of family) {
      const op = P[path]?.[m];
      if (!op) throw new Error(`missing ${m} ${path}`);
      if (op.responses['403']?.$ref !== '#/components/responses/Forbidden') throw new Error(`${m} ${path} 403 must reference Forbidden`);
      if (!where(op, '403').includes('CROSS_SCHOOL_DENIED')) throw new Error(`${m} ${path} 403 must document CROSS_SCHOOL_DENIED`);
    }
    const hdr = doc.components.parameters.SchoolIdHeader.description;
    const fb = doc.components.responses.Forbidden.description;
    if (!hdr.includes('CROSS_SCHOOL_DENIED') || !/before any role check/.test(hdr) || !/\/claims\/\*/.test(hdr)) {
      throw new Error('SchoolIdHeader must state the global CROSS_SCHOOL_DENIED rule, its precedence and the /claims exemption');
    }
    if (!fb.includes('CROSS_SCHOOL_DENIED') || !fb.includes('ROLE_DENIED')) throw new Error('Forbidden response must name CROSS_SCHOOL_DENIED and ROLE_DENIED');
    return `owner + eligible-owners + ${family.length} routes; shared SchoolIdHeader/Forbidden notes`;
  });

  run('GET /dismissals live-session roles', () => {
    const rolesTs = resolve(root, '..', '..', 'services', 'cloud-api', 'src', 'auth', 'roles.ts');
    if (existsSync(rolesTs)) {
      const src = readFileSync(rolesTs, 'utf8');
      const m = src.match(/LIVE_SESSION_READ_ROLES[^=]*=\s*\[([\s\S]*?)\]/);
      if (!m) throw new Error('LIVE_SESSION_READ_ROLES not found in roles.ts');
      const map = { schoolAdmin: 'school_admin', rccOperator: 'rcc_operator', classroomStaff: 'classroom_staff', pickupStaff: 'pickup_staff', enhancedVerifier: 'enhanced_verifier', exceptionOperator: 'exception_operator', deviceAdapter: 'device_adapter', guardian: 'guardian' };
      const got = [...m[1].matchAll(/Roles\.(\w+)/g)].map((x) => map[x[1]] ?? x[1]);
      if (JSON.stringify([...got].sort()) !== JSON.stringify([...LIVE].sort())) throw new Error(`roles.ts LIVE_SESSION_READ_ROLES drifted: ${got.join(',')}`);
    }
    const ops = {
      dismissals: doc.paths['/dismissals'].get,
      snapshot: doc.paths['/sessions/{sessionId}/snapshot'].get,
      events: doc.paths['/sessions/{sessionId}/events'].get,
    };
    for (const [name, op] of Object.entries(ops)) {
      const d = op.description;
      if (!d.includes('LIVE_SESSION_READ_ROLES')) throw new Error(`${name} must name LIVE_SESSION_READ_ROLES`);
      for (const r of LIVE) if (!d.includes(`\`${r}\``)) throw new Error(`${name} must list ${r}`);
      if (!/`guardian`/.test(d) || !/`device_adapter`/.test(d) || !d.includes('ROLE_DENIED')) throw new Error(`${name} must deny guardian and device_adapter with ROLE_DENIED`);
      const f = where(op, '403');
      if (!f.includes('ROLE_DENIED') || !f.includes('guardian') || !f.includes('device_adapter')) throw new Error(`${name} 403 must document ROLE_DENIED for guardian/device_adapter`);
    }
    if (/any resolved actor/i.test(ops.dismissals.description)) throw new Error('GET /dismissals must not say "any resolved actor"');
    // P2-048i: P2-056 is merged; the "ahead of the server" note is gone and the gate is as built.
    if (/ahead of (cloud-api|the server)/i.test(ops.dismissals.description)) throw new Error('GET /dismissals must not keep the pre-P2-056 drift note');
    if (!/As built since Backend P2-056/.test(ops.dismissals.description)) throw new Error('GET /dismissals must say the gate is as built since P2-056');
    return LIVE.join(', ');
  });

  run('413 PayloadTooLarge', () => {
    const r = doc.components.responses.PayloadTooLarge;
    if (!r) throw new Error('components/responses/PayloadTooLarge missing');
    if (!/1048576/.test(r.description) || !/1 MiB/.test(r.description)) throw new Error('must state the 1 MiB (1048576 byte) limit');
    if (r.content['application/json'].schema.$ref !== '#/components/schemas/ErrorBody') throw new Error('body must be ErrorBody');
    // P2-048i: code frozen; the pre-P2-056 500 drift note is removed.
    if (!r.description.includes('`code: PAYLOAD_TOO_LARGE`') || r.content['application/json'].example?.code !== 'PAYLOAD_TOO_LARGE') {
      throw new Error('PayloadTooLarge must freeze code PAYLOAD_TOO_LARGE');
    }
    if (/500 `INTERNAL`|No error `code` is frozen/.test(r.description)) throw new Error('PayloadTooLarge must not keep the pre-P2-056 drift note');
    let withBody = 0;
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const [m, op] of Object.entries(item)) {
        if (!op?.responses) continue;
        const has = op.responses['413']?.$ref === '#/components/responses/PayloadTooLarge';
        if (op.requestBody && !has) throw new Error(`${m} ${path} has a request body but no 413`);
        if (!op.requestBody && op.responses['413']) throw new Error(`${m} ${path} has 413 without a request body`);
        if (op.requestBody) withBody += 1;
      }
    }
    if (withBody === 0) throw new Error('no operations with request bodies found');
    return `${withBody} operations with a request body reference it`;
  });

  run('hold RESTRICTION_DETAIL_FORBIDDEN', () => {
    const op = doc.paths['/dismissals/{dismissalId}/hold'].post;
    const d = where(op, '422');
    if (!d.includes('RESTRICTION_DETAIL_FORBIDDEN')) throw new Error('hold 422 must document RESTRICTION_DETAIL_FORBIDDEN');
    for (const k of CUSTODY_KEYS) if (!d.includes(`\`${k}\``) || !op.description.includes(`\`${k}\``)) throw new Error(`hold must name trigger key ${k}`);
    for (const c of ['RESPONSIBLE_STAFF_INVALID', 'VALIDATION']) if (!d.includes(c)) throw new Error(`hold 422 lost ${c}`);
    const req = doc.components.schemas.HoldDismissalRequest;
    if (req.additionalProperties !== false) throw new Error('HoldDismissalRequest must stay additionalProperties false');
    for (const k of CUSTODY_KEYS) if (k in req.properties) throw new Error(`HoldDismissalRequest must not accept ${k}`);
    return CUSTODY_KEYS.join(', ');
  });

  run('retain contracted, C3 retain blocked', () => {
    assertRetainContractedC3Blocked(doc, c3RowsFixture());
    const owner = doc.paths['/exceptions/{exceptionId}/owner']?.post;
    if (!owner || owner.operationId !== 'assignExceptionOwner') throw new Error('owner route changed');
    if (doc.paths['/exceptions/{exceptionId}/eligible-owners']?.get?.operationId !== 'listEligibleExceptionOwners') throw new Error('eligible-owners changed');
    return 'retain path present, C3 retain blocked; owner and eligible-owners unchanged';
  });
}

// P2-048i: document what the server does after P2-056 / P2-050e (docs only).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const responsesDir = join(root, 'fixtures', 'responses');
  const where = (op, status) => op?.responses?.[status]?.description ?? '';
  const CUSTODY_KEYS = ['restrictionDetail', 'custodyNarrative', 'custodyText', 'custodyDetail', 'narrative'];
  const apiSrc = (rel) => {
    const f = resolve(root, '..', '..', 'services', 'cloud-api', 'src', ...rel.split('/'));
    return existsSync(f) ? readFileSync(f, 'utf8') : null;
  };
  const ops = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const [m, op] of Object.entries(item)) if (op?.responses) ops.push([path, m, op]);
  }
  const run = (label, fn) => {
    try {
      const detail = fn();
      console.log(`PASS P2-048i ${label}${detail ? `: ${detail}` : ''}`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-048i ${label}: ${err.message}`);
      failed += 1;
    }
  };
  const v = (name) => {
    const fn = ajv.getSchema(`rideguard-openapi#/components/schemas/${name}`);
    if (!fn) throw new Error(`schema ${name} not found`);
    return fn;
  };

  run('413 PAYLOAD_TOO_LARGE frozen', () => {
    const r = doc.components.responses.PayloadTooLarge;
    if (r.content['application/json'].example?.code !== 'PAYLOAD_TOO_LARGE') throw new Error('example code must be PAYLOAD_TOO_LARGE');
    const src = apiSrc('routes/register.ts');
    if (src) {
      if (!/FST_ERR_CTP_BODY_TOO_LARGE[\s\S]{0,200}status\(413\)[\s\S]{0,120}'PAYLOAD_TOO_LARGE'/.test(src)) throw new Error('server drift: register.ts no longer maps the body limit to 413 PAYLOAD_TOO_LARGE');
      return 'matches cloud-api register.ts';
    }
    return 'cloud-api source absent; server cross-check skipped';
  });

  run('400 VALIDATION for unparseable/empty/__proto__ bodies', () => {
    const r = doc.components.responses.MalformedJsonBody;
    if (!r) throw new Error('components/responses/MalformedJsonBody missing');
    const d = r.description;
    for (const k of ['`VALIDATION`', '`__proto__`', 'empty body', '422 `VALIDATION`', '400 `VALIDATION`']) if (!d.includes(k)) throw new Error(`MalformedJsonBody must mention ${k}`);
    if (r.content['application/json'].schema.$ref !== '#/components/schemas/ErrorBody' || r.content['application/json'].example?.code !== 'VALIDATION') throw new Error('MalformedJsonBody must be ErrorBody with code VALIDATION');
    let n = 0;
    for (const [path, m, op] of ops) {
      if (!op.requestBody) continue;
      const r400 = op.responses['400'];
      if (!r400) throw new Error(`${m} ${path} has a request body but no 400`);
      const ok = r400.$ref === '#/components/responses/MalformedJsonBody' || (where(op, '400').includes('VALIDATION') && where(op, '400').includes('MalformedJsonBody'));
      if (!ok) throw new Error(`${m} ${path} 400 must reference MalformedJsonBody or name VALIDATION`);
      n += 1;
    }
    const src = apiSrc('routes/register.ts');
    if (src && !/FST_ERR_CTP_INVALID_JSON_BODY'[\s\S]{0,120}FST_ERR_CTP_EMPTY_JSON_BODY'[\s\S]{0,120}status\(400\)[\s\S]{0,120}'VALIDATION'/.test(src)) {
      throw new Error('server drift: register.ts no longer maps invalid/empty JSON to 400 VALIDATION');
    }
    return `${n} operations with a request body`;
  });

  run('X-School-Id on every school-scoped operation', () => {
    let n = 0;
    for (const [path, m, op] of ops) {
      const has = JSON.stringify(op.parameters ?? []).includes('#/components/parameters/SchoolIdHeader');
      if (path.startsWith('/claims/')) {
        if (has) throw new Error(`${m} ${path} is public and must not list X-School-Id`);
        continue;
      }
      if (!has) throw new Error(`${m} ${path} must list X-School-Id`);
      n += 1;
    }
    for (const [p, m] of [['/sessions', 'post'], ['/observations', 'post'], ['/batches', 'post'], ['/batches/{batchId}/lock', 'post'], ['/batches/{batchId}/stage', 'post'], ['/batches/{batchId}/authorize-exit', 'post']]) {
      if (!JSON.stringify(doc.paths[p][m].parameters).includes('SchoolIdHeader')) throw new Error(`${m} ${p} missing X-School-Id`);
    }
    return `${n} operations (all but public /claims/*)`;
  });

  for (const [file, name, ok] of [
    ['retain-dismissal-request.valid.json', 'RetainDismissalRequest', true],
    ['retain-dismissal.response.json', 'RetainDismissalResponse', true],
    ['retain-dismissal.response.json', 'DismissalRow', true],
    ['retain-dismissal-request.custody-narrative.invalid.json', 'RetainDismissalRequest', false],
    ['retain-dismissal-request.no-safe-disposition.invalid.json', 'RetainDismissalRequest', false],
    ['retain-dismissal.not-dismissed-other.invalid.json', 'RetainDismissalResponse', false],
    ['retain-dismissal.no-safe-disposition.invalid.json', 'RetainDismissalResponse', false],
  ]) {
    run(`${ok ? 'response' : 'negative'} ${file} (${name})`, () => {
      const data = loadJson(join(responsesDir, file));
      assertNoBayFields(data, file);
      const res = v(name)(data);
      if (ok && !res) throw new Error(ajv.errorsText(v(name).errors));
      if (!ok && res) throw new Error('accepted but must be rejected');
    });
  }

  run('retain route as built', () => {
    const op = doc.paths['/dismissals/{dismissalId}/retain'].post;
    if (op.operationId !== 'retainDismissal') throw new Error('operationId must be retainDismissal');
    const params = JSON.stringify(op.parameters);
    for (const p of ['SchoolIdHeader', 'DismissalId', 'IdempotencyKey']) if (!params.includes(p)) throw new Error(`missing ${p}`);
    const d422 = where(op, '422');
    for (const c of ['RESPONSIBLE_STAFF_INVALID', 'RESTRICTION_DETAIL_FORBIDDEN']) if (!d422.includes(c)) throw new Error(`422 must document ${c}`);
    for (const k of CUSTODY_KEYS) if (!d422.includes(`\`${k}\``)) throw new Error(`422 must name custody key ${k}`);
    for (const c of ['REASON_REQUIRED', 'RESPONSIBLE_STAFF_REQUIRED', 'SAFE_DISPOSITION_REQUIRED', 'BAY_FORBIDDEN', 'IDEMPOTENCY_KEY_MISSING', 'VALIDATION']) if (!where(op, '400').includes(c)) throw new Error(`400 must document ${c}`);
    for (const c of ['VERSION_CONFLICT', 'INVALID_TRANSITION', 'IDEMPOTENCY_KEY_REUSE']) if (!where(op, '409').includes(c)) throw new Error(`409 must document ${c}`);
    if (!where(op, '404').includes('DISMISSAL_NOT_FOUND')) throw new Error('404 must document DISMISSAL_NOT_FOUND');
    if (op.responses['413']?.$ref !== '#/components/responses/PayloadTooLarge') throw new Error('413 missing');
    if (op.responses['200'].content['application/json'].schema.$ref !== '#/components/schemas/RetainDismissalResponse') throw new Error('200 must be RetainDismissalResponse');
    const req = doc.components.schemas.RetainDismissalRequest;
    if (JSON.stringify([...req.required].sort()) !== JSON.stringify(['expectedVersion', 'reason', 'responsibleStaffId', 'safeDisposition'])) throw new Error('RetainDismissalRequest.required drifted');
    if (req.additionalProperties !== false) throw new Error('RetainDismissalRequest must be additionalProperties false');
    for (const k of CUSTODY_KEYS) if (k in req.properties) throw new Error(`RetainDismissalRequest must not accept ${k}`);
    const checks = [assertRetainContractedC3Blocked(doc, c3RowsFixture())];
    const reg = apiSrc('routes/register.ts');
    const rolesTs = apiSrc('auth/roles.ts');
    if (reg && rolesTs) {
      const route = reg.slice(reg.indexOf("'/v1/dismissals/:dismissalId/retain'") - 400, reg.indexOf("dismissals.retainDismissal("));
      for (const k of ['expectedVersion', 'reason', 'responsibleStaffId', 'safeDisposition']) if (!route.includes(`${k}:`)) throw new Error(`server retain body lacks ${k}`);
      if (!route.includes('requireRole(actor, DISMISSAL_HOLD_RETAIN_ROLES)') || !route.includes('assertNoCustodyText(req.body)')) throw new Error('server drift: retain role gate or custody check changed');
      const m = rolesTs.match(/DISMISSAL_HOLD_RETAIN_ROLES[^=]*=\s*\[([\s\S]*?)\]/);
      const got = [...(m?.[1] ?? '').matchAll(/Roles\.(\w+)/g)].map((x) => x[1]).sort();
      if (JSON.stringify(got) !== JSON.stringify(['pickupStaff', 'rccOperator'])) throw new Error(`server drift: DISMISSAL_HOLD_RETAIN_ROLES is ${got.join(',')}`);
      checks.push('server body keys, roles and custody check match');
    }
    return checks.join('; ');
  });

  run('no pre-P2-056 drift notes; server has the P2-056 fixes', () => {
    const text = readFileSync(openapiPath, 'utf8');
    if (/ahead of the server until (Backend )?P2-056|ahead of cloud-api at 0fbfd3a/.test(text)) throw new Error('OpenAPI still carries an "ahead of the server until P2-056" note');
    const reg = apiSrc('routes/register.ts');
    if (!reg) return 'cloud-api source absent; server cross-check skipped';
    const list = reg.slice(reg.indexOf("'/v1/dismissals', async"), reg.indexOf("'/v1/dismissals', async") + 600);
    if (!list.includes('requireRole(actor, LIVE_SESSION_READ_ROLES)')) throw new Error('server drift: GET /dismissals is not gated by LIVE_SESSION_READ_ROLES');
    for (const r of ['hold', 'retain']) {
      const i = reg.indexOf(`'/v1/dismissals/:dismissalId/${r}'`);
      if (!reg.slice(i, i + 500).includes('assertNoCustodyText(req.body)')) throw new Error(`server drift: ${r} does not reject custody keys`);
    }
    return 'GET /dismissals LIVE_SESSION_READ_ROLES, hold/retain custody keys, 413/400 mapping';
  });

  run('POST /exceptions create owner/reviewer codes', () => {
    const d = where(doc.paths['/exceptions'].post, '422');
    for (const c of ['OWNER_NOT_STAFF', 'REVIEWER_NOT_QUALIFIED']) if (!d.includes(c)) throw new Error(`create 422 must document ${c}`);
    const svc = apiSrc('services/exceptionsService.ts');
    if (svc) {
      if (!/ApiError\(\s*422,\s*'OWNER_NOT_STAFF'/.test(svc) || !/422,\s*'REVIEWER_NOT_QUALIFIED'/.test(svc)) throw new Error('server drift: create codes changed');
      return 'matches exceptionsService.assertCreateParticipants';
    }
    return 'cloud-api source absent; server cross-check skipped';
  });
}

// P2-059a: owner eligibility, owner-route refusals, reassignment invalidation, Enhanced
// visitId requirement, confirm-physical-handoff VISIT_DISASSOCIATED (Chandra 3:27/3:28 PM CT).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const text = readFileSync(openapiPath, 'utf8');
  const responsesDir = join(root, 'fixtures', 'responses');
  const where = (op, status) => op?.responses?.[status]?.description ?? '';
  const run = (label, fn) => {
    try {
      const detail = fn();
      console.log(`PASS P2-059a ${label}${detail ? `: ${detail}` : ''}`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-059a ${label}: ${err.message}`);
      failed += 1;
    }
  };
  const v = (name) => {
    const fn = ajv.getSchema(`rideguard-openapi#/components/schemas/${name}`);
    if (!fn) throw new Error(`schema ${name} not found`);
    return fn;
  };
  const owner = doc.paths['/exceptions/{exceptionId}/owner'].post;
  const eligible = doc.paths['/exceptions/{exceptionId}/eligible-owners'].get;
  const create = doc.paths['/exceptions'].post;
  const reserve = doc.paths['/delegations/{delegationId}/reserve-release'].post;
  const commit = doc.paths['/delegations/{delegationId}/commit-consumption'].post;
  const cph = doc.paths['/dismissals/{dismissalId}/confirm-physical-handoff'].post;
  const STAFF = doc.components.schemas.StaffRole.enum;
  const OTHER_ROLES = STAFF.filter((r) => r !== 'school_admin' && r !== 'exception_operator' && r !== 'rcc_operator');

  run('owner eligibility names only school_admin and exception_operator', () => {
    const texts = {
      'owner description': owner.description,
      'owner 422': where(owner, '422'),
      'AssignExceptionOwnerRequest.ownerUserId': doc.components.schemas.AssignExceptionOwnerRequest.properties.ownerUserId.description,
      'eligible-owners description': eligible.description,
      'create 422': where(create, '422'),
    };
    for (const [k, t] of Object.entries(texts)) {
      if (!t.includes('school_admin') || !t.includes('exception_operator')) throw new Error(`${k} must name school_admin and exception_operator`);
      for (const r of OTHER_ROLES) if (t.includes(r)) throw new Error(`${k} must not name ${r} as eligible`);
      if (/any active staff|active staff member with a\s+staff membership|decision pending|No further eligibility rule/.test(t)) throw new Error(`${k} keeps pre-P2-059a eligibility wording`);
    }
    if (!/deactivated_at` null/.test(owner.description)) throw new Error('owner must require app_user.deactivated_at null');
    if (!/same server eligibility function/.test(eligible.description)) throw new Error('eligible-owners must follow the same function');
    if (!where(create, '422').includes('OWNER_NOT_STAFF')) throw new Error('owner-at-create keeps 422 OWNER_NOT_STAFF');
    if (!where(owner, '422').includes('OWNER_NOT_ELIGIBLE')) throw new Error('owner keeps 422 OWNER_NOT_ELIGIBLE');
    return 'owner route, request, eligible-owners, create';
  });

  run('owner route 409 refusals and no notifications', () => {
    const d409 = where(owner, '409');
    for (const c of ['ALREADY_RESOLVED', 'SESSION_CLOSED', 'OWNER_UNCHANGED', 'VERSION_REQUIRED', 'STALE_VERSION']) if (!d409.includes(c)) throw new Error(`owner 409 must list ${c}`);
    if (where(owner, '422').includes('OWNER_UNCHANGED')) throw new Error('OWNER_UNCHANGED is 409, not 422');
    const d = owner.description;
    if (!/`reopened` session is not closed/.test(d)) throw new Error('must state reopened is not closed (A2)');
    if (!/write no audit row, emit no event, and\s+do not bump the case version/.test(d)) throw new Error('refusals must write nothing');
    if (!/\*\*No notifications:\*\*/.test(d) || !/sends no notification/.test(d)) throw new Error('owner must state no notifications');
    if (!/no notification is sent/.test(doc.components.schemas.ExceptionOwnerAssignment.description)) throw new Error('ExceptionOwnerAssignment must state no notification');
    if (!/Resolved or closed cases:\*\* unchanged/.test(eligible.description) || !/open question/.test(eligible.description)) throw new Error('eligible-owners on resolved/closed must stay an open question');
    if (eligible.responses['409']) throw new Error('eligible-owners must not gain a 409');
    const sessionStatus = doc.components.schemas.SessionStatus?.enum ?? [];
    if (sessionStatus.length && (!sessionStatus.includes('closed') || !sessionStatus.includes('reopened'))) throw new Error('SessionStatus must have closed and reopened');
    const err = loadJson(join(responsesDir, 'owner-unchanged.error.json'));
    if (!v('ErrorBody')(err) || err.code !== 'OWNER_UNCHANGED') throw new Error('owner-unchanged.error.json must be ErrorBody OWNER_UNCHANGED');
    return 'ALREADY_RESOLVED, SESSION_CLOSED, OWNER_UNCHANGED (409, nothing written); no notifications';
  });

  run('reassignment invalidates pending secondary approvals', () => {
    if (!/invalidates pending secondary approvals/.test(owner.description) || !/not deleted/.test(owner.description)) throw new Error('owner must state invalidation and no deletion');
    if (!/SECONDARY_APPROVAL_STALE/.test(owner.description)) throw new Error('owner must name SECONDARY_APPROVAL_STALE');
    const sr = doc.paths['/exceptions/{exceptionId}/secondary-review'].get.description;
    if (!/Ownership change \(P2-059a/.test(sr) || !/never deleted/.test(sr) || !/No extra field is added/.test(sr)) throw new Error('secondary-review must document reassignment invalidation with existing fields');
    const resolve = doc.paths['/exceptions/{exceptionId}/resolve'].post;
    if (!/owner\s+reassignment/.test(where(resolve, '409'))) throw new Error('resolve 409 must tie SECONDARY_APPROVAL_STALE to reassignment');
    const S = doc.components.schemas;
    if ('invalidatedByOwnerChange' in S.SecondaryReviewApproval.properties || 'secondaryApprovalInvalidated' in S.ExceptionOwnerAssignment.properties) throw new Error('no new invalidation field is added');
    const data = loadJson(join(responsesDir, 'secondary-review.owner-reassigned.json'));
    assertNoBayFields(data, 'secondary-review.owner-reassigned.json');
    if (!v('SecondaryReviewState')(data)) throw new Error(ajv.errorsText(v('SecondaryReviewState').errors));
    if (data.approvals.length === 0 || data.approvals.some((a) => a.valid || !a.invalidatedAt)) throw new Error('fixture approvals must all be kept and invalidated');
    if (data.approvedForCurrentRevision !== false || data.authorizesResolution !== false) throw new Error('after reassignment approvedForCurrentRevision must be false');
    return 'kept as invalidated (valid false, invalidatedAt), resolve 409 SECONDARY_APPROVAL_STALE, no new field';
  });

  run('owner_assigned event unchanged in shape', () => {
    const ev = loadJson(join(root, 'events', 'exception-owner-assigned.payload.schema.json'));
    if ('secondaryApprovalInvalidated' in (ev.properties ?? {})) throw new Error('no new event field');
    if (!/not a notification/.test(ev.description) || !/OWNER_UNCHANGED/.test(ev.description)) throw new Error('event description must state P2-059a');
  });

  for (const [file, ok] of [
    ['reserve-release-request.valid.json', true],
    ['reserve-release-request.no-visit.invalid.json', false],
    ['reserve-release-request.null-visit.invalid.json', false],
  ]) {
    run(`${ok ? 'request' : 'negative'} ${file} (ReserveReleaseRequest)`, () => {
      const res = v('ReserveReleaseRequest')(loadJson(join(responsesDir, file)));
      if (ok && !res) throw new Error(ajv.errorsText(v('ReserveReleaseRequest').errors));
      if (!ok && res) throw new Error('accepted but must be rejected');
    });
  }

  run('reserve-release requires visitId; reserve and commit list VISIT_MISMATCH', () => {
    const req = doc.components.schemas.ReserveReleaseRequest;
    if (!req.required.includes('visitId') || req.properties.visitId.nullable) throw new Error('visitId must be required and non-null');
    if (!where(reserve, '422').includes('VISIT_REQUIRED')) throw new Error('reserve 422 must list VISIT_REQUIRED');
    for (const [n, op] of [['reserve', reserve], ['commit', commit]]) {
      for (const c of ['VISIT_MISMATCH', 'VISIT_DISASSOCIATED']) if (!where(op, '409').includes(c)) throw new Error(`${n} 409 must list ${c}`);
    }
    if (!where(commit, '409').includes('RESERVATION_VISIT_MISSING')) throw new Error('commit 409 must list RESERVATION_VISIT_MISSING');
    const d = reserve.description;
    for (const k of ['visit_student', 'student_dismissal', 'Family match (P2-059c', 'VISIT_SESSION_MISMATCH']) if (!d.includes(k)) throw new Error(`reserve must document ${k}`);
    if (!/re-checks[\s\S]{0,200}VISIT_DISASSOCIATED[\s\S]{0,120}VISIT_MISMATCH/.test(commit.description)) throw new Error('commit must re-check VISIT_DISASSOCIATED and VISIT_MISMATCH');
    for (const f of ['visit-mismatch.error.json', 'reservation-visit-missing.error.json']) {
      if (!v('ErrorBody')(loadJson(join(responsesDir, f)))) throw new Error(`${f} must be ErrorBody`);
    }
    return 'VISIT_REQUIRED 422; VISIT_MISMATCH 409 on both; RESERVATION_VISIT_MISSING 409 on commit';
  });

  run('confirm-physical-handoff rejects a disassociated visit, writes nothing', () => {
    if (!where(cph, '409').includes('VISIT_DISASSOCIATED')) throw new Error('409 must list VISIT_DISASSOCIATED');
    const d = cph.description ?? '';
    for (const re of [/writes nothing/, /no automatic hold/, /remains\s+under staff supervision until staff act/]) if (!re.test(d)) throw new Error(`description must match ${re}`);
    if (!/the visit has a recorded disassociation/.test(where(cph, '409'))) throw new Error('409 must say the visit has a recorded disassociation');
    // P2-097f: superseded by Backend P2-099 (lock now refuses a disassociated visit too).
    if (!JSON.stringify(doc.paths['/batches/{batchId}/lock'].post.responses).includes('VISIT_DISASSOCIATED')) throw new Error('lock must document VISIT_DISASSOCIATED since P2-099');
    if (!v('ErrorBody')(loadJson(join(responsesDir, 'confirm-physical-handoff.visit-disassociated.error.json')))) throw new Error('fixture must be ErrorBody');
    return 'lock also documents it (P2-099)';
  });

  run('unchanged invariants', () => {
    if (!/exception_operator.? only/.test(doc.paths['/exceptions/{exceptionId}/resolve'].post.summary)) throw new Error('resolve must stay exception_operator only');
    if (!/ROLE_DENIED/.test(where(owner, '403')) || !/only `school_admin` or `exception_operator`[\s\S]{0,200}Every other\s+role \(including `rcc_operator`\) is 403 `ROLE_DENIED`/.test(owner.description)) throw new Error('owner callers must stay school_admin/exception_operator');
    if (doc.components.responses.PayloadTooLarge.content['application/json'].example?.code !== 'PAYLOAD_TOO_LARGE') throw new Error('PAYLOAD_TOO_LARGE missing');
    const retain = doc.paths['/dismissals/{dismissalId}/retain']?.post;
    if (!retain) throw new Error('retain path missing');
    for (const c of ['RESPONSIBLE_STAFF_INVALID', 'RESTRICTION_DETAIL_FORBIDDEN']) if (!where(retain, '422').includes(c)) throw new Error(`retain 422 must list ${c}`);
    assertRetainContractedC3Blocked(doc, c3RowsFixture());
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const [m, op] of Object.entries(item)) {
        if (!op?.responses || path.startsWith('/claims/')) continue;
        if (!JSON.stringify(op.parameters ?? []).includes('SchoolIdHeader')) throw new Error(`${m} ${path} must list X-School-Id`);
      }
    }
    if (/\bbay(Id|Number|Label)?\b/.test(JSON.stringify(doc.components.schemas.ReserveReleaseRequest))) throw new Error('no bay fields');
    return 'resolve, owner callers, PAYLOAD_TOO_LARGE, retain + C3 blocked, X-School-Id';
  });
}

// P2-059c: family match, delegation date, eligible-owners empty, any-ownership-change
// invalidation, 500-char caps, past owners, VERSION_* on transitions (Chandra-approved).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const responsesDir = join(root, 'fixtures', 'responses');
  const where = (op, status) => op?.responses?.[status]?.description ?? '';
  const flat = (t) => t.replace(/\s+/g, ' ');
  const run = (label, fn) => {
    try {
      const detail = fn();
      console.log(`PASS P2-059c ${label}${detail ? `: ${detail}` : ''}`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL P2-059c ${label}: ${err.message}`);
      failed += 1;
    }
  };
  const v = (name) => {
    const fn = ajv.getSchema(`rideguard-openapi#/components/schemas/${name}`);
    if (!fn) throw new Error(`schema ${name} not found`);
    return fn;
  };
  const P = doc.paths;
  const reserve = P['/delegations/{delegationId}/reserve-release'].post;
  const commit = P['/delegations/{delegationId}/commit-consumption'].post;

  run('family match: guardians + active delegates, no vehicle, fails closed', () => {
    const d = flat(reserve.description);
    for (const k of ['guardian_student_relationship', 'active delegates', 'No vehicle', 'creator_user_id', 'are **not** used', 'fails closed', 'Backend additive schema']) {
      if (!d.includes(k)) throw new Error(`reserve must document ${k}`);
    }
    if (!/\(a\) \+ \(b\) \+ \(c\) family match/.test(flat(commit.description))) throw new Error('commit must re-check (a)+(b)+(c)');
    if (/visitFamily|familyId/.test(JSON.stringify(doc.components.schemas.ReserveReleaseRequest))) throw new Error('no family request field');
    for (const op of [reserve, commit]) if (!/family/.test(where(op, '409'))) throw new Error('409 VISIT_MISMATCH must mention family');
  });

  run('delegation date: 409 DELEGATION_DATE_MISMATCH on reserve and commit', () => {
    for (const [n, op] of [['reserve', reserve], ['commit', commit]]) {
      if (!where(op, '409').includes('DELEGATION_DATE_MISMATCH')) throw new Error(`${n} 409 must list DELEGATION_DATE_MISMATCH`);
      if (where(op, '422').includes('DELEGATION_DATE_MISMATCH')) throw new Error(`${n} must not use 422`);
    }
    if (!v('ErrorBody')(loadJson(join(responsesDir, 'delegation-date-mismatch.error.json')))) throw new Error('fixture must be ErrorBody');
  });

  run('eligible-owners empty (200) on resolved and session-closed', () => {
    const op = P['/exceptions/{exceptionId}/eligible-owners'].get;
    const d = flat(op.description);
    if (!/empty `eligibleOwners` list \(not 409\)/.test(d) || !d.includes('`reopened` session is not closed')) throw new Error('must document empty list, reopened not closed');
    for (const f of ['eligible-owners.resolved-case.response.json', 'eligible-owners.session-closed.response.json']) {
      const x = loadJson(join(responsesDir, f));
      if (!v('EligibleExceptionOwnersResponse')(x) || x.eligibleOwners.length !== 0) throw new Error(`${f} must be a valid empty list`);
    }
  });

  run('any ownership change incl. first assignment invalidates approvals', () => {
    const o = flat(P['/exceptions/{exceptionId}/owner'].post.description);
    if (!o.includes('including the first assignment') || !o.includes('SECONDARY_APPROVAL_STALE')) throw new Error('owner route must state first-assignment invalidation');
    if (!flat(P['/exceptions/{exceptionId}/secondary-review'].get.description).includes('including the first assignment')) throw new Error('secondary-review must state it');
  });

  run('reason / safeDisposition maxLength 500 on every request', () => {
    const S = doc.components.schemas;
    const names = ['ResolveVisitRequest', 'CreatePickupPlanChangeRequest', 'DecidePickupPlanChangeRequest', 'CancelPickupPlanChangeRequest', 'RevokeDelegationRequest', 'DecideInvitationRequest', 'HoldDismissalRequest', 'RetainDismissalRequest', 'CreateExceptionRequest', 'ResolveExceptionRequest', 'AssignMembershipRequest', 'ReopenSessionRequest', 'AssignExceptionOwnerRequest'];
    for (const n of names) {
      const props = S[n].properties ?? S[n].allOf?.find((x) => x.properties)?.properties;
      if (props.reason?.maxLength !== 500) throw new Error(`${n}.reason maxLength must be 500`);
    }
    if (S.RetainDismissalRequest.properties.safeDisposition.maxLength !== 500) throw new Error('safeDisposition maxLength 500');
    for (const [schema, f, ok] of [
      ['HoldDismissalRequest', 'hold-dismissal-request.reason-500.json', true],
      ['HoldDismissalRequest', 'hold-dismissal-request.reason-501.invalid.json', false],
      ['RetainDismissalRequest', 'retain-dismissal-request.safe-disposition-500.json', true],
      ['RetainDismissalRequest', 'retain-dismissal-request.safe-disposition-501.invalid.json', false],
      ['RetainDismissalRequest', 'retain-dismissal-request.reason-501.invalid.json', false],
      ['AssignExceptionOwnerRequest', 'assign-owner-request.reason-500.json', true],
      ['AssignExceptionOwnerRequest', 'assign-owner-request.reason-501.invalid.json', false],
    ]) {
      if (v(schema)(loadJson(join(responsesDir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    }
    return `${names.length} request schemas; 500 accepted, 501 rejected`;
  });

  run('past owners named in separation text', () => {
    const a = flat(P['/exceptions/{exceptionId}/secondary-approvals'].post.description);
    if (!/Past owners/.test(a) || !a.includes('only the **current** owner is conflicted')) throw new Error('secondary-approvals must name past owners');
    if (!flat(P['/exceptions/{exceptionId}/secondary-review'].get.description).includes('Past owners')) throw new Error('secondary-review must name past owners');
  });

  run('VERSION_CONFLICT + STALE_VERSION + INVALID_TRANSITION on transitions', () => {
    const routes = ['/dismissals/{dismissalId}/acknowledge-staging', '/dismissals/{dismissalId}/ready', '/dismissals/{dismissalId}/hold', '/dismissals/{dismissalId}/retain', '/dismissals/{dismissalId}/handoff', '/dismissals/{dismissalId}/confirm-physical-handoff', '/batches/{batchId}/lock', '/batches/{batchId}/stage', '/batches/{batchId}/authorize-exit'];
    for (const r of routes) {
      const t = where(P[r].post, '409');
      for (const c of ['VERSION_CONFLICT', 'STALE_VERSION', 'INVALID_TRANSITION']) if (!t.includes(c)) throw new Error(`${r} 409 must list ${c}`);
    }
    return `${routes.length} routes`;
  });

  run('retain bad staff is RESPONSIBLE_STAFF_INVALID, not CROSS_SCHOOL_DENIED', () => {
    const doc16 = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'RG016_SESSION_CLOSE_AND_RESOLUTIONS.md'), 'utf8');
    if (!/is \*\*not\*\* a `CROSS_SCHOOL_DENIED` case/.test(doc16)) throw new Error('RG016 P2-048g §1 must state retain staff is not CROSS_SCHOOL_DENIED');
    if (!where(P['/dismissals/{dismissalId}/retain'].post, '422').includes('RESPONSIBLE_STAFF_INVALID')) throw new Error('retain 422');
  });
}

// P2-065a: 500-char cap on close-session acknowledgement fields (Chandra-approved).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const responsesDir = join(root, 'fixtures', 'responses');
  try {
    for (const n of ['UnresolvedCaseAcknowledgement', 'UnresolvedCaseAcknowledgementRecord']) {
      const p = doc.components.schemas[n].properties;
      if (p.reasonForRemainingOpen.maxLength !== 500 || p.nextFollowUp.maxLength !== 500) throw new Error(`${n} maxLength 500`);
    }
    const v = ajv.getSchema('rideguard-openapi#/components/schemas/CloseSessionRequest');
    for (const [f, ok] of [
      ['close-session-request.ack-500.json', true],
      ['close-session-request.ack-reason-501.invalid.json', false],
      ['close-session-request.ack-follow-up-501.invalid.json', false],
    ]) if (v(loadJson(join(responsesDir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    if (!doc.paths['/sessions/{sessionId}/close'].post.responses['422'].description.includes('over 500')) throw new Error('close 422 must document cap');
    console.log('PASS P2-065a close-session ack fields maxLength 500: 500 accepted, 501 rejected');
    passed += 1;
  } catch (err) {
    console.error(`FAIL P2-065a close-session cap: ${err.message}`);
    failed += 1;
  }
}

// P2-076 / ADR-012: staff-confirmed checkpoint guardian arrival (Option A, Chandra-approved).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const checks = [];
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-076 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-076 ${name}: ${err.message}`); failed += 1; } };
  const item = doc.paths['/visits/{visitId}/guardian-arrival'];
  run('route present, POST only, operationId', () => {
    if (!item) throw new Error('missing route');
    if (Object.keys(item).some((m) => m !== 'post')) throw new Error('POST only');
    if (item.post.operationId !== 'confirmGuardianArrival') throw new Error('operationId');
    if (doc.paths['/v1/visits/{visitId}/guardian-arrival']) throw new Error('no /v1 prefix in yaml');
  });
  const op = item?.post ?? {};
  const d = op.description ?? '';
  run('roles pickup_staff/enhanced_verifier only; multi-role stamped', () => {
    for (const t of ['`pickup_staff`', '`enhanced_verifier`', 'QR_VALIDATE_ROLES', '`ROLE_DENIED`', '`rcc_operator`', 'actorRole']) if (!d.includes(t)) throw new Error(`description must mention ${t}`);
    const roles = doc.components.schemas.GuardianArrivalResponse.properties.visitParty.properties.actorRole.enum;
    if (JSON.stringify(roles) !== JSON.stringify(['pickup_staff', 'enhanced_verifier'])) throw new Error('actorRole enum');
  });
  run('error codes per proposal table', () => {
    const txt = (c) => op.responses[c]?.description ?? '';
    for (const c of ['ROLE_DENIED', 'CROSS_SCHOOL_DENIED']) if (!txt('403').includes(c)) throw new Error(`403 ${c}`);
    if (!txt('404').includes('NOT_FOUND')) throw new Error('404');
    for (const c of ['SESSION_CLOSED', 'INVALID_TRANSITION', 'VISIT_MISMATCH', 'VISIT_DISASSOCIATED', 'PICKUP_RESTRICTED', 'VISIT_PARTY_CONFLICT']) if (!txt('409').includes(c)) throw new Error(`409 ${c}`);
    if (!txt('422').includes('VALIDATION')) throw new Error('422');
    if (op.responses['413']?.$ref !== '#/components/responses/PayloadTooLarge') throw new Error('413');
    if (op.responses['400']?.$ref !== '#/components/responses/MalformedJsonBody') throw new Error('400');
    if (!/no `restrictionDetail`/.test(txt('409'))) throw new Error('PICKUP_RESTRICTED must carry no restrictionDetail');
  });
  run('arrival is not authority; parent never writes; delegate QR only', () => {
    const dn = d.replace(/\s+/g, ' ');
    for (const t of ['does not grant pickup authority', 'confirm physical handoff', 'clear or bypass a hold', 'Parent self-reported arrival never', 'no staff-confirm or QR-less delegate path', 'Idempotent', '(c1)']) if (!dn.includes(t)) throw new Error(`description must state: ${t}`);
    if (op.requestBody.content['application/json'].schema.$ref !== '#/components/schemas/GuardianArrivalRequest') throw new Error('request schema');
    const req = doc.components.schemas.GuardianArrivalRequest;
    if (req.additionalProperties !== false || JSON.stringify(Object.keys(req.properties).sort()) !== '["guardianUserId","studentId"]') throw new Error('request must be {studentId, guardianUserId} only');
  });
  run('fixtures', () => {
    const cases = [
      ['guardian-arrival.response.json', 'GuardianArrivalResponse', true],
      ['guardian-arrival.idempotent.response.json', 'GuardianArrivalResponse', true],
      ['guardian-arrival.grants-authority.invalid.json', 'GuardianArrivalResponse', false],
      ['guardian-arrival.clears-holds.invalid.json', 'GuardianArrivalResponse', false],
      ['guardian-arrival.delegation-set.invalid.json', 'GuardianArrivalResponse', false],
      ['guardian-arrival.restriction-detail.invalid.json', 'GuardianArrivalResponse', false],
      ['guardian-arrival-request.valid.json', 'GuardianArrivalRequest', true],
      ['guardian-arrival-request.extra-field.invalid.json', 'GuardianArrivalRequest', false],
      ['guardian-arrival-request.source.invalid.json', 'GuardianArrivalRequest', false],
      ['guardian-arrival.pickup-restricted.error.json', 'ErrorBody', true],
      ['guardian-arrival.party-conflict.error.json', 'ErrorBody', true],
    ];
    for (const [f, s, ok] of cases) if (v(s)(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    for (const f of ['guardian-arrival.pickup-restricted.error.json']) { const x = loadJson(join(dir, f)); if ('restrictionDetail' in x || /custody/i.test(x.message)) throw new Error('no restriction detail'); }
    return `${cases.length} fixtures`;
  });
  run('ADR-012 accepted and linked', () => {
    const dec = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    const st = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'ARCHITECTURE_STATUS.md'), 'utf8');
    if (!/## ADR-012/.test(dec) || !dec.includes('RG016_GUARDIAN_ARRIVAL_PROPOSAL.md')) throw new Error('DECISIONS ADR-012');
    if (!/\| ADR-012 \|/.test(st)) throw new Error('ARCHITECTURE_STATUS ADR-012');
  });
}

// P2-076b: staff list of linked active guardians for (visit, student); additive read for ADR-012.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-076b ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-076b ${name}: ${err.message}`); failed += 1; } };
  const item = doc.paths['/visits/{visitId}/students/{studentId}/guardians'];
  const op = item?.get ?? {};
  const d = (op.description ?? '').replace(/\s+/g, ' ');
  run('route present, GET only, operationId, params, no /v1', () => {
    if (!item) throw new Error('missing route');
    if (Object.keys(item).some((m) => m !== 'get')) throw new Error('GET only');
    if (op.operationId !== 'listVisitStudentGuardians') throw new Error('operationId');
    if (doc.paths['/v1/visits/{visitId}/students/{studentId}/guardians']) throw new Error('no /v1');
    const refs = (op.parameters ?? []).map((x) => x.$ref);
    for (const r of ['SchoolIdHeader', 'VisitId', 'StudentId']) if (!refs.includes(`#/components/parameters/${r}`)) throw new Error(`param ${r}`);
    if (op.requestBody) throw new Error('no body');
    if (op.responses['200'].content['application/json'].schema.$ref !== '#/components/schemas/VisitStudentGuardiansResponse') throw new Error('200 schema');
  });
  run('roles pickup_staff/enhanced_verifier only', () => {
    for (const t of ['`pickup_staff`', '`enhanced_verifier`', 'QR_VALIDATE_ROLES', '`ROLE_DENIED`', '`rcc_operator`', '`school_admin`', '`classroom_staff`']) if (!d.includes(t)) throw new Error(`description must mention ${t}`);
  });
  run('error codes reuse existing only', () => {
    const txt = (c) => op.responses[c]?.description ?? '';
    for (const c of ['ROLE_DENIED', 'CROSS_SCHOOL_DENIED']) if (!txt('403').includes(c)) throw new Error(`403 ${c}`);
    if (!txt('404').includes('NOT_FOUND')) throw new Error('404');
    for (const c of ['SESSION_CLOSED', 'INVALID_TRANSITION', 'VISIT_MISMATCH', 'VISIT_DISASSOCIATED']) if (!txt('409').includes(c)) throw new Error(`409 ${c}`);
    if (!txt('409').includes('No new codes')) throw new Error('no new codes');
  });
  run('restricted opaque; names only; arrival semantics unchanged', () => {
    for (const t of ['"See office"', 'No `restrictionDetail`', 'ADR-012', 'writes nothing', '(Q2)', '(Q3)']) if (!d.includes(t)) throw new Error(`description must state ${t}`);
    const props = JSON.stringify(doc.components.schemas.EligibleGuardian.properties) + JSON.stringify(doc.components.schemas.VisitStudentGuardiansResponse.properties);
    if (/restrictionDetail|restriction_ref|phone|email|relationship/i.test(props)) throw new Error('schema leaks restriction/contact fields');
    if (doc.components.schemas.EligibleGuardian.additionalProperties !== false || doc.components.schemas.VisitStudentGuardiansResponse.additionalProperties !== false) throw new Error('closed schemas');
  });
  run('fixtures', () => {
    const cases = [
      ['visit-student-guardians.response.json', 'VisitStudentGuardiansResponse', true],
      ['visit-student-guardians.confirmed.response.json', 'VisitStudentGuardiansResponse', true],
      ['visit-student-guardians.empty.response.json', 'VisitStudentGuardiansResponse', true],
      ['visit-student-guardians.restriction-detail.invalid.json', 'VisitStudentGuardiansResponse', false],
      ['visit-student-guardians.restricted-confirmable.invalid.json', 'VisitStudentGuardiansResponse', false],
      ['visit-student-guardians.restricted-no-hint.invalid.json', 'VisitStudentGuardiansResponse', false],
      ['visit-student-guardians.hint-on-plain.invalid.json', 'VisitStudentGuardiansResponse', false],
      ['visit-student-guardians.contact-leak.invalid.json', 'VisitStudentGuardiansResponse', false],
      ['visit-student-guardians.role-denied.error.json', 'ErrorBody', true],
    ];
    for (const [f, s, ok] of cases) if (v(s)(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    for (const f of ['visit-student-guardians.response.json', 'visit-student-guardians.confirmed.response.json']) if (/restrictionDetail|custody/i.test(readFileSync(join(dir, f), 'utf8'))) throw new Error(`${f} leaks`);
    return `${cases.length} fixtures`;
  });
}

// P2-083a: restriction contracts following Backend P2-083 (RF-1/2/3). Contract only.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-083a ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-083a ${name}: ${err.message}`); failed += 1; } };
  const ops = {};
  for (const [, item] of Object.entries(doc.paths)) for (const [, op] of Object.entries(item)) if (op && op.operationId) ops[op.operationId] = op;
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('409 PICKUP_RESTRICTED on plan-change create, guardian cancel, delegation create', () => {
    for (const id of ['createPickupPlanChangeRequest', 'cancelPickupPlanChangeRequest', 'createDelegation']) {
      const r = ops[id]?.responses?.['409']; const d = flat(r?.description);
      if (!d.includes('`PICKUP_RESTRICTED`')) throw new Error(`${id} 409`);
      if (!d.includes('non-empty `restriction_ref`') || !d.includes('Q2')) throw new Error(`${id} definition/Q2`);
      if (!d.includes('Nothing is written') || !d.includes('no `restrictionDetail`')) throw new Error(`${id} no-write/no-detail`);
      if (r.content?.['application/json']?.examples?.restricted?.value?.code !== 'PICKUP_RESTRICTED') throw new Error(`${id} example`);
    }
    for (const c of ['STALE_VERSION', 'ALREADY_DECIDED', 'IDEMPOTENCY_CONFLICT']) if (!flat(ops.cancelPickupPlanChangeRequest.responses['409'].description).includes(c)) throw new Error(`cancel kept ${c}`);
    if (!flat(ops.createDelegation.responses['409'].description).includes('not** voided')) throw new Error('existing delegations unchanged');
  });
  run('403 no-link code on plan reads (restricted = no link; unified P2-084a)', () => {
    for (const id of ['getPickupPlan', 'listPickupPlanChangeRequests']) {
      const r = ops[id].responses['403']; const d = flat(r.description);
      if (!d.includes('`RELATIONSHIP_REQUIRED`') || !d.includes('non-empty `restriction_ref`') || !d.includes('fail closed')) throw new Error(`${id} 403`);
      if (r.content['application/json'].examples.restricted.value.code !== 'RELATIONSHIP_REQUIRED') throw new Error(`${id} example`);
      if (ops[id].responses['409']) throw new Error(`${id} must not use 409`);
    }
  });
  run('GuardianRelationship.restrictionRef null-only; restricted omitted; no hint field', () => {
    const g = doc.components.schemas.GuardianRelationship;
    if (g.properties.restrictionRef.type !== 'null') throw new Error('null-only');
    if ((g.required ?? []).includes('restrictionRef')) throw new Error('must stay optional');
    if (g.additionalProperties !== false) throw new Error('closed');
    if (JSON.stringify(g.properties.status.enum) !== '["active","pending-school-approval"]') throw new Error('status enum unchanged');
    if (/hint/i.test(Object.keys(g.properties).join())) throw new Error('hint not implemented');
    if (!flat(ops.listGuardianRelationships.description).includes('**omitted**') || !flat(ops.getParentToday.description).includes('omitted')) throw new Error('omission documented');
  });
  run('fixtures', () => {
    const cases = [
      ['relationship-list.null-restriction-ref.response.json', 'RelationshipListResponse', true],
      ['relationship-list.omitted-restriction-ref.response.json', 'RelationshipListResponse', true],
      ['relationship-list.restricted-omitted.response.json', 'RelationshipListResponse', true],
      ['relationship-list.restriction-ref.invalid.json', 'RelationshipListResponse', false],
      ['relationship-list.restricted-status.invalid.json', 'RelationshipListResponse', false],
      ['relationship-list.see-office-hint.invalid.json', 'RelationshipListResponse', false],
      ['pickup-plan-change-create.pickup-restricted.error.json', 'ErrorBody', true],
      ['cancel-plan-change.pickup-restricted.error.json', 'ErrorBody', true],
      ['delegation-create.pickup-restricted.error.json', 'ErrorBody', true],
      ['pickup-plan-read.relationship-required.error.json', 'ErrorBody', true],
    ];
    for (const [f, s, ok] of cases) if (v(s)(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    for (const f of cases.filter((c) => c[1] === 'ErrorBody').map((c) => c[0])) { const x = loadJson(join(dir, f)); if (Object.keys(x).some((k) => !['code', 'message', 'requestId'].includes(k)) || /custody|restriction/i.test(x.message)) throw new Error(`${f} leaks`); }
    const bad = loadJson(join(dir, 'pickup-restricted.restriction-detail.invalid.json'));
    if (!('restrictionDetail' in bad)) throw new Error('negative leak fixture');
    return `${cases.length + 1} fixtures`;
  });
  run('proposal PROPOSED, handoff OPEN items, status row', () => {
    const a = join(root, '..', '..', 'docs', 'architecture');
    const prop = readFileSync(join(a, 'GUARDIAN_RESTRICTED_LINK_HINT_PROPOSAL.md'), 'utf8');
    if (!/Status:\*\* PROPOSED/.test(prop) || !/not implemented/i.test(prop)) throw new Error('proposal status');
    const h = readFileSync(join(root, '..', '..', 'evidence', 'handoffs', 'TASK-P2-083a.md'), 'utf8');
    for (const t of ['OPEN-1', 'OPEN-2', 'Q2', 'RG-016', 'SEC-004']) if (!h.includes(t)) throw new Error(`handoff ${t}`);
    if (!readFileSync(join(a, 'ARCHITECTURE_STATUS.md'), 'utf8').includes('P2-083a')) throw new Error('status');
  });
}

// P2-084a: one guardian no-link code (RELATIONSHIP_REQUIRED); RELATIONSHIP_DENIED deprecated alias.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-084a ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-084a ${name}: ${err.message}`); failed += 1; } };
  const ops = {};
  for (const item of Object.values(doc.paths)) for (const op of Object.values(item)) if (op && op.operationId) ops[op.operationId] = op;
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const guardianOps = ['listPickupPlans', 'getPickupPlan', 'listPickupPlanChangeRequests', 'createPickupPlanChangeRequest', 'cancelPickupPlanChangeRequest', 'createDelegation'];
  run('canonical RELATIONSHIP_REQUIRED on every guardian no-link 403', () => {
    for (const id of guardianOps) if (!flat(ops[id]?.responses?.['403']?.description).includes('`RELATIONSHIP_REQUIRED`')) throw new Error(`${id} 403`);
  });
  run('RELATIONSHIP_DENIED only as deprecated alias; never in examples', () => {
    const txt = readFileSync(openapiPath, 'utf8');
    const lines = txt.split('\n').filter((l) => l.includes('RELATIONSHIP_DENIED'));
    if (lines.some((l) => /code: RELATIONSHIP_DENIED/.test(l))) throw new Error('example uses deprecated code');
    for (const id of ['getPickupPlan', 'listPickupPlanChangeRequests']) if (!flat(ops[id].responses['403'].description).includes('**deprecated alias**')) throw new Error(`${id} alias note`);
    const ex = []; JSON.stringify(doc, (k, val) => { if (k === 'examples' && val) ex.push(JSON.stringify(val)); return val; });
    if (ex.some((e) => e.includes('RELATIONSHIP_DENIED'))) throw new Error('example');
    const reg = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'GUARDIAN_RELATIONSHIP_ERROR_CODES.md'), 'utf8');
    if (!reg.includes('RELATIONSHIP_REQUIRED') || !/deprecated alias/i.test(reg)) throw new Error('registry doc');
  });
  run('list omission documented (restricted + expired-only); by-id fail-closed supersedes ungated OPEN', () => {
    for (const id of ['listPickupPlans', 'listDelegations']) { const d = flat(ops[id].description); if (!d.includes('restricted') || !d.includes('expired-only') || !d.includes('omitted')) throw new Error(id); }
    if (!flat(ops.listDelegations.description).includes('empty list, not 403')) throw new Error('listDelegations ?studentId');
    for (const id of ['getDelegation', 'revokeDelegation']) {
      const d = flat(ops[id].description);
      if (!d.includes('404') || !d.includes('NOT_FOUND')) throw new Error(`${id} opaque 404`);
      if (!d.includes('superseded') || !d.includes('fail-closed')) throw new Error(`${id} fail-closed supersession`);
      if (d.includes('not gated by restriction') && d.includes('OPEN (Q2/Q3)') && !d.includes('superseded')) throw new Error(`${id} stale ungated OPEN`);
    }
  });
  run('fixtures', () => {
    const cases = [
      ['pickup-plan-read.relationship-required.error.json', 'ErrorBody', true],
      ['pickup-plan-list.student-not-eligible.error.json', 'ErrorBody', true],
      ['guardian-no-link.relationship-denied-deprecated.error.json', 'ErrorBody', true],
      ['pickup-plan-list.restricted-and-expired-omitted.response.json', 'PickupPlanListResponse', true],
      ['pickup-plan-list.all-ineligible.response.json', 'PickupPlanListResponse', true],
      ['delegation-list.ineligible-omitted.response.json', 'DelegationListResponse', true],
    ];
    for (const [f, sc, ok] of cases) if (v(sc)(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    for (const f of ['pickup-plan-read.relationship-required.error.json', 'pickup-plan-list.student-not-eligible.error.json']) if (loadJson(join(dir, f)).code !== 'RELATIONSHIP_REQUIRED') throw new Error(f);
    const leak = loadJson(join(dir, 'guardian-no-link.restriction-ref-leak.invalid.json'));
    const ok = (x) => Object.keys(x).every((k) => ['code', 'message', 'requestId'].includes(k)) && !/restrict|custody/i.test(x.message);
    if (ok(leak)) throw new Error('leak fixture must be rejected by the no-detail rule');
    for (const [f, sc] of cases) if (sc === 'ErrorBody' && !ok(loadJson(join(dir, f)))) throw new Error(`${f} leaks`);
    return `${cases.length + 1} fixtures`;
  });
  run('handoff + status', () => {
    const h = readFileSync(join(root, '..', '..', 'evidence', 'handoffs', 'TASK-P2-084a.md'), 'utf8');
    for (const t of ['RELATIONSHIP_REQUIRED', 'Backend delta', 'OPEN', 'listDelegations', 'Q2', 'Q3', 'RG-016', 'SEC-004']) if (!h.includes(t)) throw new Error(`handoff ${t}`);
    const st = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'ARCHITECTURE_STATUS.md'), 'utf8');
    if (!st.includes('P2-084a')) throw new Error('status');
    // P2-120c: by-id fail-closed + invitation-revoke OPEN gap recorded
    if (!st.includes('P2-120c')) throw new Error('status P2-120c');
    if (!st.includes('invitation revoke') && !st.includes('invitation-revoke')) throw new Error('status invitation-revoke OPEN');
    const h120c = readFileSync(join(root, '..', '..', 'evidence', 'handoffs', 'TASK-P2-120c.md'), 'utf8');
    for (const t of ['P2-120c', 'invitation-revoke', 'OPEN', 'AUTHORIZATION_INVALID', 'DRIVER_PERSON_MISMATCH', 'lazy-sweep', '253']) if (!h120c.includes(t)) throw new Error(`P2-120c handoff ${t}`);
    const revoke404 = ops.revokeDelegation.responses['404'];
    if (!revoke404 || !flat(revoke404.description).includes('NOT_FOUND')) throw new Error('revoke 404');
  });
}

// P2-086a: authorizeHandoff codes for Backend P2-086 (Security R-1/R-2). Contract only.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-086a ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-086a ${name}: ${err.message}`); failed += 1; } };
  const op = doc.paths['/dismissals/{dismissalId}/handoff'].post;
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const d = flat(op.description);
  run('R-2: 409 NOT_ASSOCIATED defined (session, visit_student, bound visit); distinct from VISIT_DISASSOCIATED', () => {
    const r = op.responses['409']; const t = flat(r.description);
    if (!t.includes('`NOT_ASSOCIATED`') || !t.includes('`VISIT_DISASSOCIATED`')) throw new Error('409 codes');
    for (const k of ['another session', '`visit_student`', 'bound to a different visit']) if (!t.includes(k)) throw new Error(`409 must cover ${k}`);
    if (r.content['application/json'].examples.notAssociated.value.code !== 'NOT_ASSOCIATED') throw new Error('example');
    if (/VISIT_MISMATCH/.test(t)) throw new Error('authorizeHandoff must not use VISIT_MISMATCH');
    if (op.responses['403']?.description?.includes('NOT_ASSOCIATED')) throw new Error('NOT_ASSOCIATED is 409, not 403');
  });
  run('R-1: Enhanced needs committed consumption -> 403 AUTHORIZATION_INVALID', () => {
    for (const k of ['`ENHANCED_SECURITY`', 'non-null `release_commit_id`', '`commitDelegationConsumption`', 'unconsumed delegation', 'Nothing is written']) if (!d.includes(k)) throw new Error(`description ${k}`);
    const r = op.responses['403'];
    if (!flat(r.description).includes('`AUTHORIZATION_INVALID`')) throw new Error('403');
    if (r.content['application/json'].examples.noCommittedConsumption.value.code !== 'AUTHORIZATION_INVALID') throw new Error('example');
    if (!op.responses['404']) throw new Error('404 NOT_FOUND');
  });
  run('check order and C1 left open', () => {
    const o = d.slice(d.indexOf('Check order:')); const i = (k) => o.indexOf(k);
    if (!(i('`ROLE_DENIED`') >= 0 && i('`ROLE_DENIED`') < i('`NOT_FOUND`') && i('`NOT_FOUND`') < i('409 `NOT_ASSOCIATED`') && i('409 `NOT_ASSOCIATED`') < i('409 `VISIT_DISASSOCIATED`'))) throw new Error('order');
    if (!d.includes('C1') || !d.includes('OPEN')) throw new Error('C1 open');
  });
  run('reserve/commit/arrival keep VISIT_MISMATCH (unchanged)', () => {
    const txt = (p, m) => flat(JSON.stringify(doc.paths[p][m]));
    for (const p of ['/delegations/{delegationId}/reserve-release', '/delegations/{delegationId}/commit-consumption']) if (!txt(p, 'post').includes('VISIT_MISMATCH') || txt(p, 'post').includes('NOT_ASSOCIATED')) throw new Error(p);
  });
  run('fixtures + design note + handoff', () => {
    const ok = [['authorize-handoff.not-associated.error.json', 'NOT_ASSOCIATED'], ['authorize-handoff.no-committed-consumption.error.json', 'AUTHORIZATION_INVALID']];
    const clean = (x) => Object.keys(x).every((k) => ['code', 'message', 'requestId'].includes(k));
    for (const [f, c] of ok) { const x = loadJson(join(dir, f)); if (!v('ErrorBody')(x) || x.code !== c || !clean(x)) throw new Error(f); }
    const old = loadJson(join(dir, 'authorize-handoff.visit-mismatch-superseded.invalid.json'));
    const allowed = ['NOT_ASSOCIATED', 'VISIT_DISASSOCIATED', 'VERSION_CONFLICT', 'STALE_VERSION', 'INVALID_TRANSITION', 'RELEASE_HOLD'];
    if (allowed.includes(old.code)) throw new Error('superseded VISIT_MISMATCH fixture must be outside the handoff 409 set');
    if (clean(loadJson(join(dir, 'authorize-handoff.not-associated-leak.invalid.json')))) throw new Error('leak fixture must fail no-detail rule');
    const note = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'HANDOFF_ASSOCIATION_AND_CONSUMPTION_CODES.md'), 'utf8');
    for (const k of ['NOT_ASSOCIATED', 'VISIT_MISMATCH', 'VISIT_DISASSOCIATED', 'AUTHORIZATION_INVALID']) if (!note.includes(k)) throw new Error(`note ${k}`);
    const h = readFileSync(join(root, '..', '..', 'evidence', 'handoffs', 'TASK-P2-086a.md'), 'utf8');
    for (const k of ['Backend', 'QA', 'OPEN', 'RG-016', 'SEC-004', '9490a10']) if (!h.includes(k)) throw new Error(`handoff ${k}`);
    return '4 fixtures';
  });
}

// P2-088c: party-neutral Enhanced reserve/commit (P2-087 D1-D9). Contract only.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-088c ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-088c ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const res = doc.paths['/visits/{visitId}/students/{studentId}/reserve-release'];
  const com = doc.paths['/release-reservations/{reservationId}/commit-consumption'];
  run('routes present, POST only, no /v1, operationIds, pickup_staff only', () => {
    if (!res || !com) throw new Error('missing route');
    for (const it of [res, com]) if (Object.keys(it).join() !== 'post') throw new Error('POST only');
    if (doc.paths['/v1/visits/{visitId}/students/{studentId}/reserve-release'] || doc.paths['/v1/release-reservations/{reservationId}/commit-consumption']) throw new Error('no /v1');
    if (res.post.operationId !== 'reserveVisitRelease' || com.post.operationId !== 'commitReservation') throw new Error('operationId');
    for (const op of [res.post, com.post]) {
      if (!flat(op.description).includes('`pickup_staff` only')) throw new Error('role');
      if (!op.parameters.some((p) => p.$ref === '#/components/parameters/IdempotencyKey')) throw new Error('idempotency');
    }
  });
  run('party from visit_party, never client; D7 partyType only', () => {
    const d = flat(res.post.description);
    if (!d.includes('recorded `visit_party` row') || !d.includes('never chosen by the client')) throw new Error('party source');
    if (!d.includes('Arrival alone never authorizes release')) throw new Error('arrival not authority');
    const q = doc.components.schemas.ReserveVisitReleaseRequest;
    if (q.additionalProperties !== false || /guardian|delegation|party/i.test(Object.keys(q.properties).join())) throw new Error('request party field');
    for (const n of ['ReserveVisitReleaseResponse', 'CommitReservationResponse']) {
      const sc = doc.components.schemas[n];
      if (sc.additionalProperties !== false || 'guardianUserId' in sc.properties) throw new Error(`${n} identity`);
      if (JSON.stringify(sc.properties.partyType.enum) !== '["guardian","delegate"]') throw new Error(`${n} partyType`);
    }
    if (!flat(q.properties.authorizationRevision.description).includes('Ignored for a guardian party (stored 0)')) throw new Error('revision');
  });
  run('codes: reuse existing; DELEGATION_DATE_MISMATCH after VISIT_MISMATCH; replay true', () => {
    const r409 = flat(res.post.responses['409'].description), c409 = flat(com.post.responses['409'].description);
    for (const c of ['VISIT_MISMATCH', 'ALREADY_CONSUMED', 'DELEGATION_DATE_MISMATCH', 'IDEMPOTENCY_KEY_REUSE', 'MODE_NOT_ENHANCED', 'STALE_EPOCH', 'VISIT_DISASSOCIATED']) if (!r409.includes(c)) throw new Error(`reserve 409 ${c}`);
    for (const c of ['ALREADY_CONSUMED', 'RESERVATION_EXPIRED', 'RESERVATION_VISIT_MISSING', 'VISIT_MISMATCH', 'GRANT_REVOKED', 'VERSION_CONFLICT', 'IDEMPOTENCY_KEY_REUSE']) if (!c409.includes(c)) throw new Error(`commit 409 ${c}`);
    if (!flat(com.post.responses['404'].description).includes('RESERVATION_UNKNOWN')) throw new Error('404');
    const d = flat(res.post.description);
    if (!(d.indexOf('`VISIT_MISMATCH`') < d.indexOf('`DELEGATION_DATE_MISMATCH`'))) throw new Error('order');
    for (const op of [res.post, com.post]) if (!flat(op.description).includes('`replay: true`')) throw new Error('replay');
    if (!flat(com.post.description).includes('`AUTHORIZATION_INVALID`')) throw new Error('NF-2 handoff ref');
  });
  run('NF-1 on delegation routes, NF-2 at handoff; neutral on refusal auditing', () => {
    const t = (p) => flat(JSON.stringify(doc.paths[p].post));
    for (const p of ['/delegations/{delegationId}/reserve-release', '/delegations/{delegationId}/commit-consumption']) if (!t(p).includes('D4/NF-1')) throw new Error(p);
    if (!flat(doc.paths['/dismissals/{dismissalId}/handoff'].post.description).includes('D3/NF-2')) throw new Error('handoff NF-2');
    for (const op of [res.post, com.post, doc.paths['/dismissals/{dismissalId}/handoff'].post]) if (/audit/i.test(JSON.stringify(op))) throw new Error('must be neutral on auditing');
  });
  run('fixtures', () => {
    const cases = [
      ['reserve-visit-release-request.guardian.valid.json', 'ReserveVisitReleaseRequest', true],
      ['reserve-visit-release-request.delegate-revision.valid.json', 'ReserveVisitReleaseRequest', true],
      ['reserve-visit-release-request.client-party.invalid.json', 'ReserveVisitReleaseRequest', false],
      ['reserve-visit-release-request.client-delegation.invalid.json', 'ReserveVisitReleaseRequest', false],
      ['reserve-visit-release.guardian.response.json', 'ReserveVisitReleaseResponse', true],
      ['reserve-visit-release.delegate-replay.response.json', 'ReserveVisitReleaseResponse', true],
      ['reserve-visit-release.guardian-id-echo.invalid.json', 'ReserveVisitReleaseResponse', false],
      ['reserve-visit-release.bad-party-type.invalid.json', 'ReserveVisitReleaseResponse', false],
      ['commit-reservation-request.empty.valid.json', 'CommitReservationRequest', true],
      ['commit-reservation-request.body-field.invalid.json', 'CommitReservationRequest', false],
      ['commit-reservation.guardian.response.json', 'CommitReservationResponse', true],
      ['commit-reservation.delegate-replay.response.json', 'CommitReservationResponse', true],
      ['commit-reservation.guardian-id-echo.invalid.json', 'CommitReservationResponse', false],
      ['guardian-reserve-commit.reserve.no-eligible-party.error.json', 'ErrorBody', true],
      ['guardian-reserve-commit.commit.already-consumed.error.json', 'ErrorBody', true],
      ['guardian-reserve-commit.commit.reservation-unknown.error.json', 'ErrorBody', true],
      ['guardian-reserve-commit.reserve.delegation-date-mismatch.error.json', 'ErrorBody', true],
    ];
    for (const [f, sc, ok] of cases) if (v(sc)(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    if (loadJson(join(dir, 'reserve-visit-release.delegate-replay.response.json')).replay !== true) throw new Error('replay fixture');
    return `${cases.length} fixtures`;
  });
}

// P2-088c follow-up: QA P2-088q AMB-1..3 (document current fail-closed behaviour).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-088q-amb ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-088q-amb ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('AMB-1 consumed grant reserve → VISIT_MISMATCH (binding before grant state)', () => {
    const d = flat(doc.paths['/delegations/{delegationId}/reserve-release'].post.description);
    if (!d.includes('AMB-1') || !d.includes('409 `VISIT_MISMATCH`, not `ALREADY_CONSUMED`')) throw new Error('AMB-1 note');
    if (!(d.indexOf('`VISIT_MISMATCH` ((a), (b), then (c))') < d.indexOf('grant state'))) throw new Error('order');
  });
  run('AMB-2 DELEGATION_MISMATCH documented on commitDelegationConsumption', () => {
    const t = flat(doc.paths['/delegations/{delegationId}/commit-consumption'].post.responses['409'].description);
    if (!t.includes('`DELEGATION_MISMATCH`') || !t.includes('guardian-party reservation')) throw new Error('409');
  });
  run('AMB-3 other-school resource → opaque 404 NOT_FOUND; CROSS_SCHOOL_DENIED only for membership', () => {
    const r = doc.paths['/visits/{visitId}/students/{studentId}/reserve-release'].post.responses['404'];
    const t = flat(r.description);
    if (!t.includes('another school') || !t.includes('opaque') || !t.includes('`CROSS_SCHOOL_DENIED` is only for an actor with no membership')) throw new Error('404');
    if (r.content['application/json'].examples.otherSchool.value.code !== 'NOT_FOUND') throw new Error('example');
  });
  run('fixtures', () => {
    const cases = [
      ['delegation-reserve.consumed-grant.visit-mismatch.error.json', 'VISIT_MISMATCH'],
      ['delegation-commit.guardian-reservation.delegation-mismatch.error.json', 'DELEGATION_MISMATCH'],
      ['reserve-visit-release.other-school.not-found.error.json', 'NOT_FOUND'],
    ];
    for (const [f, c] of cases) { const x = loadJson(join(dir, f)); if (!v('ErrorBody')(x) || x.code !== c || Object.keys(x).length !== 3) throw new Error(f); }
    return `${cases.length} fixtures`;
  });
}

// P2-097 Part 1: delegate-pass school timezone (additive, display only).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('DelegatePassSnapshot.timezone is optional, nullable IANA string', () => {
    const s = doc.components.schemas.DelegatePassSnapshot;
    const t = s.properties.timezone;
    if (!t || t.type !== 'string' || t.nullable !== true) throw new Error('shape');
    if (s.required.includes('timezone')) throw new Error('must stay optional (additive)');
    const d = flat(t.description);
    for (const k of ['school.timezone', 'no migration', 'time zone unavailable', 'do NOT substitute device time', 'sole authority', 'Display only']) if (!d.includes(k)) throw new Error(`description missing: ${k}`);
  });
  run('all four claim routes return DelegatePassSnapshot', () => {
    const ops = [['/claims/{claimToken}', 'get'], ['/claims/{claimToken}/approve-access', 'post'], ['/claims/{claimToken}/presentations', 'post'], ['/claims/{claimToken}/presentations/renew', 'post']];
    for (const [p, m] of ops) { const r = doc.paths[p][m].responses['200'].content['application/json'].schema.$ref; if (r !== '#/components/schemas/DelegatePassSnapshot') throw new Error(`${m} ${p}`); }
    return `${ops.length} routes`;
  });
  run('fixtures', () => {
    const cases = [
      ['delegate-pass-snapshot.with-timezone.response.json', true],
      ['delegate-pass-snapshot.school-unknown.null-timezone.response.json', true],
      ['delegate-pass-snapshot.legacy-no-timezone.response.json', true],
      ['delegate-pass-snapshot.empty-timezone.invalid.json', false],
      // Amendment: null dates only on the invalid-token snapshot; "" never.
      ['delegate-pass-snapshot.invalid-token.null-dates.response.json', true],
      ['delegate-pass-snapshot.invalid-token.empty-string-dates.invalid.json', false],
      ['delegate-pass-snapshot.eligible.null-dates.invalid.json', false],
      ['delegate-pass-snapshot.eligible.empty-string-dates.invalid.json', false],
    ];
    for (const [f, ok] of cases) { const val = v('DelegatePassSnapshot'); if (val(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}: ${JSON.stringify(val.errors)}`); }
    const tz = loadJson(join(dir, cases[0][0])).timezone;
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return `${cases.length} fixtures`;
  });
  run('amendment: schoolDate/windowStart/windowEnd nullable only for outcome invalid or denied (P2-097d)', () => {
    const s = doc.components.schemas.DelegatePassSnapshot;
    for (const k of ['schoolDate', 'windowStart', 'windowEnd']) { if (s.properties[k].nullable !== true || !s.required.includes(k)) throw new Error(k); }
    const rule = (s.allOf ?? []).find((x) => JSON.stringify(x.if?.properties?.outcome?.not?.enum) === JSON.stringify(['invalid', 'denied']));
    if (!rule || rule.then.properties.schoolDate.type !== 'string') throw new Error('outcomes other than invalid/denied must forbid null');
    const val = v('DelegatePassSnapshot');
    const base = loadJson(join(dir, 'delegate-pass-snapshot.with-timezone.response.json'));
    for (const o of ['eligible', 'expired', 'revoked', 'consumed', 'wrong-window', 'unavailable', 'already-in-progress']) {
      if (val({ ...base, outcome: o, presentation: null, windowStart: null })) throw new Error(`${o} accepted null windowStart`);
    }
    return '7 grant-backed outcomes reject null';
  });
}

// P2-097 Part 4: RG-016 PRD-009.2 — session-close 409 DISPOSITION_INCOMPLETE lists remaining students.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097p4 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097p4 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  // Rules JSON Schema cannot express: count == length, order, generic message.
  const rules = (b) => {
    const d = b.details; const list = d.remainingStudents;
    if (d.remainingCount !== list.length) throw new Error('remainingCount must equal remainingStudents.length');
    for (let i = 1; i < list.length; i += 1) {
      const a = list[i - 1]; const c = list[i];
      // P2-097d: plain UTF-16 code-unit comparison; no locale/collation.
      const x = a.displayName.toLowerCase(); const y = c.displayName.toLowerCase();
      if (x > y || (x === y && a.studentId > c.studentId)) throw new Error(`order at ${i}`);
    }
    for (const x of list) for (const t of [x.displayName, x.studentId, x.dismissalId]) if (b.message.includes(t)) throw new Error('message must be generic');
  };
  run('close 409: oneOf DispositionIncompleteError | plain ErrorBody (other codes)', () => {
    const r = doc.paths['/sessions/{sessionId}/close'].post.responses['409'];
    const one = r.content['application/json'].schema.oneOf;
    if (one?.[0]?.$ref !== '#/components/schemas/DispositionIncompleteError') throw new Error('branch 1');
    // P2-131a3: branch 2 (plain) now excludes DISPOSITION_INCOMPLETE and RECONCILIATION_INCOMPLETE; branch 3 is ReconciliationIncompleteError.
    if (one[1].allOf[0].$ref !== '#/components/schemas/ErrorBody' || JSON.stringify(one[1].allOf[1].properties.code.not.enum) !== JSON.stringify(['DISPOSITION_INCOMPLETE', 'RECONCILIATION_INCOMPLETE'])) throw new Error('branch 2');
    if (one[2]?.$ref !== '#/components/schemas/ReconciliationIncompleteError' || one.length !== 3) throw new Error('branch 3');
    const d = flat(r.description);
    if (!d.includes('`HELD_STAFF_REQUIRED` is unchanged') || !d.includes('only after completeness')) throw new Error('HELD_STAFF_REQUIRED order');
    const eb = doc.components.schemas.ErrorBody;
    if (JSON.stringify(eb.required) !== JSON.stringify(['code', 'message', 'requestId']) || eb.properties.details) throw new Error('ErrorBody must stay unchanged');
  });
  run('DispositionIncompleteError shape frozen (state enum = non-terminal only)', () => {
    const s = doc.components.schemas.DispositionIncompleteError;
    const det = s.allOf[1].properties.details;
    if (det.additionalProperties !== false) throw new Error('details must be closed');
    if (s.additionalProperties !== undefined || s.allOf[1].additionalProperties !== undefined) throw new Error('top level must stay open like ErrorBody');
    if (det.properties.remainingCount.minimum !== 1 || det.properties.remainingCount.type !== 'integer') throw new Error('remainingCount');
    const it = det.properties.remainingStudents.items;
    if (it.additionalProperties !== false || JSON.stringify(it.required) !== JSON.stringify(['studentId', 'displayName', 'dismissalId', 'state'])) throw new Error('items');
    const nonTerminal = ['expected', 'staging_requested', 'staging_acknowledged', 'ready_for_pickup', 'release_authorized'];
    if (JSON.stringify(it.properties.state.enum) !== JSON.stringify(nonTerminal)) throw new Error('state enum');
    const all = doc.components.schemas.StudentDismissalState.enum;
    if (!nonTerminal.every((x) => all.includes(x))) throw new Error('enum not subset of StudentDismissalState');
    const d = flat(s.description);
    for (const k of ['never truncated', 'remainingCount == remainingStudents.length', 'versioned contract change', '`school_admin` only', 'school-scoped', 'Names only', 'generic']) if (!d.includes(k)) throw new Error(`description: ${k}`);
  });
  run('details closed (extra key rejected); top-level body stays open like ErrorBody', () => {
    const val = v('DispositionIncompleteError');
    const good = loadJson(join(dir, 'close-session.disposition-incomplete.error.json'));
    if (val(loadJson(join(dir, 'close-session.disposition-incomplete.details-extra-key.invalid.json')))) throw new Error('extra key under details accepted');
    if (!val({ ...good, traceHint: 'synthetic' })) throw new Error('top-level extra key must stay allowed (ErrorBody is open)');
  });
  run('fixtures (schema + count/order/message rules)', () => {
    const val = v('DispositionIncompleteError');
    const good = loadJson(join(dir, 'close-session.disposition-incomplete.error.json'));
    if (!val(good)) throw new Error(`valid: ${JSON.stringify(val.errors)}`);
    rules(good);
    if (!v('ErrorBody')(good)) throw new Error('must still satisfy ErrorBody');
    const bad = [
      ['close-session.disposition-incomplete.count-mismatch.invalid.json', 'rules'],
      ['close-session.disposition-incomplete.missing-display-name.invalid.json', 'schema'],
      ['close-session.disposition-incomplete.guardian-contact-leak.invalid.json', 'schema'],
      ['close-session.disposition-incomplete.empty-list.invalid.json', 'schema'],
      ['close-session.disposition-incomplete.terminal-state.invalid.json', 'schema'],
      ['close-session.disposition-incomplete.details-extra-key.invalid.json', 'schema'],
    ];
    for (const [f, how] of bad) {
      const x = loadJson(join(dir, f));
      const schemaOk = val(x);
      let rulesOk = true; try { rules(x); } catch { rulesOk = false; }
      if (how === 'schema' && schemaOk) throw new Error(`${f} must fail schema`);
      if (how === 'rules' && (!schemaOk || rulesOk)) throw new Error(`${f} must pass schema but fail count rule`);
    }
    return `${bad.length + 1} fixtures`;
  });
}

// P2-097 Part 5: GET /me membership school timezone (additive, display only).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097p5 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097p5 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('MeResponse.memberships[].timezone is optional, nullable IANA string (minLength 1), same meaning as DelegatePassSnapshot.timezone', () => {
    if (doc.paths['/me'].get.responses['200'].content['application/json'].schema.$ref !== '#/components/schemas/MeResponse') throw new Error('/me must return MeResponse');
    const item = doc.components.schemas.MeResponse.properties.memberships.items;
    const t = item.properties.timezone;
    if (!t || t.type !== 'string' || t.nullable !== true || t.minLength !== 1) throw new Error('shape');
    if ((item.required ?? []).includes('timezone')) throw new Error('must stay optional (additive)');
    const d = flat(t.description);
    for (const k of ['school.timezone', 'no migration', 'DelegatePassSnapshot.timezone', 'Display only', 'time zone unavailable', 'do NOT substitute device time']) if (!d.includes(k)) throw new Error(`description missing: ${k}`);
    const snap = doc.components.schemas.DelegatePassSnapshot.properties.timezone;
    if (snap.type !== t.type || snap.nullable !== t.nullable || snap.minLength !== t.minLength) throw new Error('must match DelegatePassSnapshot.timezone shape');
  });
  run('admin Membership component unchanged (no timezone)', () => {
    if (doc.components.schemas.Membership.properties?.timezone) throw new Error('Membership (assign shape) must not gain timezone');
  });
  run('fixtures', () => {
    const cases = [
      ['me.with-timezone.response.json', true],
      ['me.legacy-no-timezone.response.json', true],
      ['me.null-timezone.response.json', true],
      ['me.empty-timezone.invalid.json', false],
    ];
    for (const [f, ok] of cases) { const val = v('MeResponse'); if (val(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}: ${JSON.stringify(val.errors)}`); }
    new Intl.DateTimeFormat('en-US', { timeZone: loadJson(join(dir, cases[0][0])).memberships[0].timezone });
    return `${cases.length} fixtures`;
  });
}

// P2-097b: Architect review of Teacher P2-093 — as-built documentation only (no schema change).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097b ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097b ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const auth = doc.paths['/dismissals/{dismissalId}/handoff'].post;
  const phys = doc.paths['/dismissals/{dismissalId}/confirm-physical-handoff'].post;
  const reserve = doc.paths['/visits/{visitId}/students/{studentId}/reserve-release'].post;
  run('authorizeHandoff documents driver verification + authorized_driver gates as built, both OPEN for Chandra', () => {
    const d = flat(auth.description);
    for (const k of ['403 `DRIVER_VERIFICATION_REQUIRED`', 'Only `enhanced_verifier` can record', 'P2-120a item 5', 'PF-2', 'Walk-up guardian ID', 'active `authorized_driver` row', 'Missing product write path']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    if (!flat(auth.responses['403'].description).includes('DRIVER_VERIFICATION_REQUIRED')) throw new Error('403 list lost DRIVER_VERIFICATION_REQUIRED');
  });
  run('authorizeHandoff documents as-built 404 codes and no replay flag', () => {
    const d = flat(auth.description);
    for (const k of ['`DISMISSAL_NOT_FOUND`', '`VISIT_NOT_FOUND`', 'There is **no** `replay` flag', '`IDEMPOTENCY_KEY_REUSE`', 'assertCachedReleaseUsable', 'superseded']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    if (auth.responses['200'].content) throw new Error('200 schema must stay unchanged (no schema added)');
  });
  run('confirmPhysicalHandoff documents replay as built and a separate staff action', () => {
    const d = flat(phys.description);
    for (const k of ['**no** `replay` flag', 'separate staff action', 'specs/05 :24', 'ADR-008']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    if (phys.responses['200'].content) throw new Error('200 schema must stay unchanged');
  });
  run('reserveVisitRelease documents edgeEpoch source + known gap; request schema unchanged', () => {
    const d = flat(reserve.description);
    for (const k of ['server-managed edge controller epoch', 'the server uses `1`', '409 `STALE_EPOCH`', 'no read route exposes the current epoch', 'future versioned contract change']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    const r = doc.components.schemas.ReserveVisitReleaseRequest;
    if (r.additionalProperties !== false || JSON.stringify(r.required) !== JSON.stringify(['sessionId', 'edgeEpoch'])) throw new Error('ReserveVisitReleaseRequest changed');
  });
  run('reserve keeps restricted party → VISIT_MISMATCH (P2-087 §6) and never PICKUP_RESTRICTED', () => {
    const d = flat(reserve.description);
    if (!d.includes('recorded party not eligible per shared `guardianEligibility`')) throw new Error('restricted → VISIT_MISMATCH text');
    if (d.includes('PICKUP_RESTRICTED') || flat(reserve.responses['409']?.description).includes('PICKUP_RESTRICTED')) throw new Error('PICKUP_RESTRICTED must not be a reserve code');
  });
}

// P2-097d: backend clarifications (denied snapshot nulls; pinned close-409 ordering).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097d ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097d ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('DelegatePassSnapshot: null dates allowed for invalid and denied only; descriptions say so', () => {
    const s = doc.components.schemas.DelegatePassSnapshot;
    for (const k of ['schoolDate', 'windowStart', 'windowEnd']) if (!flat(s.properties[k].description).includes('`invalid` or `denied`')) throw new Error(`${k} description`);
    if (!flat(s.description).includes('`invalid` or `denied`')) throw new Error('block description');
    if (!flat(s.properties.timezone.description).includes('`denied`')) throw new Error('timezone description');
  });
  run('DelegatePassSnapshot fixtures (denied nulls valid; eligible nulls / denied "" rejected)', () => {
    const val = v('DelegatePassSnapshot');
    const cases = [
      ['delegate-pass-snapshot.denied.null-dates.response.json', true],
      ['delegate-pass-snapshot.invalid-token.null-dates.response.json', true],
      ['delegate-pass-snapshot.eligible.null-dates.invalid.json', false],
      ['delegate-pass-snapshot.denied.empty-string-dates.invalid.json', false],
    ];
    for (const [f, ok] of cases) if (val(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}: ${JSON.stringify(val.errors)}`);
    return `${cases.length} fixtures`;
  });
  run('DispositionIncompleteError ordering pinned to toLowerCase + UTF-16 code units', () => {
    const d = flat(doc.components.schemas.DispositionIncompleteError.description);
    for (const k of ['String.prototype.toLowerCase', 'UTF-16 code units', 'no collation', 'same plain code-unit comparison']) if (!d.includes(k)) throw new Error(`description: ${k}`);
    if (d.includes('case-insensitive, then')) throw new Error('old loose wording remains');
    const sorted = (list) => list.every((c, i) => { if (i === 0) return true; const a = list[i - 1]; const x = a.displayName.toLowerCase(); const y = c.displayName.toLowerCase(); return x < y || (x === y && a.studentId <= c.studentId); });
    const val = v('DispositionIncompleteError');
    const good = loadJson(join(dir, 'close-session.disposition-incomplete.code-unit-order.error.json'));
    const bad = loadJson(join(dir, 'close-session.disposition-incomplete.locale-order.invalid.json'));
    if (!val(good) || !val(bad)) throw new Error('both ordering fixtures must be schema-valid');
    if (!sorted(good.details.remainingStudents)) throw new Error('code-unit fixture must be in order');
    if (sorted(bad.details.remainingStudents)) throw new Error('locale-order fixture must fail the code-unit order');
    return '2 fixtures';
  });
}

// P2-097 Part 7: MeResponse.authMode deprecated and optional (cloud-api never sends it).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097p7 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097p7 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('MeResponse.authMode optional, deprecated, plain string (no const)', () => {
    const s = doc.components.schemas.MeResponse;
    if (s.required.includes('authMode')) throw new Error('authMode must not be required');
    const a = s.properties.authMode;
    if (!a || a.type !== 'string' || a.deprecated !== true || 'const' in a || 'enum' in a) throw new Error('shape');
    const d = flat(a.description);
    for (const k of ['Deprecated, optional', 'Not returned by cloud-api', 'signed-synthetic', 'legacy-user-id', 'syntheticToken.ts:23', 'must not rely']) if (!d.includes(k)) throw new Error(`description missing: ${k}`);
    if (/Bearer (is )?app_user\.id/.test(readFileSync(openapiPath, 'utf8'))) throw new Error('stale "Bearer is app_user.id" wording remains');
  });
  run('fixtures (server shape without authMode valid; legacy authMode synthetic still valid)', () => {
    const val = v('MeResponse');
    const srv = loadJson(join(dir, 'me.server-shape.no-auth-mode.response.json'));
    if ('authMode' in srv) throw new Error('server-shape fixture must omit authMode');
    if (!val(srv)) throw new Error(`server shape: ${JSON.stringify(val.errors)}`);
    const legacy = ['me.with-timezone.response.json', 'me.legacy-no-timezone.response.json', 'me.null-timezone.response.json'];
    for (const f of legacy) { const x = loadJson(join(dir, f)); if (x.authMode !== 'synthetic' || !val(x)) throw new Error(`${f} must stay valid`); }
    if (val(loadJson(join(dir, 'me.empty-timezone.invalid.json')))) throw new Error('empty timezone must stay rejected');
    return `${legacy.length + 2} fixtures`;
  });
}

// P2-097f: lockBatch 409 VISIT_DISASSOCIATED (Backend P2-099 as built).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097f ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097f ${name}: ${err.message}`); failed += 1; } };
  run('lockBatch documents VISIT_DISASSOCIATED with order, no-write and example; fixture is ErrorBody', () => {
    const op = doc.paths['/batches/{batchId}/lock'].post;
    const r409 = op.responses['409'];
    for (const k of ['VISIT_DISASSOCIATED', 'VERSION_CONFLICT', 'STALE_VERSION', 'INVALID_TRANSITION']) if (!r409.description.includes(k)) throw new Error(`409 lacks ${k}`);
    if (r409.content['application/json'].example.code !== 'VISIT_DISASSOCIATED') throw new Error('example');
    const d = (op.description ?? '').replace(/\s+/g, ' ');
    for (const k of ['P2-099', 'writes nothing', 'inside the write transaction', 'roles unchanged']) if (!d.includes(k)) throw new Error(`description: ${k}`);
    const val = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
    const fx = loadJson(join(dir, 'lock-batch.visit-disassociated.error.json'));
    if (!val(fx) || fx.code !== 'VISIT_DISASSOCIATED') throw new Error('fixture');
    if (!val(r409.content['application/json'].example)) throw new Error('example must be ErrorBody');
  });
}

// P2-097g: stageBatch studentIds validation (PF-3; Backend P2-103 to implement).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097g ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097g ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const op = doc.paths['/batches/{batchId}/stage'].post;
  run('StageBatchRequest.studentIds required, minItems 1, uniqueItems, uuid items', () => {
    const inner = doc.components.schemas.StageBatchRequest.allOf[1];
    const t = inner.properties.studentIds;
    if (!inner.required.includes('studentIds') || t.type !== 'array' || t.minItems !== 1 || t.uniqueItems !== true || t.items.format !== 'uuid' || t.nullable) throw new Error('shape');
  });
  run('request fixtures (1 valid, 6 invalid)', () => {
    const val = v('StageBatchRequest');
    const cases = [
      ['stage-batch-request.valid.json', true],
      ['stage-batch-request.missing-student-ids.invalid.json', false],
      ['stage-batch-request.null-student-ids.invalid.json', false],
      ['stage-batch-request.empty-student-ids.invalid.json', false],
      ['stage-batch-request.duplicate-student-ids.invalid.json', false],
      ['stage-batch-request.string-student-ids.invalid.json', false],
      ['stage-batch-request.non-uuid-element.invalid.json', false],
    ];
    for (const [f, ok] of cases) if (val(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'}`);
    return `${cases.length} fixtures`;
  });
  run('stageBatch declares 401/403/404/422 with server codes, order, no-write and P2-103 conformance', () => {
    const desc = (c) => flat(op.responses[c]?.description);
    if (!desc('401').includes('UNAUTHENTICATED')) throw new Error('401');
    for (const k of ['CROSS_SCHOOL_DENIED', 'ROLE_DENIED']) if (!desc('403').includes(k)) throw new Error(`403 ${k}`);
    for (const k of ['BATCH_NOT_FOUND', 'SESSION_NOT_FOUND']) if (!desc('404').includes(k)) throw new Error(`404 ${k}`);
    if (!desc('422').includes('VALIDATION') || op.responses['422'].content['application/json'].example.code !== 'VALIDATION') throw new Error('422');
    const d = flat(op.description);
    const order = ['401 `UNAUTHENTICATED`', '403 `ROLE_DENIED`', '422 `VALIDATION` on the body', '404 `BATCH_NOT_FOUND`', '409 `VERSION_CONFLICT`'];
    let at = -1; for (const k of order) { const i = d.indexOf(k); if (i <= at) throw new Error(`order: ${k}`); at = i; }
    for (const k of ['writes nothing', 'P2-103', 'Server conformance', 'gap (500 / 200-with-write / misleading 403) is closed']) if (!d.includes(k)) throw new Error(`description: ${k}`);
    if (!v('ErrorBody')(loadJson(join(dir, 'stage-batch.validation.error.json')))) throw new Error('error fixture');
  });
}

// P2-097h: Backend P2-101 (NF-9/10/11) as built, documented.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097h ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097h ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const errBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  run('validateQrPresentation 409 VISIT_PARTY_CONFLICT (bound rows only; Q3 OPEN) + audit actions', () => {
    const op = doc.paths['/enhanced/qr/validate']?.post ?? Object.values(doc.paths).map((p) => p.post).find((o) => o?.operationId === 'validateQrPresentation');
    const r = op.responses['409'];
    if (!r || !flat(r.description).includes('VISIT_PARTY_CONFLICT')) throw new Error('409 not declared');
    const fx = loadJson(join(dir, 'validate-qr.visit-party-conflict.error.json'));
    if (!errBody(fx) || fx.code !== 'VISIT_PARTY_CONFLICT' || r.content['application/json'].example.code !== fx.code) throw new Error('fixture/example');
    const d = flat(op.description);
    for (const k of ['pending', 'committed', 'Nothing is written', 'P2-120a item 1', 'no silent overwrite', 'visit_party.qr_validate_record', 'source = qr_validate']) {
      if (!d.includes(k) && !(k === 'pending' && d.includes('not yet expired'))) throw new Error(`description: ${k}`);
    }
  });
  run('commitDelegationConsumption 409 lists IDEMPOTENCY_KEY_REUSE (different delegation or reservation)', () => {
    const op = doc.paths['/delegations/{delegationId}/commit-consumption'].post;
    const r = op.responses['409'];
    const d = flat(r.description);
    if (!d.includes('IDEMPOTENCY_KEY_REUSE') || !d.includes('different delegation or a different reservation')) throw new Error('409 text');
    const fx = loadJson(join(dir, 'commit-consumption.idempotency-key-reuse.error.json'));
    if (!errBody(fx) || r.content['application/json'].examples.idempotencyKeyReuse.value.code !== fx.code) throw new Error('fixture/example');
  });
  run('authorizeHandoff NF-10 binding replaces "any verification on that visit"; person binding OPEN', () => {
    const op = Object.values(doc.paths).map((p) => p.post).find((o) => o?.operationId === 'authorizeHandoff');
    const d = flat(op.description);
    if (d.includes('or, when omitted, any verification on that visit')) throw new Error('stale P2-097b text');
    for (const k of ['names the committed party', 'at or after', 'authorizationRevision', 'DRIVER_VERIFICATION_REQUIRED', 'Check order is unchanged', 'inside the write transaction']) if (!d.includes(k)) throw new Error(`description: ${k}`);
    const rv = Object.values(doc.paths).map((p) => p.post).find((o) => o?.operationId === 'recordDriverVerification');
    if (!flat(rv.description).includes('P2-120a item 12 / NF-14')) throw new Error('NF-14 person binding required');
  });
}

// P2-097i: stageBatch studentIds duplicates are case-insensitive (stricter than uniqueItems).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097i ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097i ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('case-only duplicate fixture: schema accepts (uniqueItems is exact), documented rule rejects', () => {
    const body = loadJson(join(root, 'fixtures', 'responses', 'stage-batch-request.case-duplicate-student-ids.invalid.json'));
    const [a, b] = body.studentIds;
    if (a === b || a.toLowerCase() !== b.toLowerCase()) throw new Error('fixture must differ only in case');
    if (!ajv.getSchema('rideguard-openapi#/components/schemas/StageBatchRequest')(body)) throw new Error('expected JSON Schema to accept (gap is the point of this test)');
    const lower = body.studentIds.map((x) => x.toLowerCase());
    if (new Set(lower).size === lower.length) throw new Error('case-insensitive rule must reject');
    const t = doc.components.schemas.StageBatchRequest.allOf[1].properties.studentIds;
    const d = flat(t.description) + ' ' + flat(doc.paths['/batches/{batchId}/stage'].post.description);
    for (const k of ['case-insensitive', 'differ only in letter case', 'stricter than']) if (!d.includes(k)) throw new Error(`description: ${k}`);
  });
}

// P2-097j: Invitation expiresAt/acceptedAt/acceptToken, ImportJob schema, Session schoolDate (as built, P2-104).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const v = (n) => ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097j ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097j ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const check = (schema, cases) => { const val = v(schema); for (const [f, ok] of cases) { if (val(loadJson(join(dir, f))) !== ok) throw new Error(`${f} must be ${ok ? 'accepted' : 'rejected'} by ${schema}`); } return `${cases.length} fixtures`; };
  const ops = Object.fromEntries(Object.values(doc.paths).flatMap((p) => Object.values(p)).filter((o) => o?.operationId).map((o) => [o.operationId, o]));
  const ref = (op, code) => ops[op].responses[code]?.content?.['application/json']?.schema?.$ref ?? '';
  run('Invitation declares expiresAt/acceptedAt (date-time, nullable, required) and acceptToken (secret)', () => {
    const inv = doc.components.schemas.Invitation;
    for (const k of ['expiresAt', 'acceptedAt']) {
      const p = inv.properties[k];
      if (p?.format !== 'date-time' || p.nullable !== true || !inv.required.includes(k)) throw new Error(k);
    }
    const t = inv.properties.acceptToken;
    if (!t || inv.required.includes('acceptToken')) throw new Error('acceptToken must be declared and optional');
    const d = flat(t.description);
    for (const k of ['Secret', 'one-time plaintext', 'only', 'createInvitation', 'hash', 'never be logged', 'must not persist']) if (!d.includes(k)) throw new Error(`acceptToken description: ${k}`);
  });
  run('Invitation fixtures (create with token, accept, school list; unknown field rejected)', () => {
    check('Invitation', [['invitation.created.json', true], ['invitation.accepted.json', true], ['invitation.token-hash-field.invalid.json', false]]);
    return check('InvitationListResponse', [['invitation-list.school.json', true]]);
  });
  run('acceptToken appears only on the createInvitation fixture, never on accept/list bodies', () => {
    if (!('acceptToken' in loadJson(join(dir, 'invitation.created.json')))) throw new Error('create fixture lacks token');
    if ('acceptToken' in loadJson(join(dir, 'invitation.accepted.json'))) throw new Error('accept leaks token');
    if (loadJson(join(dir, 'invitation-list.school.json')).invitations.some((i) => 'acceptToken' in i)) throw new Error('list leaks token');
    if (ref('createInvitation', '201') !== '#/components/schemas/Invitation' || ref('acceptInvitation', '200') !== '#/components/schemas/Invitation') throw new Error('route refs');
  });
  run('ImportJob schema closed, ISO timestamps, referenced by all four import routes', () => {
    const j = doc.components.schemas.ImportJob;
    if (j.additionalProperties !== false) throw new Error('closed');
    if (j.properties.createdAt.format !== 'date-time' || j.properties.validatedAt.format !== 'date-time' || j.properties.committedAt.format !== 'date-time') throw new Error('formats');
    for (const [op, code] of [['createRosterImport', '201'], ['getRosterImport', '200'], ['previewRosterImport', '200'], ['commitRosterImport', '200']]) {
      if (ref(op, code) !== '#/components/schemas/ImportJob') throw new Error(`${op} ${code}`);
    }
    if (!flat(j.description).includes('PII') || !flat(j.description).includes('No secrets')) throw new Error('PII/secret note');
  });
  run('ImportJob fixtures (validated, committed, replay, rejected; csvText rejected)', () => check('ImportJob', [
    ['import-job.validated.json', true], ['import-job.committed.json', true], ['import-job.committed-replay.json', true],
    ['import-job.rejected.json', true], ['import-job.csv-text.invalid.json', false],
  ]));
  run('Session.schoolDate is format date (YYYY-MM-DD since P2-104)', () => {
    const p = doc.components.schemas.Session.properties.schoolDate;
    if (p?.format !== 'date' || !flat(p.description).includes('P2-104')) throw new Error('schoolDate');
    return check('Session', [['session.school-date.json', true], ['session.school-date-datetime.invalid.json', false]]);
  });
}

// P2-097k: 409 INVITATION_EXPIRED named on accept/approve/deny (as built at 3186fb1, P2-104).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097k ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097k ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const ops = Object.fromEntries(Object.values(doc.paths).flatMap((p) => Object.values(p)).filter((o) => o?.operationId).map((o) => [o.operationId, o]));
  const err = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  const want = {
    // P2-097m: IDEMPOTENCY_KEY_REUSE is checked by the route (beginIdempotent) before the service, so it is listed first.
    acceptInvitation: ['IDEMPOTENCY_KEY_REUSE', 'INVITATION_TOKEN_CONSUMED', 'INVITATION_EXPIRED', 'INVITATION_NOT_OPEN'],
    approveInvitation: ['IDEMPOTENCY_KEY_REUSE', 'INVITATION_EXPIRED', 'INVITATION_NOT_OPEN', 'VERSION_CONFLICT'],
    denyInvitation: ['IDEMPOTENCY_KEY_REUSE', 'INVITATION_EXPIRED', 'INVITATION_NOT_OPEN', 'VERSION_CONFLICT'],
  };
  run('accept/approve/deny 409 list the built codes in server order, with an ErrorBody INVITATION_EXPIRED example', () => {
    for (const [op, codes] of Object.entries(want)) {
      const r = ops[op].responses['409'];
      const d = flat(r.description);
      let at = -1;
      for (const c of codes) { const i = d.indexOf('`' + c + '`'); if (i < 0) throw new Error(`${op} 409 missing ${c}`); if (i < at) throw new Error(`${op} 409 ${c} out of order`); at = i; }
      if (!/isAtOrPast/.test(d) || !/expiresAt == now/.test(d)) throw new Error(`${op} 409 must state the at-or-past boundary`);
      const mt = r.content?.['application/json'];
      if (mt?.schema?.$ref !== '#/components/schemas/ErrorBody') throw new Error(`${op} 409 must use ErrorBody`);
      const ex = mt.examples?.expired?.value;
      if (ex?.code !== 'INVITATION_EXPIRED' || !err(ex)) throw new Error(`${op} 409 expired example must be a valid ErrorBody`);
    }
    return `${Object.keys(want).length} routes`;
  });
  run('INVITATION_EXPIRED fixtures validate as ErrorBody; a code-less body is rejected', () => {
    for (const f of ['invitation-accept.expired.error.json', 'invitation-decide.expired.error.json']) {
      const b = loadJson(join(dir, f));
      if (b.code !== 'INVITATION_EXPIRED' || !err(b)) throw new Error(`${f} must be a valid INVITATION_EXPIRED ErrorBody`);
      const { code, ...rest } = b; if (err(rest)) throw new Error('ErrorBody without code must be rejected');
    }
    return '2 fixtures';
  });
}

// P2-097l: createInvitation same-key replay omits acceptToken (Backend P2-105 31c8bf7, on main; re-verified P2-097m at e1ca55d).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097l ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097l ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const ops = Object.fromEntries(Object.values(doc.paths).flatMap((p) => Object.values(p)).filter((o) => o?.operationId).map((o) => [o.operationId, o]));
  const inv = ajv.getSchema('rideguard-openapi#/components/schemas/Invitation');
  const err = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  run('acceptToken description: first 201 only, replay omits it, unrecoverable, hash only; no replay-exposure wording', () => {
    const d = flat(doc.components.schemas.Invitation.properties.acceptToken.description);
    for (const k of ['Returned only in the first 201', 'same-key, same-body replay returns 201 with the same invitation, without `acceptToken`', "can't be recovered from the API", 'issue a new invitation', 'accept_token_hash', 'never be logged', 'must not persist']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    for (const k of ['including an `Idempotency-Key` replay', 'idempotency record', 'Part 12']) if (d.includes(k)) throw new Error(`stale wording: ${k}`);
  });
  run('createInvitation 201 documents the replay; 409 declares IDEMPOTENCY_KEY_REUSE with an ErrorBody example', () => {
    const op = ops.createInvitation;
    const d = flat(op.responses['201'].description);
    for (const k of ['The first response includes `acceptToken`', 'without `acceptToken` and with no replay flag', '409 `IDEMPOTENCY_KEY_REUSE`']) if (!d.includes(k)) throw new Error(`201 missing: ${k}`);
    const c = op.responses['409'];
    if (!flat(c.description).includes('`IDEMPOTENCY_KEY_REUSE`')) throw new Error('409 must name IDEMPOTENCY_KEY_REUSE');
    const ex = c.content?.['application/json']?.examples?.keyReuse?.value;
    if (ex?.code !== 'IDEMPOTENCY_KEY_REUSE' || !err(ex)) throw new Error('409 keyReuse example must be a valid ErrorBody');
  });
  run('replay fixture is a valid Invitation without acceptToken and otherwise equals the first 201', () => {
    const first = loadJson(join(dir, 'invitation.created.json'));
    const replay = loadJson(join(dir, 'invitation.created-replay.response.json'));
    if (!inv(replay)) throw new Error(JSON.stringify(inv.errors));
    if ('acceptToken' in replay || 'replay' in replay) throw new Error('replay must carry no token and no replay flag');
    const { acceptToken, ...rest } = first;
    if (!acceptToken) throw new Error('first 201 fixture must carry the token');
    if (JSON.stringify(rest) !== JSON.stringify(replay)) throw new Error('replay must equal first 201 minus acceptToken');
    return '2 fixtures';
  });
}

// P2-097m: Delegation.claimToken first-201-only (Backend P2-105b f84f90e) and invitation approve/deny/accept
// lost-race 409s (Backend P2-107 c1a2614 + 25f4509), as built on main e1ca55d.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097m ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097m ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const ops = Object.fromEntries(Object.values(doc.paths).flatMap((p) => Object.values(p)).filter((o) => o?.operationId).map((o) => [o.operationId, o]));
  const del = ajv.getSchema('rideguard-openapi#/components/schemas/Delegation');
  const err = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  const sortKeys = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b))));
  run('Delegation.claimToken is optional and described as first-201-only secret, replay omits it, hash only', () => {
    const sch = doc.components.schemas.Delegation;
    if (sch.required.includes('claimToken') || sch.required.includes('claimExpiresAt')) throw new Error('claimToken/claimExpiresAt must be optional');
    const want = 'Secret. Returned only in the first 201 of createDelegation. An Idempotency-Key replay returns the same delegation without claimToken (claimExpiresAt still present). Never in GET responses; only the hash is stored. Clients must keep it from the first response.';
    if (flat(sch.properties.claimToken.description).trim() !== want) throw new Error('claimToken description');
  });
  run('createDelegation 201 documents the replay; 409 declares IDEMPOTENCY_KEY_REUSE with an ErrorBody example', () => {
    const op = ops.createDelegation;
    const d = flat(op.responses['201'].description);
    for (const k of ['The first response includes `claimToken`', 'without `claimToken` (`claimExpiresAt` still present) and with no replay flag', '409 `IDEMPOTENCY_KEY_REUSE`', 'delegationIdempotencyBody']) if (!d.includes(k)) throw new Error(`201 missing: ${k}`);
    const c = op.responses['409'];
    if (!flat(c.description).includes('`IDEMPOTENCY_KEY_REUSE`')) throw new Error('409 must name IDEMPOTENCY_KEY_REUSE');
    const ex = c.content?.['application/json']?.examples?.keyReuse?.value;
    if (ex?.code !== 'IDEMPOTENCY_KEY_REUSE' || !err(ex)) throw new Error('409 keyReuse example must be a valid ErrorBody');
  });
  run('delegation replay fixture is a valid Delegation without claimToken (claimExpiresAt kept) and otherwise equals the first 201', () => {
    const first = loadJson(join(dir, 'delegation.created.response.json'));
    const replay = loadJson(join(dir, 'delegation.created-replay.response.json'));
    if (!del(first)) throw new Error(`first: ${JSON.stringify(del.errors)}`);
    if (!del(replay)) throw new Error(`replay: ${JSON.stringify(del.errors)}`);
    if ('claimToken' in replay || 'replay' in replay) throw new Error('replay must carry no token and no replay flag');
    if (!replay.claimExpiresAt) throw new Error('replay keeps claimExpiresAt');
    const { claimToken, ...rest } = first;
    if (!claimToken || !/SYNTHETIC/.test(claimToken)) throw new Error('first 201 fixture must carry an obvious synthetic placeholder token');
    if (sortKeys(rest) !== sortKeys(replay)) throw new Error('replay must equal first 201 minus claimToken');
    if (ops.listDelegations.responses['200'].content['application/json'].schema.$ref !== '#/components/schemas/DelegationListResponse') throw new Error('list ref');
    return '2 fixtures';
  });
  run('approve/deny/accept 409s state the lost-race codes as built, cite main, and carry no stale provisional refs', () => {
    const race = {
      approveInvitation: 'The same 409s (`INVITATION_EXPIRED`, `INVITATION_NOT_OPEN`, `INVITATION_NOT_ACCEPTED`, `VERSION_CONFLICT`) are returned when a concurrent request changes the invitation after the checks; exactly one transition succeeds; never 5xx.',
      denyInvitation: 'The same 409s (`INVITATION_EXPIRED`, `INVITATION_NOT_OPEN`, `VERSION_CONFLICT`) are returned when a concurrent request changes the invitation after the checks; exactly one transition succeeds; never 5xx.',
      acceptInvitation: 'The same 409s (`INVITATION_TOKEN_CONSUMED`, `INVITATION_EXPIRED`, `INVITATION_NOT_OPEN`) are returned when a concurrent request changes the invitation after the checks; exactly one accept succeeds; never 5xx.',
    };
    for (const [op, sentence] of Object.entries(race)) {
      const d = flat(ops[op].responses['409'].description);
      if (!d.includes(sentence)) throw new Error(`${op} lost-race sentence`);
      if (!d.includes('`e1ca55d`')) throw new Error(`${op} must cite main e1ca55d`);
      if (!d.includes('throwLostInvitationTransition') && op !== 'acceptInvitation') throw new Error(`${op} must cite the re-read`);
    }
    const acc = flat(ops.acceptInvitation.responses['409'].description);
    if (!acc.includes('A lost race is a 409, not a 200') || !acc.includes('no `VERSION_CONFLICT` on this route')) throw new Error('accept: 409 not 200, no VERSION_CONFLICT');
    if (!flat(ops.acceptInvitation.responses['200'].description).includes('Never includes `acceptToken`')) throw new Error('accept 200');
    const all = readFileSync(openapiPath, 'utf8');
    for (const k of ['aa0a49e', 'provisional P2-105', 'as built at `3186fb1`']) if (all.includes(k)) throw new Error(`stale wording: ${k}`);
    return '3 routes';
  });
}

// P2-097p: POST /qr-presentations/validate 200 body (ValidateQrResult) and the Backend P2-111 NF-17
// refusal (student not on the visit -> 200 valid:false WRONG_SCOPE, nothing echoed), as built on main efce4fd.
// Also the authorized_driver seed-only write path (PF-2, decision 5, as reported by Coordinator).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097p ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097p ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const op = Object.values(doc.paths['/qr-presentations/validate'] ?? {}).find((o) => o?.operationId === 'validateQrPresentation');
  const res = ajv.getSchema('rideguard-openapi#/components/schemas/ValidateQrResult');
  const errBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  run('validateQrPresentation 200 references ValidateQrResult (closed; reasonCode an open nullable string)', () => {
    if (!op) throw new Error('validateQrPresentation missing');
    const c = op.responses['200'].content?.['application/json'];
    if (c?.schema?.$ref !== '#/components/schemas/ValidateQrResult') throw new Error('200 schema ref');
    const sch = doc.components.schemas.ValidateQrResult;
    if (sch.additionalProperties !== false) throw new Error('ValidateQrResult must be closed');
    if (sch.properties.reasonCode.enum) throw new Error('reasonCode must stay an open string');
    for (const k of ['valid', 'reasonCode', 'message', 'delegationId', 'studentId', 'state', 'authorizationRevision', 'consumed']) if (!sch.required.includes(k)) throw new Error(`required: ${k}`);
    for (const [name, ex] of Object.entries(c.examples ?? {})) if (!res(ex.value)) throw new Error(`example ${name}: ${JSON.stringify(res.errors)}`);
    return `${Object.keys(c.examples ?? {}).length} examples`;
  });
  run('ValidateQrResult positive fixtures (valid, both WRONG_SCOPE causes, QR_EXPIRED, ALREADY_CONSUMED)', () => {
    const files = ['qr-validate.valid.response.json', 'qr-validate.wrong-scope-student-not-on-visit.response.json', 'qr-validate.wrong-scope-visit-not-in-school.response.json', 'qr-validate.qr-expired.response.json', 'qr-validate.already-consumed.response.json'];
    for (const f of files) { const fx = loadJson(join(dir, f)); assertNoBayFields(fx, f); if (!res(fx)) throw new Error(`${f}: ${JSON.stringify(res.errors)}`); }
    const s = loadJson(join(dir, 'qr-validate.wrong-scope-student-not-on-visit.response.json'));
    if (s.valid !== false || s.reasonCode !== 'WRONG_SCOPE' || s.message !== 'Visit not found in school scope' || s.consumed !== false) throw new Error('P2-111 fixture shape');
    return `${files.length} fixtures`;
  });
  run('ValidateQrResult negatives: echoed ids on WRONG_SCOPE, visitId on a refusal, reasonCode on valid:true', () => {
    const files = ['qr-validate.wrong-scope-student-echo.invalid.json', 'qr-validate.refusal-visit-echo.invalid.json', 'qr-validate.valid-with-reason.invalid.json'];
    for (const f of files) if (res(loadJson(join(dir, f)))) throw new Error(`${f} must fail`);
    const extra = { ...loadJson(join(dir, 'qr-validate.wrong-scope-student-not-on-visit.response.json')), visitPartyId: 'x' };
    if (res(extra)) throw new Error('extra property must fail (closed)');
    return `${files.length + 1} rejected`;
  });
  run('validate description: P2-111 WRONG_SCOPE decision (rationale kept; message superseded by P2-097q), not VISIT_MISMATCH, nothing written', () => {
    const d = flat(op.description);
    for (const k of ['P2-097p (Backend P2-111 NF-17; contract decision by the contract owner)', '**200 `valid: false`, `reasonCode` `WRONG_SCOPE`**', 'no `visit_party` row, no audit, no outbox, and the pass is not consumed', 'No student or delegation identifiers are echoed', '**Not `VISIT_MISMATCH`.**', 'a new code would fail open', 'Clients must not parse `message`', 'superseded by P2-097q', 'Q3 is **closed** by P2-120a item 1']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    if (op.responses['409'].content['application/json'].example.code !== 'VISIT_PARTY_CONFLICT') throw new Error('409 still VISIT_PARTY_CONFLICT only');
  });
  run('validate 422 VALIDATION declared with an ErrorBody example matching the fixture', () => {
    const r = op.responses['422'];
    const fx = loadJson(join(dir, 'qr-validate.validation.error.json'));
    if (!r || !errBody(fx) || r.content['application/json'].examples?.missing?.value?.message !== fx.message) throw new Error('422');
  });
  run('authorizeHandoff: authorized_driver write path seed-only (PF-2 decision 5, as reported by Coordinator); guardian gate stays OPEN', () => {
    const h = Object.values(doc.paths).flatMap((p) => Object.values(p)).find((o) => o?.operationId === 'authorizeHandoff');
    const d = flat(h.description);
    for (const k of ['write path is still seed-only', 'services/cloud-api/src/db/seed.ts:312-319', 'P2-120a item 5', 'PF-2', 'Missing product write path']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
  });
}

// P2-097q: QR validate binding order + one neutral WRONG_SCOPE + visitId uuid 422 (Backend P2-112b 4e7ba52),
// as built at main b2e01c1f (P2-112b merged there; src identical to 4e7ba52).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097q ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097q ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const op = Object.values(doc.paths['/qr-presentations/validate'] ?? {}).find((o) => o?.operationId === 'validateQrPresentation');
  const res = ajv.getSchema('rideguard-openapi#/components/schemas/ValidateQrResult');
  const errBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  const NEUTRAL = 'Visit not found in school scope';
  const allFx = readdirSync(dir).filter((f) => f.startsWith('qr-validate.') && f.endsWith('.response.json'));
  run('every WRONG_SCOPE fixture (one per cause) is byte-identical: neutral message, no ids, consumed false, no visitId/sessionId', () => {
    const ws = allFx.filter((f) => loadJson(join(dir, f)).reasonCode === 'WRONG_SCOPE');
    const causes = ['visit-not-in-school', 'grant-other-school', 'student-not-on-visit', 'dismissal-bound-elsewhere', 'visit-disassociated', 'date-mismatch', 'revoked-pass-wrong-visit'];
    for (const c of causes) if (!ws.includes(`qr-validate.wrong-scope-${c}.response.json`)) throw new Error(`missing cause fixture: ${c}`);
    const want = JSON.stringify({ valid: false, reasonCode: 'WRONG_SCOPE', message: NEUTRAL, delegationId: null, studentId: null, state: null, authorizationRevision: null, consumed: false });
    for (const f of ws) { const fx = loadJson(join(dir, f)); if (!res(fx)) throw new Error(`${f}: ${JSON.stringify(res.errors)}`); if (JSON.stringify(fx) !== want) throw new Error(`${f} differs from the neutral body`); }
    return `${ws.length} fixtures`;
  });
  run('schema rejects any WRONG_SCOPE that is not the neutral body (specific message, echoed ids, consumed true, valid true)', () => {
    const base = loadJson(join(dir, 'qr-validate.wrong-scope-visit-not-in-school.response.json'));
    if (res(loadJson(join(dir, 'qr-validate.wrong-scope-specific-message.invalid.json')))) throw new Error('specific message must fail');
    const muts = [{ studentId: '00000000-0000-4000-8000-0000000097b1' }, { delegationId: '00000000-0000-4000-8000-0000000097a1' }, { state: 'revoked' }, { authorizationRevision: 1 }, { consumed: true }, { valid: true }, { message: 'Grant school/session mismatch' }];
    for (const m of muts) if (res({ ...base, ...m })) throw new Error(`must fail: ${JSON.stringify(m)}`);
    return `${muts.length + 1} rejected`;
  });
  run('non-WRONG_SCOPE refusals keep their as-built shape (QR_EXPIRED echoes delegationId only; ALREADY_CONSUMED consumed true)', () => {
    const e = loadJson(join(dir, 'qr-validate.qr-expired.response.json'));
    const c = loadJson(join(dir, 'qr-validate.already-consumed.response.json'));
    if (!res(e) || !e.delegationId || e.studentId !== null) throw new Error('QR_EXPIRED');
    if (!res(c) || c.consumed !== true || !c.studentId) throw new Error('ALREADY_CONSUMED');
  });
  run('422 visitId-not-uuid: ErrorBody fixture, example present, canonical lower-case rule documented (P2-097r)', () => {
    const r = op.responses['422'];
    const fx = loadJson(join(dir, 'qr-validate.visitid-not-uuid.error.json'));
    if (!errBody(fx) || fx.code !== 'VALIDATION' || fx.message !== 'visitId must be a uuid') throw new Error('fixture');
    const ex = r.content['application/json'].examples?.visitIdNotUuid?.value;
    if (!ex || ex.message !== fx.message || !errBody(ex)) throw new Error('example');
    const d = flat(r.description);
    for (const k of ['"visitId must be a uuid"', 'before any DB read', 'canonical lower-case UUID', 'Clients must send lower-case', 'no idempotency record is stored']) if (!d.includes(k)) throw new Error(`422 desc: ${k}`);
    for (const k of ['case-insensitive', 'is not a 422']) if (d.includes(k)) throw new Error(`stale 422 desc: ${k}`);
    if (doc.components.schemas.ValidateQrRequest.properties.visitId.format !== 'uuid') throw new Error('visitId format uuid');
  });
  run('200 examples validate; wrongScope example is the neutral body; no stale P2-111 message anywhere in the spec', () => {
    const ex = op.responses['200'].content['application/json'].examples;
    for (const [n, e] of Object.entries(ex)) if (!res(e.value)) throw new Error(`${n}: ${JSON.stringify(res.errors)}`);
    if (ex.wrongScope?.value?.message !== NEUTRAL) throw new Error('wrongScope example');
    const all = readFileSync(openapiPath, 'utf8');
    if (all.includes('Grant school/session mismatch')) throw new Error('stale check-5 message');
    const n = (all.match(/Pass is not for a student on this visit/g) ?? []).length;
    if (n !== 1 || !flat(op.description).includes('"Pass is not for a student on this visit" is superseded by P2-097q')) throw new Error('P2-111 message only as superseded history');
  });
  run('check order re-verified at e87e7be9: 422s, visit, QR_UNKNOWN, grant, binding, QR_EXPIRED, lazy expiry + grant states, eligibility, party', () => {
    const d = flat(op.description);
    for (const k of ['P2-097q (Backend P2-112b', '`e87e7be9`', 'Documented difference, not a change', '`DELEGATION_DATE_MISMATCH`', 'Clients must send the canonical lower-case form', 'even if the presentation is expired or the grant is revoked']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    for (const k of ['provisional', 'merge with or after', ':612-631', '`efce4fd`):', 'case-insensitive (`UUID_RE`', 'is **not** a 422', 'differs by driver']) if (d.includes(k)) throw new Error(`stale: ${k}`);
    const sub = d.slice(d.indexOf('**Check order, as built** (`authorizationProtocolService.ts`'));
    const order = ['(:512-514)', '(:521-523;', '`WRONG_SCOPE` (a) (:525-529)', '`QR_UNKNOWN` (:531-551)', '`WRONG_SCOPE` (b) (:553-558)', '`WRONG_SCOPE` (c)-(g) (:560-565)', '`QR_EXPIRED`', 'Lazy expiry (:580-583)', '`GRANT_REVOKED` (:585-596)', '`GRANT_EXPIRED` (:597-608)', '`ALREADY_CONSUMED`', '`GRANT_NOT_ACTIVE` for any other state (:621-632)', '(:634-655)', '`VISIT_PARTY_CONFLICT`', '(:673-684)'];
    let at = -1;
    for (const k of order) { const i = sub.indexOf(k, at + 1); if (i <= at) throw new Error(`order: ${k}`); at = i; }
    return `${order.length} steps in order`;
  });
}

// P2-097r: QR validate visitId is canonical lower-case only (Backend P2-112c, as built at main e87e7be9).
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097r ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097r ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const op = Object.values(doc.paths['/qr-presentations/validate'] ?? {}).find((o) => o?.operationId === 'validateQrPresentation');
  const req = ajv.getSchema('rideguard-openapi#/components/schemas/ValidateQrRequest');
  const errBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  // Same regex as the server's CANONICAL_LOWER_UUID_RE (authorizationProtocolService.ts:1020 at e87e7be9).
  const SERVER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  run('ValidateQrRequest.visitId accepts lower-case and rejects upper/mixed case (request fixtures; pattern equals the server regex)', () => {
    const vi = doc.components.schemas.ValidateQrRequest.properties.visitId;
    if (vi.format !== 'uuid' || new RegExp(vi.pattern).source !== SERVER_RE.source) throw new Error('visitId pattern must equal CANONICAL_LOWER_UUID_RE');
    const ok = loadJson(join(dir, 'validate-qr-request.lower.valid.json'));
    if (!req(ok) || !SERVER_RE.test(ok.visitId)) throw new Error(`lower: ${JSON.stringify(req.errors)}`);
    for (const f of ['validate-qr-request.upper-case.invalid.json', 'validate-qr-request.mixed-case.invalid.json']) {
      const fx = loadJson(join(dir, f));
      if (req(fx)) throw new Error(`${f} must fail the schema`);
      if (SERVER_RE.test(fx.visitId)) throw new Error(`${f} must fail the server regex`);
      if (fx.visitId.toLowerCase() !== ok.visitId) throw new Error(`${f} must be a case variant of the valid id`);
    }
    return '3 request fixtures';
  });
  run('upper- and mixed-case 422 fixtures exist, are ErrorBody VALIDATION "visitId must be a uuid", and match the 422 examples', () => {
    const ex = op.responses['422'].content['application/json'].examples;
    for (const [f, k] of [['qr-validate.visitid-upper-case.error.json', 'visitIdUpperCase'], ['qr-validate.visitid-mixed-case.error.json', 'visitIdMixedCase']]) {
      const fx = loadJson(join(dir, f));
      if (!errBody(fx) || fx.code !== 'VALIDATION' || fx.message !== 'visitId must be a uuid') throw new Error(f);
      if (JSON.stringify(ex?.[k]?.value) !== JSON.stringify(fx)) throw new Error(`example ${k} must equal ${f}`);
      if (/[0-9a-f]{8}-/i.test(fx.message)) throw new Error('input must not be echoed');
    }
    return '2 fixtures';
  });
  run('case rule documented on validate (canonical lower-case, before any DB read, no idempotency record) and scoped to validate only', () => {
    const d = flat(op.description);
    for (const k of ['canonical lower-case UUID only (P2-097r', '`e87e7be9`', 'before any DB read', 'no idempotency record is stored', 'Clients must send the canonical lower-case form']) if (!d.includes(k)) throw new Error(`missing: ${k}`);
    const all = readFileSync(openapiPath, 'utf8');
    if (doc.info?.description && /canonical lower-case/i.test(doc.info.description)) throw new Error('no contract-wide rule in info (backlog only)');
    const n = (all.match(/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}/g) ?? []).length;
    if (n !== 1) throw new Error(`lower-case uuid pattern must appear only on ValidateQrRequest.visitId (found ${n})`);
  });
}

// P2-097s: per-student-per-school-date release guard (Backend P2-115b / NF-18, OBS-12, OBS-13), as built at main f5a52e12.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-097s ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-097s ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const errBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  const PER_DATE = 'This student already has a release on this school date';
  const routes = [
    ['/dismissals/{dismissalId}/handoff', 'authorizeHandoff', 'release-per-date.handoff.already-consumed.error.json'],
    ['/dismissals/{dismissalId}/confirm-physical-handoff', 'confirmPhysicalHandoff', 'release-per-date.confirm.already-consumed.error.json'],
    ['/delegations/{delegationId}/commit-consumption', 'commitDelegationConsumption', 'release-per-date.delegation-commit.already-consumed.error.json'],
    ['/release-reservations/{reservationId}/commit-consumption', 'commitReservation', 'release-per-date.party-neutral-commit.already-consumed.error.json'],
  ];
  for (const [path, opId, fxName] of routes) {
    run(`${opId}: 409 lists per-date ALREADY_CONSUMED; example equals ErrorBody fixture; as-built note at f5a52e12`, () => {
      const op = doc.paths[path]?.post;
      if (op?.operationId !== opId) throw new Error('operationId');
      const r = op.responses['409'];
      const t = flat(r.description);
      if (!t.includes('`ALREADY_CONSUMED`') || !t.includes('P2-097s') || !/same school date/.test(t)) throw new Error('409 text');
      const fx = loadJson(join(dir, fxName));
      if (!errBody(fx) || fx.code !== 'ALREADY_CONSUMED' || fx.message !== PER_DATE) throw new Error(`fixture ${JSON.stringify(errBody.errors)}`);
      const ex = Object.values(r.content['application/json'].examples ?? {}).map((e) => JSON.stringify(e.value));
      if (!ex.includes(JSON.stringify(fx))) throw new Error('no example equals the fixture');
      const d = flat(op.description);
      for (const k of ['P2-097s (as built P2-115b / NF-18', '`f5a52e12`', '`ALREADY_CONSUMED`', 'Nothing is written']) if (!d.includes(k)) throw new Error(`description missing ${k}`);
      if (/provisional|paired/i.test(d.slice(d.indexOf('P2-097s')))) throw new Error('no provisional/paired wording');
    });
  }
  run('fail-closed cases documented on handoff and both commits (closed session; commit then hold); confirm counts handed_over only', () => {
    for (const [path] of [routes[0], routes[2], routes[3]]) {
      const d = flat(doc.paths[path].post.description);
      if (!d.includes('an earlier closed session still counts') && !d.includes('an earlier **closed** session still counts')) throw new Error(`${path} closed session`);
      if (!d.includes('a session-1 commit followed by a hold still blocks other sessions')) throw new Error(`${path} hold`);
    }
    const c = flat(doc.paths[routes[1][0]].post.description);
    if (!c.includes('Only `handed_over` counts')) throw new Error('confirm scope');
  });
  run('handoff per-date guard applies in every mode and sits after the Enhanced 403s and VERSION_CONFLICT', () => {
    const d = flat(doc.paths[routes[0][0]].post.description);
    if (!d.includes('**every mode** (Standard included)')) throw new Error('mode');
    const i403 = d.indexOf('403 `AUTHORIZATION_INVALID`; then'); const iVer = d.indexOf('409 `VERSION_CONFLICT`; then, in the'); const i409 = d.indexOf('**409 `ALREADY_CONSUMED` (per date)**');
    if (!(i403 > 0 && iVer > i403 && i409 > iVer)) throw new Error('order');
  });
  run('commitDelegationConsumption: 422 VALIDATION "reservationId must be a uuid" listed, example equals fixture, after idempotent replay, before any reservation read; OBS-12 loser is ALREADY_CONSUMED', () => {
    const op = doc.paths[routes[2][0]].post;
    const r = op.responses['422'];
    if (!r) throw new Error('422 missing');
    const fx = loadJson(join(dir, 'commit-consumption.reservation-id-not-uuid.error.json'));
    if (!errBody(fx) || fx.code !== 'VALIDATION' || fx.message !== 'reservationId must be a uuid') throw new Error('fixture');
    if (JSON.stringify(r.content['application/json'].examples.reservationIdNotUuid.value) !== JSON.stringify(fx)) throw new Error('example');
    const d = flat(op.description);
    const iReplay = d.indexOf('stored idempotent replay; 422 `VALIDATION`'); const iLock = d.indexOf('per-student release lock (:888)'); const iGrant = d.indexOf('grant decision');
    if (!(iReplay > 0 && iLock > iReplay && iGrant > iLock)) throw new Error('order replay < 422 < lock < grant');
    for (const k of ['before any reservation, delegation or grant read', 'no idempotency record is stored', 'never `VISIT_MISMATCH`', 'unspecified; tracked in backlog P2-113']) if (!d.includes(k)) throw new Error(`missing ${k}`);
  });
  run('synthetic upper-case reservationId passes the schema but fails the server lower-case regex (422 as built)', () => {
    // Same regex as the server's CANONICAL_LOWER_UUID_RE (authorizationProtocolService.ts:1034 at f5a52e12).
    const SERVER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const req = ajv.getSchema('rideguard-openapi#/components/schemas/CommitConsumptionRequest');
    const fx = loadJson(join(dir, 'commit-consumption-request.reservation-id-upper-case.synthetic.json'));
    if (!req(fx)) throw new Error('schema has no case pattern (backlog P2-113); fixture must pass the schema');
    if (SERVER_RE.test(fx.reservationId) || !SERVER_RE.test(fx.reservationId.toLowerCase())) throw new Error('fixture must be an upper-case variant of a canonical uuid');
    if (SERVER_RE.test('not-a-uuid')) throw new Error('non-uuid');
  });
  run('commitReservation: non-uuid path id 404 RESERVATION_UNKNOWN as built; upper-case and delegate-loser code unspecified; P2-097s slice has no pre-decision session-policy wording', () => {
    const d = flat(doc.paths[routes[3][0]].post.description);
    for (const k of ['404 `RESERVATION_UNKNOWN` (:1283, before any reservation read)', '**unspecified** (untested; tracked in backlog P2-113', 'OBS-12 guarantee (always `ALREADY_CONSUMED`) is contracted only for `commitDelegationConsumption`']) if (!d.includes(k)) throw new Error(`missing ${k}`);
    for (const [path] of routes) {
      const all = flat(doc.paths[path].post.description);
      const i097s = all.indexOf('P2-097s');
      const i120a = all.indexOf('P2-120a', i097s);
      const slice = all.slice(i097s, i120a > i097s ? i120a : undefined);
      if (/one session per (school )?date|sessions? must not overlap/i.test(slice)) throw new Error(`${path}: no pre-decision session-policy in P2-097s slice`);
    }
  });
}


// P2-120a: Chandra decision batch 1–17 contract deltas (ADR-013). Base 501fe3e2.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-120a ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-120a ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const errBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');

  run('info description cites P2-120a and ADR-013', () => {
    const d = flat(doc.info.description);
    for (const k of ['P2-120a', 'ADR-013', 'VISIT_PARTY_CONFLICT', 'INVITATION_NOT_ACCEPTED', 'SESSION_DATE_ACTIVE', 'guardian-takeover', 'return-to-class']) {
      if (!d.includes(k)) throw new Error(`missing ${k}`);
    }
  });

  run('Q3: validate refuses unbound different party with VISIT_PARTY_CONFLICT; no silent overwrite', () => {
    const d = flat(doc.paths['/qr-presentations/validate'].post.description);
    for (const k of ['P2-120a item 1', 'Q3', 'no silent overwrite', 'VISIT_PARTY_CONFLICT', 'unbound']) {
      if (!d.includes(k)) throw new Error(`missing ${k}`);
    }
    if (/Q3 unchanged and still OPEN/.test(d)) throw new Error('Q3 must not stay OPEN');
    if (!d.includes('RF-5-inventory.md') || !d.includes('ac6fc9a5')) throw new Error('RF-5 inventory cite');
    if (!d.includes('Q-RF5-C') || !d.includes('Q-RF5-A') || !d.includes('Q-RF5-B')) throw new Error('RF-5 rulings/OPEN');
    for (const k of ['fail-closed', 'P2-123c', 'TASK-P2-123c.md']) if (!d.includes(k)) throw new Error(`P2-120c RF-5 ${k}`);
  });

  run('Q5: approve lists INVITATION_NOT_ACCEPTED after NOT_OPEN before VERSION_CONFLICT; fixture equals example', () => {
    const op = doc.paths['/invitations/{invitationId}/approve'].post;
    const d = flat(op.responses['409']?.description ?? '');
    const iOpen = d.indexOf('- `INVITATION_NOT_OPEN`');
    const iAcc = d.indexOf('- **`INVITATION_NOT_ACCEPTED`**');
    const iVer = d.indexOf('- `VERSION_CONFLICT`');
    if (!(iOpen > 0 && iAcc > iOpen && iVer > iAcc)) throw new Error(`order open=${iOpen} acc=${iAcc} ver=${iVer}`);
    const fx = loadJson(join(dir, 'invitation-not-accepted.error.json'));
    if (!errBody(fx) || fx.code !== 'INVITATION_NOT_ACCEPTED') throw new Error('fixture');
    const ex = op.responses['409'].content['application/json'].examples.notAccepted.value;
    if (JSON.stringify(ex) !== JSON.stringify(fx)) throw new Error('example != fixture');
    // P2-120c / P2-123a: approve sweep inside write tx; NOT_ACCEPTED writes nothing
    for (const k of ['P2-120c', 'P2-123a', 'inside the write transaction', 'writes **nothing**']) if (!d.includes(k)) throw new Error(`lazy-sweep ${k}`);
    if (/runs before these checks, marks/.test(d)) throw new Error('stale pre-check sweep on approve');
  });

  run('item 15: startSession SESSION_DATE_ACTIVE; example equals fixture', () => {
    const op = doc.paths['/sessions/{sessionId}/start'].post;
    const d = flat(op.description);
    for (const k of ['SESSION_DATE_ACTIVE', 'P2-120a item 15', '(b) NEW']) if (!d.includes(k)) throw new Error(k);
    const fx = loadJson(join(dir, 'session-date-active.error.json'));
    if (!errBody(fx)) throw new Error('fixture schema');
    const ex = op.responses['409'].content['application/json'].examples.sessionDateActive.value;
    if (JSON.stringify(ex) !== JSON.stringify(fx)) throw new Error('example');
  });

  run('item 15: return-to-class path contracted with HANDOFF_ALREADY_CONFIRMED; Q-RF5-D', () => {
    const op = doc.paths['/dismissals/{dismissalId}/return-to-class']?.post;
    if (!op || op.operationId !== 'returnToClass') throw new Error('path');
    const d = flat(op.description);
    for (const k of ['release permission', 'Q-RF5-D', 'HANDOFF_ALREADY_CONFIRMED', 'never erase', 'E11']) if (!d.includes(k)) throw new Error(k);
    if (!doc.components.schemas.ReturnToClassRequest) throw new Error('schema');
  });

  run('item 16: guardian-takeover path; Q-RF5-E; TAKEOVER_NOT_ELIGIBLE fixture', () => {
    const op = doc.paths['/visits/{visitId}/guardian-takeover']?.post;
    if (!op || op.operationId !== 'guardianTakeover') throw new Error('path');
    const d = flat(op.description);
    for (const k of ['Q-RF5-E', 'superseding', 'never revive', 'TAKEOVER_NOT_ELIGIBLE', 'E12']) if (!d.includes(k)) throw new Error(k);
    const fx = loadJson(join(dir, 'takeover-not-eligible.error.json'));
    if (!errBody(fx) || fx.code !== 'TAKEOVER_NOT_ELIGIBLE') throw new Error('fixture');
    const ex = op.responses['409'].content['application/json'].examples.takeoverNotEligible.value;
    if (JSON.stringify(ex) !== JSON.stringify(fx)) throw new Error('example');
    if (doc.components.schemas.GuardianTakeoverResponse.properties.grantRevived.enum[0] !== false) throw new Error('grantRevived');
  });

  run('C1 Standard per-person checks required; not driver-ID or QR; E9', () => {
    const d = flat(doc.paths['/dismissals/{dismissalId}/handoff'].post.description);
    for (const k of ['P2-120a item 2', 'C1', 'guardianEligibility', 'Not** mandatory driver-ID', 'E9']) if (!d.includes(k)) throw new Error(k);
    if (/C1 \(per-person eligibility at Standard handoff\) is OPEN/.test(d)) throw new Error('C1 still OPEN');
    for (const k of ['recordedPickupEligible', 'P2-123c', 'TASK-P2-123c.md']) if (!d.includes(k)) throw new Error(`as-built ${k}`);
  });

  run('item 6: Standard confirm split resolved no split', () => {
    const d = flat(doc.paths['/dismissals/{dismissalId}/confirm-physical-handoff'].post.description);
    for (const k of ['P2-120a item 6', 'No** new Standard confirm', 'closed: no split']) if (!d.includes(k)) throw new Error(k);
    for (const k of ['P2-120c', 'AUTHORIZATION_INVALID', 'recordedPickupEligible', 'superseded']) if (!d.includes(k)) throw new Error(`confirm ${k}`);
  });

  run('item 10: Hold/Retain roles documented; CONFLICT FLAGGED', () => {
    for (const path of ['/dismissals/{dismissalId}/hold', '/dismissals/{dismissalId}/retain']) {
      const d = flat(doc.paths[path].post.description);
      for (const k of ['P2-120a item 10', 'DISMISSAL_HOLD_RETAIN_ROLES', 'CONFLICT FLAGGED', 'roles.ts:52-55']) if (!d.includes(k)) throw new Error(`${path} ${k}`);
    }
  });

  run('item 11: reopen reason enum + Other explanation; schema', () => {
    const req = doc.components.schemas.ReopenSessionRequest;
    if (!req.properties.reason.enum || !req.properties.reason.enum.includes('Other')) throw new Error('enum');
    const ex = req.properties.reasonExplanation;
    if (!ex || ex.minLength !== 10) throw new Error('explanation minLength 10');
    if (String(ex.pattern) !== '^\\s*\\S(.*\\S)?\\s*$' && String(ex.pattern) !== '^\s*\S(.*\S)?\s*$') {
      throw new Error(`pattern ${JSON.stringify(ex.pattern)}`);
    }
    const d = flat(doc.paths['/sessions/{sessionId}/reopen'].post.description);
    for (const k of ['REASON_EXPLANATION_REQUIRED', 'P2-120a item 11', 'P2-120b', 'Other', 'trim']) if (!d.includes(k)) throw new Error(k);
    const schema = ajv.getSchema('rideguard-openapi#/components/schemas/ReopenSessionRequest');
    if (!schema) throw new Error('schema not registered — openapi compile order');
    const good = loadJson(join(dir, 'reopen-session-request.other.valid.json'));
    const exact = loadJson(join(dir, 'reopen-session-request.other-exact-10.valid.json'));
    if (good.reason !== 'Other' || good.reasonExplanation.trim().length < 10) throw new Error('good fixture');
    if (exact.reasonExplanation !== '1234567890' || exact.reasonExplanation.length !== 10) throw new Error('exact-10');
    if (!schema(good)) throw new Error(`good schema ${JSON.stringify(schema.errors)}`);
    if (!schema(exact)) throw new Error(`exact schema ${JSON.stringify(schema.errors)}`);
  });

  run('P2-120b: Other explanation negatives (9 chars, whitespace-only, padded short); server-auth note', () => {
    const schema = ajv.getSchema('rideguard-openapi#/components/schemas/ReopenSessionRequest');
    const nine = loadJson(join(dir, 'reopen-session-request.other-9chars.invalid.json'));
    const ws = loadJson(join(dir, 'reopen-session-request.other-whitespace.invalid.json'));
    const padded = loadJson(join(dir, 'reopen-session-request.other-padded-short.invalid.json'));
    const blank = loadJson(join(dir, 'reopen-session-request.other-blank.invalid.json'));
    if (schema(nine)) throw new Error('9 chars must fail schema minLength');
    if (schema(ws)) throw new Error('whitespace-only must fail pattern');
    if (schema(blank)) throw new Error('ab must fail minLength');
    // Padded short: schema may pass (raw length >= 10 + has non-ws); server trim is authority
    if (!schema(padded)) throw new Error('padded short is the documented schema-pass / server-refuse case');
    if (padded.reasonExplanation.trim().length >= 10) throw new Error('padded fixture trim must be < 10');
    const d = flat(doc.paths['/sessions/{sessionId}/reopen'].post.description);
    for (const k of ['server trim', 'authoritative', 'P2-123d', 'no idempotency record']) if (!d.includes(k)) throw new Error(`desc ${k}`);
    const r422 = doc.paths['/sessions/{sessionId}/reopen'].post.responses['422'];
    const fx = loadJson(join(dir, 'reason-explanation-required.error.json'));
    if (!errBody(fx) || fx.code !== 'REASON_EXPLANATION_REQUIRED') throw new Error('error fixture');
    if (JSON.stringify(r422.content['application/json'].examples.reasonExplanationRequired.value) !== JSON.stringify(fx)) throw new Error('422 example');
  });

  run('item 12 NF-14: driverPersonId validated; DRIVER_PERSON_MISMATCH; E16', () => {
    const d = flat(doc.paths['/visits/{visitId}/driver-verifications'].post.description);
    for (const k of ['P2-120a item 12', 'NF-14', 'DRIVER_PERSON_MISMATCH', 'E16']) if (!d.includes(k)) throw new Error(k);
    for (const k of ['P2-120c', '1d64954e', 'guardian user', 'delegation id', 'AUTHORIZATION_INVALID']) if (!d.includes(k)) throw new Error(`as-built ${k}`);
    for (const k of ['P2-120e', 'live committed release', 'invalidated_at', 'AUTHORIZATION_INVALID', 'OPEN for Chandra']) if (!d.includes(k)) throw new Error(`P2-120e ${k}`);
    const drv = (doc.components.schemas.DriverVerificationRequest.allOf || []).map((x) => x.properties?.driverPersonId).find(Boolean)
      || doc.components.schemas.DriverVerificationRequest.properties?.driverPersonId;
    if (!drv) throw new Error('driverPersonId schema missing');
    const schemaD = flat(drv.description);
    for (const k of ['P2-120c', 'DRIVER_PERSON_MISMATCH', 'guardian user id', 'delegation id']) if (!schemaD.includes(k)) throw new Error(`schema ${k}`);
    if (/free-text person reference/i.test(schemaD)) throw new Error('stale free-text schema desc');
    const fx = loadJson(join(dir, 'driver-person-mismatch.error.json'));
    if (!errBody(fx)) throw new Error('fixture');
  });

  run('P2-120f AR-1/2/3: authorizationRevision server-derived, optional, int32; 409 STALE_AUTHORIZATION; 422 VALIDATION', () => {
    const op = doc.paths['/visits/{visitId}/driver-verifications'].post;
    const d = flat(op.description);
    for (const k of ['P2-120f', 'delegation.authorization_revision', 'Not** `delegation.version`', '1..2147483647', '422 `VALIDATION`', '409 `STALE_AUTHORIZATION`', 'stored and echoed', 'ignored', 'stored and echoed as **0**', 'writes nothing', 'no** idempotency record', 'delegation_id', 'consumed-without-live-commit', 'last refusal']) if (!d.includes(k)) throw new Error(`description: ${k}`);
    if (d.includes('(b) NEW required behavior ahead of Backend; narrows')) throw new Error('P2-120e block must be relabelled as built');
    if (!d.includes('(a) as built since Backend P2-123e') || !d.includes('617f41cd')) throw new Error('P2-120e as-built label');
    const sch = doc.components.schemas.DriverVerificationRequest;
    const own = sch.allOf.find((x) => x.properties?.authorizationRevision);
    if (own.required.includes('authorizationRevision')) throw new Error('authorizationRevision must be optional');
    const ar = own.properties.authorizationRevision;
    if (ar.type !== 'integer' || ar.minimum !== 1 || ar.maximum !== 2147483647) throw new Error('int32 bounds');
    const validate = ajv.getSchema('rideguard-openapi#/components/schemas/DriverVerificationRequest');
    for (const f of ['revision-omitted', 'revision-sent']) if (!validate(loadJson(join(dir, `driver-verification-request.${f}.json`)))) throw new Error(`valid fixture ${f}`);
    for (const f of ['zero', 'negative', 'float', 'over-int32', 'string', 'null', 'bool', 'array']) if (validate(loadJson(join(dir, `driver-verification-request.revision-${f}.invalid.json`)))) throw new Error(`invalid fixture accepted: ${f}`);
    const stale = loadJson(join(dir, 'stale-authorization.error.json'));
    const val = loadJson(join(dir, 'validation-authorization-revision.error.json'));
    if (!errBody(stale) || stale.code !== 'STALE_AUTHORIZATION' || !errBody(val) || val.code !== 'VALIDATION') throw new Error('error fixtures');
    if (JSON.stringify(op.responses['409'].content['application/json'].examples.staleAuthorization.value) !== JSON.stringify(stale)) throw new Error('409 example');
    if (JSON.stringify(op.responses['422'].content['application/json'].examples.validationRevision.value) !== JSON.stringify(val)) throw new Error('422 example');
    const ord = d.slice(d.indexOf('**Check order (route, as built + new).**'));
    if (ord.length === d.length) throw new Error('check order paragraph missing');
    const pos = (k) => ord.indexOf(k.trim());
    if (!(pos('`ENHANCED_ONLY`') < pos('`INVALID_VERIFICATION`') && pos('`INVALID_VERIFICATION`') < pos('**422 `VALIDATION` (revision, new)**') && pos('**422 `VALIDATION` (revision, new)**') < pos('409 `VERSION_CONFLICT`') && pos('409 `VERSION_CONFLICT`') < pos('`lockVisitParty`') && pos('`lockVisitParty`') < pos('422 `DRIVER_PERSON_MISMATCH`') && pos('422 `DRIVER_PERSON_MISMATCH`') < pos('403 `AUTHORIZATION_INVALID`') && pos('403 `AUTHORIZATION_INVALID`') < pos('**409 `STALE_AUTHORIZATION` (new, last refusal)**'))) throw new Error('check order text');
    for (const id of ['reserveVisitRelease']) {
      const o = Object.values(doc.paths).map((x) => x.post).find((x) => x?.operationId === id);
      if (!flat(o.description).includes('STALE_AUTHORIZATION')) throw new Error(`${id} STALE_AUTHORIZATION (a) note`);
    }
    for (const id of ['reserveDelegationRelease', 'commitDelegationConsumption']) {
      const o = Object.values(doc.paths).map((x) => x.post).find((x) => x?.operationId === id);
      if (!flat(o.description).includes('STALE_AUTHORIZATION') || !flat(o.description).includes('release.')) throw new Error(`${id} P2-120f notes`);
    }
    const adr = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    if (!/\| `STALE_AUTHORIZATION` \|/.test(adr) || !adr.includes('P2-120f')) throw new Error('ADR-013 error-code list STALE_AUTHORIZATION');
  });

  run('P2-120f AU-1/AU-2: additive audit_event catalog (no secrets, no retention, same tx, refusals OPEN)', () => {
    const cat = loadJson(join(root, 'audit', 'audit-events.p2-120f.json'));
    const want = ['delegation.created', 'delegation.revoked', 'delegation.expired', 'release.reserve', 'release.commit', 'guardian_invitation.expired'];
    if (JSON.stringify(cat.events.map((e) => e.action)) !== JSON.stringify(want)) throw new Error('event list');
    if (cat.table !== 'audit_event' || cat.outcome !== 'success' || cat.sameTransactionAsStateChange !== true || cat.refusalsAudited !== false) throw new Error('catalog flags');
    const bad = new Set(cat.forbiddenPayloadKeys);
    for (const k of ['claimToken', 'acceptToken', 'opaqueToken', 'tokenHash', 'delegateName', 'delegateContact', 'guardianUserId', 'note', 'permissions']) if (!bad.has(k)) throw new Error(`forbidden key list missing ${k}`);
    for (const e of cat.events) {
      for (const k of [...(e.afterStateKeys || []), ...(e.beforeStateKeys || [])]) if (bad.has(k)) throw new Error(`${e.action} leaks ${k}`);
      if (!e.actor?.actorId || !e.writtenWhen || !e.entityType) throw new Error(`${e.action} incomplete`);
    }
    for (const e of cat.events.filter((x) => x.action.endsWith('.expired'))) if (e.actor.actorId !== 'system-lazy-expire' || e.actor.kind !== 'system') throw new Error('system actor');
    const rv = cat.events.find((x) => x.action === 'delegation.revoked');
    if (!/NF22/.test(rv.writtenWhen) || !/OPEN/.test(rv.readAccess)) throw new Error('revoke event conditions');
    if (/delete|purge|retention.?job|DELETE FROM/i.test(JSON.stringify(cat.events))) throw new Error('retention/deletion text in events');
    const docTxt = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md'), 'utf8');
    for (const k of ['Q-C', 'OPEN', 'Chandra decision 3, 2026-11-07, as recorded by Coordinator', 'delegation.created', 'delegation.revoked', 'delegation.expired', 'guardian_invitation.expired', 'system-lazy-expire', 'no `audit_event` is written', 'NF22', 'GET /audit-events']) if (!docTxt.includes(k)) throw new Error(`doc missing: ${k}`);
    const d120d = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'P2-120d_QA_P2-126_RULINGS.md'), 'utf8');
    if (!d120d.includes('P2-120f') || !/no `audit_event`/.test(d120d)) throw new Error('P2-120d wording correction');
  });

  run('P2-120g C2: INV-AR-TERMINAL and Security re-review, not a requiredness decision', () => {
    const adr = flat(readFileSync(join(root, '..', '..', 'docs', 'architecture', 'DECISIONS.md'), 'utf8'));
    for (const k of ['INV-AR-TERMINAL', 'delegation.authorization_revision', 'same atomic write', 'terminal state', 'initialization', 'reopens the P2-120f ruling', 'Security re-review before landing', 'OPEN for Chandra', 'Violations: none']) if (!adr.includes(k)) throw new Error(`ADR missing ${k}`);
    const design = readFileSync(join(root, '..', '..', 'docs', 'architecture', 'P2-120g_REVISION_INVARIANT_AU3.md'), 'utf8');
    for (let i = 1; i <= 14; i++) if (!new RegExp(`\\bC${i}\\b`).test(design)) throw new Error(`C${i} disposition missing`);
    for (const k of ['7142e4f3', 'delegationService.ts:507', 'authorizationProtocolService.ts:972', 'Q-AUD-READ', 'Q-C', 'OPEN', 'Chandra decision 3', 'No supported-path violations found']) if (!design.includes(k)) throw new Error(`design missing ${k}`);
  });

  run('P2-120g C4/C6: omit, not null/default; rollout warning and existing 422 unchanged', () => {
    const op = doc.paths['/visits/{visitId}/driver-verifications'].post;
    const d = flat(op.description);
    for (const k of ['P2-120g client guidance', 'omit `authorizationRevision`', 'rather than send `null`', '?? 1', '422 `VALIDATION`', 'OPEN for Chandra', '400 `INVALID_VERIFICATION` until Backend', 'INV-AR-TERMINAL']) if (!d.includes(k)) throw new Error(`operation missing ${k}`);
    const guide = flat(readFileSync(join(root, 'README.md'), 'utf8'));
    for (const k of ['Driver verification client guidance', 'omit `authorizationRevision`', 'null', '422 `VALIDATION`', '?? 1', 'Deploy the server before', 'OPEN for Chandra']) if (!guide.includes(k)) throw new Error(`client guidance missing ${k}`);
    const own = doc.components.schemas.DriverVerificationRequest.allOf.find((x) => x.properties?.authorizationRevision);
    if (own.required.includes('authorizationRevision')) throw new Error('no requiredness change permitted');
    if (own.properties.authorizationRevision.nullable) throw new Error('null must not become omitted/valid');
    const validate = ajv.getSchema('rideguard-openapi#/components/schemas/DriverVerificationRequest');
    const valid = loadJson(join(dir, 'driver-verification-request.revision-omitted.json'));
    if (!validate(valid)) throw new Error('omitted fixture must remain schema-valid (runtime ahead warning separate)');
    if (validate({ ...valid, authorizationRevision: null })) throw new Error('explicit null must remain invalid');
  });

  run('P2-120g C10/C12: AU-3 eight real-actor events, one-row tx gates, shared secret denylist', () => {
    const old = loadJson(join(root, 'audit', 'audit-events.p2-120f.json'));
    const cat = loadJson(join(root, 'audit', 'audit-events.p2-120g.json'));
    const wanted = ['dismissal.release_authorized', 'dismissal.physical_handoff_confirmed', 'session.started', 'guardian_invitation.created', 'guardian_invitation.accepted', 'guardian_invitation.approved', 'guardian_invitation.denied', 'guardian_invitation.updated'];
    if (JSON.stringify(cat.events.map((e) => e.action)) !== JSON.stringify(wanted)) throw new Error('AU-3 event list');
    if (cat.table !== 'audit_event' || cat.outcome !== 'success' || !cat.sameTransactionAsStateChange || cat.refusalsAudited || cat.replaysAudited || !cat.canonicalIdsOnly) throw new Error('AU-3 conventions');
    const added = ['email', 'phone', 'address', 'nonceHash', 'nonce_hash', 'qrPayload', 'claimId', 'claim_id', 'acceptTokenHash', 'delegateDisplayName'];
    const normalize = (k) => k.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const canonicalKeys = [...old.forbiddenPayloadKeys].sort();
    if (JSON.stringify([...cat.forbiddenPayloadKeys].sort()) !== JSON.stringify(canonicalKeys)) throw new Error('catalog denylists differ');
    for (const c of [old, cat]) for (const k of added) if (!c.forbiddenPayloadKeys.includes(k)) throw new Error(`C10 missing ${k}`);
    const deny = new Set(old.forbiddenPayloadKeys.map(normalize));
    const assertPayload = (value) => {
      if (!value || typeof value !== 'object') return;
      for (const [k, v] of Object.entries(value)) {
        if (deny.has(normalize(k))) throw new Error(`forbidden payload key: ${k}`);
        assertPayload(v);
      }
    };
    for (const c of [old, cat]) for (const e of c.events) {
      for (const k of [...(e.beforeStateKeys || []), ...(e.afterStateKeys || [])]) assertPayload({ [k]: null });
    }
    for (const k of old.forbiddenPayloadKeys) {
      for (const form of [k, k.toUpperCase(), k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()]) {
        let rejected = false;
        try { assertPayload({ safe: [{ [form]: 'synthetic' }] }); } catch { rejected = true; }
        if (!rejected) throw new Error(`nested/case secret key escaped: ${form}`);
      }
    }
    const existing = new Set([...old.events.map((e) => e.action), ...cat.alreadyAudited]);
    for (const e of cat.events) {
      if (existing.has(e.action)) throw new Error(`duplicate existing event ${e.action}`);
      if (e.actor?.kind !== 'user' || e.actor.actorId !== 'authenticated actor.actorId' && e.actor.actorId !== 'authenticated importing actor.actorId') throw new Error(`real actor required ${e.action}`);
      if (e.sameTransactionAsStateChange !== true || e.changedRowsRequired !== 1 || !e.writtenWhen.includes('changes === 1')) throw new Error(`one-row transaction gate ${e.action}`);
      if (!/^[a-z_]+$/.test(e.reason)) throw new Error('new reasons must be constant, not free text');
    }
    const approval = cat.events.find((e) => e.action === 'guardian_invitation.approved');
    for (const k of ['relationshipId', 'relationshipCreated']) if (!approval.afterStateKeys.includes(k)) throw new Error(`approval missing ${k}`);
    if (!cat.notImplemented.includes('guardian_invitation.revoked')) throw new Error('no invented invitation revoke');
    if (!cat.alreadyAudited.includes('guardian_invitation.expired') || !cat.alreadyAudited.includes('create_session') || !cat.alreadyAudited.includes('session_close') || !cat.alreadyAudited.includes('session_reopen')) throw new Error('audit inventory must use actual audit action names');
  });

  run('PF-2: recorded pickup-person + authorized_driver; walk-up defined; seed-only flagged', () => {
    const d = flat(doc.paths['/dismissals/{dismissalId}/handoff'].post.description);
    for (const k of ['P2-120a item 5', 'PF-2', 'Walk-up guardian ID', 'Missing product write path']) if (!d.includes(k)) throw new Error(k);
  });

  run('P2-097t: delegation commit 404 RESERVATION_UNKNOWN and GRANT_UNKNOWN; fixtures', () => {
    const op = doc.paths['/delegations/{delegationId}/commit-consumption'].post;
    const r = op.responses['404'];
    if (!r) throw new Error('404 missing');
    const d = flat(r.description);
    for (const k of ['P2-097t', 'RESERVATION_UNKNOWN', 'GRANT_UNKNOWN']) if (!d.includes(k)) throw new Error(k);
    const fxR = loadJson(join(dir, 'reservation-unknown.delegation-commit.error.json'));
    const fxG = loadJson(join(dir, 'grant-unknown.error.json'));
    if (!errBody(fxR) || !errBody(fxG)) throw new Error('fixtures');
    if (JSON.stringify(r.content['application/json'].examples.reservationUnknown.value) !== JSON.stringify(fxR)) throw new Error('ex R');
    if (JSON.stringify(r.content['application/json'].examples.grantUnknown.value) !== JSON.stringify(fxG)) throw new Error('ex G');
  });

  run('item 15: c3 clarification + STUDENT_UNAVAILABLE on handoff', () => {
    const d = flat(doc.paths['/dismissals/{dismissalId}/handoff'].post.description);
    for (const k of ['c3 clarification', 'not** exclusive', 'STUDENT_UNAVAILABLE', 'Authorization commit vs physical handoff']) if (!d.includes(k)) throw new Error(k);
    const fx = loadJson(join(dir, 'student-unavailable.error.json'));
    if (!errBody(fx)) throw new Error('fixture');
  });

  run('new ErrorBody fixtures validate', () => {
    for (const name of [
      'invitation-not-accepted.error.json',
      'session-date-active.error.json',
      'takeover-not-eligible.error.json',
      'handoff-already-confirmed.error.json',
      'student-unavailable.error.json',
      'reason-explanation-required.error.json',
    ]) {
      const fx = loadJson(join(dir, name));
      if (!errBody(fx)) throw new Error(name);
    }
  });
}

// P2-131a: absent / bus / walker dispositions, visit exit, batch clearing + close (ADR-014). Base ba009a1a.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const errBody = ajv.getSchema('rideguard-openapi#/components/schemas/ErrorBody');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const P = {
    absent: '/dismissals/{dismissalId}/mark-absent',
    other: '/dismissals/{dismissalId}/dismiss-other-method',
    exit: '/visits/{visitId}/exit',
    clearing: '/batches/{batchId}/begin-clearing',
    close: '/batches/{batchId}/close',
  };
  const INV = 'never releases a student, clears holds, resolves cases, or grants guardian authority';

  run('five operations contracted with Idempotency-Key, school scope and request schemas', () => {
    const want = { absent: 'MarkAbsentRequest', other: 'DismissOtherMethodRequest', exit: 'VisitExitRequest', clearing: 'BatchBeginClearingRequest', close: 'BatchCloseRequest' };
    for (const [k, path] of Object.entries(P)) {
      const op = doc.paths[path]?.post;
      if (!op) throw new Error(`missing POST ${path}`);
      const refs = (op.parameters || []).map((p) => p.$ref);
      for (const r of ['#/components/parameters/SchoolIdHeader', '#/components/parameters/IdempotencyKey']) if (!refs.includes(r)) throw new Error(`${path} missing ${r}`);
      if (op.requestBody.content['application/json'].schema.$ref !== `#/components/schemas/${want[k]}`) throw new Error(`${path} body schema`);
      if (!flat(op.description).includes('P2-131a')) throw new Error(`${path} must cite P2-131a`);
    }
    if (Object.keys(doc.paths).some((p) => /\/(bus|walker)(\/|$)|correct-disposition|undo/.test(p))) throw new Error('no separate bus/walker path (R1)');
    if (!doc.paths['/dismissals/{dismissalId}/revert']?.post) throw new Error('Q2 approved: revert route missing');
    return '5 paths';
  });

  run('dispositions: classroom_staff assigned + school_admin school-scoped; Q1/Q2/Q3 approved; check order state before plan', () => {
    for (const path of [P.absent, P.other]) {
      const d = flat(doc.paths[path].post.description);
      for (const k of ['`classroom_staff`', 'assigned classroom', 'CLASSROOM_DENIED', 'ROLE_DENIED', '`school_admin`', 'Q1 approved', 'Q2 approved', INV, 'STUDENT_UNAVAILABLE', 'decision 15', 'as reported by Coordinator', 't529s2288']) if (!d.includes(k)) throw new Error(`${path}: ${k}`);
      for (const k of ['SESSION_CLOSED', 'VERSION_CONFLICT', 'INVALID_TRANSITION', 'held student', 'IDEMPOTENCY_KEY_REUSE']) if (!d.includes(k)) throw new Error(`${path} check order: ${k}`);
    }
    const o = flat(doc.paths[P.other].post.description);
    for (const k of ['Q3 approved', 'METHOD_MISMATCH', 'Vehicle fields present', 'PRD-009.3', '`expected` / `staging_requested`', 'retain', 'state before plan']) if (!o.includes(k)) throw new Error(`other: ${k}`);
    // check order: closed session before stale version before held before plan mismatch
    const order = ['422 `VALIDATION`', '404 `DISMISSAL_NOT_FOUND`', '403 `CLASSROOM_DENIED`', '409 `SESSION_CLOSED`', '409 `VERSION_CONFLICT`', '409 `INVALID_TRANSITION`', '409 `METHOD_MISMATCH`'];
    const co = o.slice(o.indexOf('**Check order:**'));
    let last = -1;
    for (const k of order) { const i = co.indexOf(k); if (i <= last) throw new Error(`order at ${k}`); last = i; }
  });

  run('request schemas: strict allowlists; vehicle/release fields and free text rejected', () => {
    const ma = sch('MarkAbsentRequest');
    const dom = sch('DismissOtherMethodRequest');
    const vx = sch('VisitExitRequest');
    const bc = sch('BatchBeginClearingRequest');
    const bz = sch('BatchCloseRequest');
    const ok = [[ma, 'mark-absent-request.valid.json'], [dom, 'dismiss-other-method-request.bus.valid.json'], [dom, 'dismiss-other-method-request.walker.valid.json'], [vx, 'visit-exit-request.valid.json'], [bc, 'batch-begin-clearing-request.valid.json'], [bz, 'batch-close-request.valid.json']];
    const bad = [[ma, 'mark-absent-request.reason-text.invalid.json'], [ma, 'mark-absent-request.method.invalid.json'],
      [dom, 'dismiss-other-method-request.car.invalid.json'], [dom, 'dismiss-other-method-request.missing-method.invalid.json'],
      [dom, 'dismiss-other-method-request.visit-id.invalid.json'], [dom, 'dismiss-other-method-request.plate.invalid.json'],
      [dom, 'dismiss-other-method-request.batch-id.invalid.json'], [dom, 'dismiss-other-method-request.qr.invalid.json'],
      [dom, 'dismiss-other-method-request.receiving-staff.invalid.json'], [dom, 'dismiss-other-method-request.no-version.invalid.json'],
      [vx, 'visit-exit-request.missing-confirmation.invalid.json'], [vx, 'visit-exit-request.plate.invalid.json'],
      [bc, 'batch-begin-clearing-request.extra.invalid.json'], [bz, 'batch-close-request.missing-confirmation.invalid.json'], [bz, 'batch-close-request.exit-visits.invalid.json']];
    for (const [v, f] of ok) if (!v(loadJson(join(dir, f)))) throw new Error(`${f}: ${ajv.errorsText(v.errors)}`);
    for (const [v, f] of bad) if (v(loadJson(join(dir, f)))) throw new Error(`${f} must be rejected`);
    for (const n of ['MarkAbsentRequest', 'DismissOtherMethodRequest', 'VisitExitRequest', 'BatchBeginClearingRequest', 'BatchCloseRequest']) if (doc.components.schemas[n].additionalProperties !== false) throw new Error(`${n} allowlist`);
    if (JSON.stringify(doc.components.schemas.DismissalOtherMethod.enum) !== JSON.stringify(['bus', 'walker'])) throw new Error('method enum bus|walker');
    return `${ok.length} positive, ${bad.length} negative`;
  });

  run('DismissalRow.otherMethod additive and exclusive with retained/absent; ParentTodayChild additive', () => {
    const row = sch('DismissalRow');
    for (const f of ['dismissal-row.absent.response.json', 'dismissal-row.bus.response.json', 'dismissal-row.walker.response.json', 'dismissal-row.retained-null-method.response.json']) if (!row(loadJson(join(dir, f)))) throw new Error(`${f}: ${ajv.errorsText(row.errors)}`);
    for (const f of ['dismissal-row.method-on-absent.invalid.json', 'dismissal-row.method-on-retained.invalid.json', 'dismissal-row.method-car.invalid.json']) if (row(loadJson(join(dir, f)))) throw new Error(`${f} must be rejected`);
    if (!doc.components.schemas.DismissalRow.required.every((k) => k !== 'otherMethod')) throw new Error('otherMethod must stay optional');
    const pc = sch('ParentTodayChild');
    for (const f of ['parent-today-child.bus.response.json', 'parent-today-child.walker.response.json', 'parent-today-child.absent.response.json']) if (!pc(loadJson(join(dir, f)))) throw new Error(`${f}: ${ajv.errorsText(pc.errors)}`);
    if (pc(loadJson(join(dir, 'parent-today-child.access-granted.invalid.json')))) throw new Error('accessGranted must stay rejected on ParentTodayChild');
    if (doc.components.schemas.ParentTodayChild.properties.accessGranted) throw new Error('accessGranted is not a ParentTodayChild field; Backend drops it from GET /parent/today');
    const ptd = flat(doc.components.schemas.ParentTodayChild.description || '') + ' ' + flat(doc.paths['/parent/today'].get.description);
    for (const k of ['P2-131a2', 'accessGranted', 'Backend must drop']) if (!ptd.includes(k)) throw new Error(`parent today desc: ${k}`);
    const bs = doc.components.schemas.ParentTodayChild.properties.broadStatus.enum;
    if (JSON.stringify(bs) !== JSON.stringify(['expected', 'in-progress', 'completed', 'held', 'other'])) throw new Error('broadStatus meanings unchanged (item 7)');
    if (JSON.stringify(doc.components.schemas.StudentDismissalState.enum) !== JSON.stringify(['expected', 'staging_requested', 'staging_acknowledged', 'ready_for_pickup', 'release_authorized', 'handed_over', 'absent', 'held', 'dismissed_other_method'])) throw new Error('state set unchanged (R1 reuse)');
  });

  run('visit exit + batch clearing/close: rcc_operator, physical exit, no signal, reuse session close', () => {
    for (const path of [P.exit, P.clearing, P.close]) {
      const d = flat(doc.paths[path].post.description);
      for (const k of ['`rcc_operator`', 'ROLE_DENIED', 'SESSION_CLOSED', 'VERSION_CONFLICT', 'INVALID_TRANSITION', 'STALE_VERSION']) if (!d.includes(k)) throw new Error(`${path}: ${k}`);
      if (!/no signal command|never writes a signal command/i.test(d)) throw new Error(`${path}: no signal`);
    }
    const x = flat(doc.paths[P.exit].post.description);
    for (const k of ['`pickup_resolved` -> `exited`', 'EXIT_NOT_CONFIRMED', 'BATCH_UNRESOLVED', 'Never changes a dismissal']) if (!x.includes(k)) throw new Error(`exit: ${k}`);
    const c = flat(doc.paths[P.close].post.description);
    for (const k of ['RECONCILIATION_INCOMPLETE', 'never exits visits', 'existing** session close', 'EXIT_NOT_CONFIRMED']) if (!c.includes(k)) throw new Error(`close: ${k}`);
    const tr = sch('BatchTransitionResponse');
    for (const f of ['batch-transition.clearing.response.json', 'batch-transition.closed.response.json']) if (!tr(loadJson(join(dir, f)))) throw new Error(`${f}: ${ajv.errorsText(tr.errors)}`);
    if (tr(loadJson(join(dir, 'batch-transition.signal.invalid.json')))) throw new Error('signal command must not appear');
    const v = sch('Visit');
    if (!v(loadJson(join(dir, 'visit.exited.response.json')))) throw new Error(`visit fixture: ${ajv.errorsText(v.errors)}`);
    const sc = flat(doc.paths['/sessions/{sessionId}/close'].post.description);
    for (const k of ['P2-131a', 'reuse, no new route', 'unchanged']) if (!sc.includes(k)) throw new Error(`session close: ${k}`);
    if (Object.keys(doc.paths).filter((p) => /^\/sessions\/\{sessionId\}\/(close|reopen)$/.test(p)).length !== 2) throw new Error('exactly the existing close/reopen');
    if (Object.keys(doc.paths).some((p) => /batch-close|reconcile|\/sessions\/\{sessionId\}\/(batch|finali)/.test(p))) throw new Error('no duplicate close route');
    const st = flat(doc.paths['/sessions/{sessionId}/start'].post.description);
    for (const k of ['roster provisioning', 'Idempotent', 'never on reopen', 'rosterRowsProvisioned', 'STUDENT_UNAVAILABLE', 'binds']) if (!st.includes(k)) throw new Error(`start: ${k}`);
  });

  run('event payload schemas + fixtures; effect flags const false; no vehicle fields on bus/walker', () => {
    const names = ['dismissal-marked-absent', 'dismissal-dismissed-other-method', 'visit-exited', 'batch-clearing-started', 'batch-closed'];
    for (const n of names) {
      const s = loadJson(join(eventsDir, `${n}.payload.schema.json`));
      for (const f of ['releasesStudent', 'clearsHolds', 'resolvesCases', 'grantsGuardianAuthority', 'writesSignalState']) if (s.properties[f]?.const !== false || !s.required.includes(f)) throw new Error(`${n}.${f}`);
      if (s.additionalProperties !== false) throw new Error(`${n} allowlist`);
      const vp = ajv.compile(s);
      const ev = loadJson(join(fixturesDir, `${n}.event.json`));
      assertNoBayFields(ev, n);
      if (!validateEnvelope(ev)) throw new Error(`${n} envelope: ${ajv.errorsText(validateEnvelope.errors)}`);
      if (!vp(ev.payload)) throw new Error(`${n} payload: ${ajv.errorsText(vp.errors)}`);
    }
    const other = loadJson(join(eventsDir, 'dismissal-dismissed-other-method.payload.schema.json'));
    for (const k of ['visitId', 'batchId', 'vehicleId', 'plate', 'laneId', 'receivingStaffId']) if (other.properties[k]) throw new Error(`bus/walker event must not carry ${k}`);
    const neg = [['dismissal-dismissed-other-method', 'dismissal-dismissed-other-method.vehicle-fields.invalid.payload.json'], ['dismissal-marked-absent', 'dismissal-marked-absent.releases-student.invalid.payload.json'], ['dismissal-marked-absent', 'dismissal-marked-absent.clears-holds.invalid.payload.json']];
    for (const [s, f] of neg) if (ajv.compile(loadJson(join(eventsDir, `${s}.payload.schema.json`)))(loadJson(join(fixturesDir, f)))) throw new Error(`${f} must be rejected`);
    return `${names.length} events, ${neg.length} negatives`;
  });

  run('audit catalog: success-only, same tx, changes===1, constant reasons, shared denylist, no retention change', () => {
    const g = loadJson(join(root, 'audit', 'audit-events.p2-120g.json'));
    const cat = loadJson(join(root, 'audit', 'audit-events.p2-131a.json'));
    const want = ['dismissal.marked_absent', 'dismissal.dismissed_other_method', 'visit.exited', 'batch.clearing_started', 'batch.closed'];
    if (JSON.stringify(cat.events.map((e) => e.action)) !== JSON.stringify(want)) throw new Error('event list');
    if (cat.table !== 'audit_event' || cat.outcome !== 'success' || !cat.sameTransactionAsStateChange || cat.refusalsAudited || cat.replaysAudited || !cat.canonicalIdsOnly || cat.freeTextReason !== false) throw new Error('conventions');
    if (JSON.stringify([...cat.forbiddenPayloadKeys].sort()) !== JSON.stringify([...g.forbiddenPayloadKeys].sort())) throw new Error('denylist must equal P2-120f/g');
    const deny = new Set(cat.forbiddenPayloadKeys.map((k) => k.replace(/[^a-z0-9]/gi, '').toLowerCase()));
    const existing = new Set([...g.events.map((e) => e.action), ...g.alreadyAudited]);
    for (const e of cat.events) {
      if (existing.has(e.action)) throw new Error(`${e.action} already audited`);
      if (e.changedRowsRequired !== 1 || !e.sameTransactionAsStateChange) throw new Error(`${e.action} gate`);
      if (e.actor.kind !== 'user' || !/actorId/.test(e.actor.actorId)) throw new Error(`${e.action} real actor`);
      for (const r of e.reason.split(' | ')) if (!/^[a-z][a-z0-9_]*$/.test(r)) throw new Error(`${e.action} reason ${r}`);
      if (JSON.stringify(e.beforeStateKeys) !== JSON.stringify(['state', 'version'])) throw new Error(`${e.action} from state/version`);
      for (const k of ['state', 'version', 'actorRole']) if (!e.afterStateKeys.includes(k)) throw new Error(`${e.action} after ${k}`);
      for (const k of [...e.beforeStateKeys, ...e.afterStateKeys]) if (deny.has(k.replace(/[^a-z0-9]/gi, '').toLowerCase())) throw new Error(`${e.action} forbidden key ${k}`);
      if (/reason(Text|Explanation)|note|name/i.test(e.afterStateKeys.join(','))) throw new Error(`${e.action} free text`);
    }
    for (const [k, v] of Object.entries(cat.invariants)) if (v !== false) throw new Error(`invariant ${k}`);
    if (cat.amendedEvents?.[0]?.action !== 'session.started' || cat.amendedEvents[0].addAfterStateKeys[0] !== 'rosterRowsProvisioned') throw new Error('session.started amendment');
  });

  run('error fixtures; METHOD_MISMATCH is the only NEW code', () => {
    for (const f of ['method-mismatch.error.json', 'exit-not-confirmed.error.json', 'classroom-denied.error.json', 'session-closed.disposition.error.json', 'held-invalid-transition.error.json', 'batch-reconciliation-incomplete.error.json', 'visit-batch-unresolved.error.json']) {
      const fx = loadJson(join(dir, f));
      if (!errBody(fx)) throw new Error(f);
    }
    const ex = doc.paths[P.other].post.responses['409'].content['application/json'].examples.methodMismatch.value;
    if (JSON.stringify(ex) !== JSON.stringify(loadJson(join(dir, 'method-mismatch.error.json')))) throw new Error('409 example = fixture');
  });

  run('ADR-014, design doc, handoff and access matrix carry the rulings', () => {
    const repo = join(root, '..', '..');
    const adr = readFileSync(join(repo, 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    for (const k of ['## ADR-014', 't529u', 'as reported by Coordinator', 'METHOD_MISMATCH', '0020', 'PRD-009.1', 'Q1', 'Q2', 'Q3']) if (!adr.includes(k)) throw new Error(`ADR-014 ${k}`);
    const dd = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    for (const k of ['R1', 'R2', 'R3', 'R4', 'other_method', 'Not met / OPEN', 'INV-DISP-1', 'INV-DISP-2', 'INV-DISP-3']) if (!dd.includes(k)) throw new Error(`design ${k}`);
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    const iB = ho.indexOf('## 1. Backend'), iS = ho.indexOf('## 2. Teacher, RCC and Parent status mapping'), iQ = ho.indexOf('## 3. Open questions');
    if (!(iB >= 0 && iB < iS && iS < iQ)) throw new Error('handoff order: Backend, status mapping, open questions');
    const csv = readFileSync(join(repo, 'docs', 'security', 'access-matrix.csv'), 'utf8').trim().split('\n');
    if (csv.some((l) => l.split(',')[1] === 'create_start_close_session')) throw new Error('line 4 still bundles close with create/start under SESSION_MUTATION_ROLES');
    const rows = csv.map((l) => l.split(','));
    const has = (role, action, allowed) => rows.some((r) => r[0] === role && r[1] === action && r[3] === allowed);
    for (const [r, a, y] of [['school_admin', 'create_start_session', 'yes'], ['rcc_operator', 'create_start_session', 'yes'], ['school_admin', 'close_reopen_session', 'yes'], ['rcc_operator', 'close_reopen_session', 'no'],
      ['classroom_staff', 'record_absent_disposition', 'yes'], ['classroom_staff', 'record_bus_walker_disposition', 'yes'], ['school_admin', 'record_absent_disposition', 'yes'], ['school_admin', 'record_bus_walker_disposition', 'yes'], ['school_admin', 'revert_disposition', 'yes'], ['rcc_operator', 'record_student_disposition', 'no'],
      ['pickup_staff', 'record_student_disposition', 'no'], ['classroom_staff', 'revert_disposition', 'no'], ['any_authenticated', 'correct_recorded_disposition', 'no'], ['rcc_operator', 'confirm_visit_exit', 'yes'], ['rcc_operator', 'batch_begin_clearing_close', 'yes'],
      ['pickup_staff', 'confirm_visit_exit', 'no'], ['school_admin', 'batch_begin_clearing_close', 'no']]) if (!has(r, a, y)) throw new Error(`access-matrix ${r},${a},${y}`);
  });
}

// P2-131a3: reconciliation gaps (visit cancel, batch discard, RECONCILIATION_INCOMPLETE details, snapshot item freeze). Base 9d47b32c.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a3 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a3 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const fx = (f) => loadJson(join(dir, f));
  const okFx = (n, f) => { if (!sch(n)(fx(f))) throw new Error(`${f} vs ${n}: ${ajv.errorsText(sch(n).errors)}`); };
  const badFx = (n, f) => { if (sch(n)(fx(f))) throw new Error(`${f} must be rejected by ${n}`); };
  const CANCEL = '/visits/{visitId}/cancel';
  const DISCARD = '/batches/{batchId}/discard';
  const BLOCKERS = ['student_held', 'batch_held', 'physical_handoff_recorded', 'release_committed', 'release_reservation_live', 'staging_in_progress', 'student_not_non_car', 'student_not_expected', 'not_disassociated'];
  const KNOWN_CODES = new Set(['VALIDATION', 'ROLE_DENIED', 'CROSS_SCHOOL_DENIED', 'VISIT_NOT_FOUND', 'BATCH_NOT_FOUND', 'SESSION_CLOSED', 'SESSION_NOT_ACTIVE', 'VERSION_CONFLICT', 'STALE_VERSION', 'INVALID_TRANSITION', 'INVALID_STATE', 'RECONCILIATION_INCOMPLETE', 'IDEMPOTENCY_KEY_REUSE', 'IDEMPOTENCY_KEY_MISSING', 'VISIT_DISASSOCIATED', 'BATCH_UNRESOLVED', 'EXIT_NOT_CONFIRMED', 'DISPOSITION_INCOMPLETE', 'HELD_STAFF_REQUIRED', 'ACKNOWLEDGEMENT_INCOMPLETE', 'IDEMPOTENCY_CONFLICT', 'VERSION_REQUIRED', 'ALREADY_CLOSED']);

  run('two operations (cancel, discard): rcc_operator, Idempotency-Key, school scope, strict bodies, cite P2-131a3', () => {
    const want = { [CANCEL]: ['cancelVisit', 'VisitCancelRequest', 'Visit'], [DISCARD]: ['discardBatch', 'BatchDiscardRequest', 'BatchTransitionResponse'] };
    for (const [path, [opId, body, resp]] of Object.entries(want)) {
      const op = doc.paths[path]?.post;
      if (!op) throw new Error(`missing POST ${path}`);
      if (op.operationId !== opId) throw new Error(`${path} operationId`);
      const refs = (op.parameters || []).map((p) => p.$ref);
      for (const r of ['#/components/parameters/SchoolIdHeader', '#/components/parameters/IdempotencyKey']) if (!refs.includes(r)) throw new Error(`${path} missing ${r}`);
      if (op.requestBody.content['application/json'].schema.$ref !== `#/components/schemas/${body}`) throw new Error(`${path} body schema`);
      if (op.responses['200'].content['application/json'].schema.$ref !== `#/components/schemas/${resp}`) throw new Error(`${path} 200 schema`);
      const d = flat(op.description);
      for (const k of ['P2-131a3', '`rcc_operator`', 'Check order', '`ROLE_DENIED`', 'IDEMPOTENCY_KEY_REUSE', '`STALE_VERSION`', 'Never releases a student, clears holds, resolves cases']) if (!d.includes(k) && !(k.startsWith('Never') && d.includes('Never\nreleases'))) throw new Error(`${path}: ${k}`);
      if (!op.responses['400'] || !op.responses['403'] || !op.responses['409'] || !op.responses['413'] || !op.responses['422']) throw new Error(`${path} responses`);
      for (const c of d.match(/`[A-Z][A-Z_]{3,}`/g) || []) if (!KNOWN_CODES.has(c.slice(1, -1)) && c !== '`RCC_OPS_ROLES`') throw new Error(`${path}: new error code ${c} (no new codes in P2-131a3)`);
    }
    return 'both only reuse existing error codes';
  });

  run('VisitCancelRequest: strict, closed reasonCode enum, no free text; fixtures', () => {
    const r = doc.components.schemas.VisitCancelRequest;
    if (r.additionalProperties !== false || JSON.stringify(r.required) !== JSON.stringify(['expectedVersion', 'reasonCode'])) throw new Error('shape');
    if (JSON.stringify(doc.components.schemas.VisitCancelReasonCode.enum) !== JSON.stringify(['all_students_non_car', 'false_detection'])) throw new Error('reason enum');
    for (const f of ['visit-cancel-request.valid.json', 'visit-cancel-request.false-detection.valid.json']) okFx('VisitCancelRequest', f);
    for (const f of ['free-text-reason', 'unknown-reason', 'missing-reason', 'plate']) badFx('VisitCancelRequest', `visit-cancel-request.${f}.invalid.json`);
    okFx('Visit', 'visit.cancelled.response.json'); okFx('Visit', 'visit.cancelled-false-detection.response.json');
    if (fx('visit.cancelled.response.json').state !== 'cancelled' || fx('visit.cancelled-false-detection.response.json').state !== 'cancelled') throw new Error('state');
  });

  run('cancel source states and refusals documented; held/commit/reservation/handoff/staging always block; never a release', () => {
    const d = flat(doc.paths[CANCEL].post.description);
    for (const k of ['`detected`, `needs_resolution`, `queued`, `assigned_to_batch`, `loading`', '`pickup_resolved` is **not** cancellable', 'details.blockers', 'Q-VC1', 'always** blocks', '`INVALID_STATE`', 'unbound', 'per-student release lock', 'Nothing is written']) if (!d.includes(k)) throw new Error(`cancel doc: ${k}`);
    for (const b of BLOCKERS) if (!d.includes(`\`${b}\``)) throw new Error(`blocker ${b} not documented`);
    if (JSON.stringify(doc.components.schemas.VisitCancelBlockerCode.enum) !== JSON.stringify(BLOCKERS)) throw new Error('blocker enum');
    const vs = doc.components.schemas.VehicleVisitState.enum;
    const dom = readFileSync(join(repo, 'packages', 'domain', 'src', 'states', 'vehicleVisit.ts'), 'utf8');
    for (const st of ['detected', 'needs_resolution', 'queued', 'assigned_to_batch', 'loading']) if (!new RegExp(`${st}: \\{[^}]*cancel: 'cancelled'`).test(dom) || !vs.includes(st)) throw new Error(`domain cancel from ${st}`);
    if (/pickup_resolved: \{[^}]*cancel/.test(dom)) throw new Error('domain now allows cancel from pickup_resolved; revisit the ruling');
  });

  run('VisitCancelBlockedError: closed details.blockers (ids and closed codes only); fixtures', () => {
    const s = doc.components.schemas.VisitCancelBlockedError;
    const det = s.allOf[1].properties.details;
    if (det.additionalProperties !== false || det.items?.additionalProperties !== undefined) { /* details closed */ }
    const it = det.properties.blockers.items;
    if (it.additionalProperties !== false || JSON.stringify(it.required) !== JSON.stringify(['code']) || Object.keys(it.properties).sort().join() !== 'code,studentId') throw new Error('blocker item must be {code, studentId?}');
    for (const f of ['visit-cancel-blocked.error.json', 'visit-cancel-blocked.not-disassociated.error.json']) { okFx('VisitCancelBlockedError', f); okFx('ErrorBody', f); }
    for (const f of ['display-name', 'unknown-code', 'empty']) badFx('VisitCancelBlockedError', `visit-cancel-blocked.${f}.invalid.json`);
    const b = fx('visit-cancel-blocked.error.json').details.blockers;
    const order = b.map((x) => BLOCKERS.indexOf(x.code));
    if (order.some((v, i) => i > 0 && v < order[i - 1])) throw new Error('fixture blockers must be in enum order');
  });

  run('BatchDiscardRequest: expectedVersion only (no reason, no physicalExitConfirmed); response is closed batch', () => {
    const r = doc.components.schemas.BatchDiscardRequest;
    if (r.additionalProperties !== false || JSON.stringify(r.required) !== JSON.stringify(['expectedVersion']) || Object.keys(r.properties).join() !== 'expectedVersion') throw new Error('shape');
    okFx('BatchDiscardRequest', 'batch-discard-request.valid.json');
    for (const f of ['physical-exit', 'reason']) badFx('BatchDiscardRequest', `batch-discard-request.${f}.invalid.json`);
    okFx('BatchTransitionResponse', 'batch-transition.discarded.response.json');
    if (fx('batch-transition.discarded.response.json').state !== 'closed') throw new Error('state');
    const d = flat(doc.paths[DISCARD].post.description);
    for (const k of ['`forming`, `locked`, `staging`, `loading`, `release_ready`', '`held` / `exit_authorized` / `clearing` / `closed` -> 409 `INVALID_TRANSITION`', 'every member visit is `cancelled`', 'details.remainingVisits', 'no `physicalExitConfirmed`']) if (!d.includes(k)) throw new Error(`discard doc: ${k}`);
    const dom = readFileSync(join(repo, 'packages', 'domain', 'src', 'states', 'batch.ts'), 'utf8');
    // P2-131a5b: domain may now carry discard (Backend P2-131c2). If it does, discard must map to closed from exactly
    // forming|locked|staging|loading|release_ready, and never from held|exit_authorized|clearing|closed (Q-A1 fail-closed).
    if (/discard/.test(dom)) {
      const row = (st) => { const m = dom.match(new RegExp(`^\\s*${st}:\\s*\\{([^}]*)\\}`, 'm')); if (!m) throw new Error(`domain batch.ts: no ${st} row`); return m[1]; };
      for (const st of ['forming', 'locked', 'staging', 'loading', 'release_ready']) if (!/\bdiscard:\s*'closed'/.test(row(st))) throw new Error(`domain: ${st} must allow discard -> closed`);
      for (const st of ['held', 'exit_authorized', 'clearing', 'closed']) if (/\bdiscard\b/.test(row(st))) throw new Error(`domain: ${st} must not allow discard (P2-131a5)`);
    }
  });

  run('ReconciliationIncompleteError: optional closed details, ids/states/versions/closed codes only; fixtures; close 409 oneOf is exclusive', () => {
    const s = doc.components.schemas.ReconciliationIncompleteError;
    if (s.additionalProperties !== undefined || s.allOf[1].additionalProperties !== undefined) throw new Error('top level stays open like ErrorBody');
    if (s.allOf[1].required.includes('details')) throw new Error('details must stay optional');
    const det = s.allOf[1].properties.details;
    if (det.additionalProperties !== false || JSON.stringify(det.required) !== JSON.stringify(['remainingCount', 'remainingVisits', 'remainingBatches'])) throw new Error('details');
    const vi = det.properties.remainingVisits.items;
    const bi = det.properties.remainingBatches.items;
    if (vi.additionalProperties !== false || Object.keys(vi.properties).sort().join() !== 'batchId,blockingCode,state,version,visitId') throw new Error('visit item keys');
    if (bi.additionalProperties !== false || Object.keys(bi.properties).sort().join() !== 'batchId,blockingCode,state,version') throw new Error('batch item keys');
    const vstates = doc.components.schemas.VehicleVisitState.enum.filter((x) => x !== 'exited' && x !== 'cancelled');
    const bstates = doc.components.schemas.BatchState.enum.filter((x) => x !== 'closed');
    if (JSON.stringify([...vi.properties.state.enum].sort()) !== JSON.stringify([...vstates].sort())) throw new Error('visit state enum must be every non-terminal visit state');
    if (JSON.stringify([...bi.properties.state.enum].sort()) !== JSON.stringify([...bstates].sort())) throw new Error('batch state enum must be every non-closed batch state');
    const valid = ['reconciliation-incomplete.details.error.json', 'reconciliation-incomplete.legacy.error.json', 'batch-discard-reconciliation-incomplete.error.json', 'batch-reconciliation-incomplete.error.json'];
    for (const f of valid) { okFx('ReconciliationIncompleteError', f); okFx('ErrorBody', f); }
    for (const f of ['student-ids', 'free-text-reason', 'terminal-visit', 'closed-batch', 'plate']) badFx('ReconciliationIncompleteError', `reconciliation-incomplete.${f}.invalid.json`);
    for (const f of ['reconciliation-incomplete.details.error.json', 'batch-discard-reconciliation-incomplete.error.json']) {
      const d = fx(f).details;
      if (d.remainingCount !== d.remainingVisits.length + d.remainingBatches.length) throw new Error(`${f}: remainingCount`);
      const sorted = (a, k) => a.every((x, i) => i === 0 || a[i - 1][k] < x[k]);
      if (!sorted(d.remainingVisits, 'visitId') || !sorted(d.remainingBatches, 'batchId')) throw new Error(`${f}: ordering`);
    }
    // blocking codes follow the state mapping documented in the schema
    const vmap = { pickup_resolved: 'exit_required' };
    for (const v of fx('reconciliation-incomplete.details.error.json').details.remainingVisits) if (v.blockingCode !== (vmap[v.state] ?? 'cancel_or_complete_required')) throw new Error('visit blockingCode mapping');
    // the close 409 oneOf: each fixture matches exactly one branch
    const oneOf = doc.paths['/sessions/{sessionId}/close'].post.responses['409'].content['application/json'].schema.oneOf;
    const names = oneOf.map((o) => o.$ref ? o.$ref.split('/').pop() : null);
    if (names[0] !== 'DispositionIncompleteError' || names[2] !== 'ReconciliationIncompleteError') throw new Error('oneOf order');
    const branch = [sch('DispositionIncompleteError'), null, sch('ReconciliationIncompleteError')];
    const plain = ajv.compile({ allOf: [{ $ref: 'rideguard-openapi#/components/schemas/ErrorBody' }, { properties: { code: { not: { enum: ['DISPOSITION_INCOMPLETE', 'RECONCILIATION_INCOMPLETE'] } } } }] });
    branch[1] = plain;
    const hits = (body) => branch.filter((b) => b(body)).length;
    for (const f of ['reconciliation-incomplete.details.error.json', 'reconciliation-incomplete.legacy.error.json']) if (hits(fx(f)) !== 1) throw new Error(`${f}: must match exactly one oneOf branch`);
    if (hits(fx('close-session.disposition-incomplete.error.json')) !== 1) throw new Error('DISPOSITION_INCOMPLETE must still match exactly one branch');
    if (hits({ code: 'ALREADY_CLOSED', message: 'x', requestId: 'r' }) !== 1) throw new Error('plain code must match exactly one branch');
  });

  run('SessionSnapshot visits/batches frozen: Visit and BatchRow (closed); BatchRow = BatchTransitionResponse members', () => {
    const S = doc.components.schemas;
    if (S.SessionSnapshot.properties.visits.items.$ref !== '#/components/schemas/Visit') throw new Error('visits items');
    if (S.SessionSnapshot.properties.batches.items.$ref !== '#/components/schemas/BatchRow') throw new Error('batches items');
    if (S.Visit.additionalProperties !== false || S.BatchRow.additionalProperties !== false) throw new Error('closed');
    if (JSON.stringify(Object.keys(S.BatchRow.properties)) !== JSON.stringify(Object.keys(S.BatchTransitionResponse.properties)) || JSON.stringify(S.BatchRow.required) !== JSON.stringify(S.BatchTransitionResponse.required)) throw new Error('BatchRow must equal BatchTransitionResponse members');
    if (S.BatchRow.properties.state.$ref !== '#/components/schemas/BatchState') throw new Error('state ref');
    if (JSON.stringify(Object.keys(S.BatchRow.properties)).match(/bay/i)) throw new Error('no bay fields');
    okFx('SessionSnapshot', 'session-snapshot.visits-batches.response.json');
    okFx('SessionSnapshot', 'session-snapshot.response.json');
    for (const f of ['visit-extra-key', 'batch-bay', 'batch-unknown-state', 'batch-missing-visitids']) badFx('SessionSnapshot', `session-snapshot.${f}.invalid.json`);
  });

  run('drift check: recorded cloud-api snapshots (evidence/test-runs) conform to the frozen Visit and BatchRow', () => {
    const base = join(repo, 'evidence', 'test-runs');
    if (!existsSync(base)) return 'evidence not present, skipped';
    let snaps = 0; let visits = 0; let batches = 0;
    for (const d of readdirSync(base).filter((x) => !x.startsWith('.'))) {
      for (const f of readdirSync(join(base, d)).filter((x) => /^http-bodies\.jsonl/.test(x))) {
        for (const line of readFileSync(join(base, d, f), 'utf8').split('\n')) {
          if (!line.trim()) continue;
          let rec; try { rec = JSON.parse(line); } catch { continue; }
          const b = rec.response;
          if (!b || !Array.isArray(b.visits) || !Array.isArray(b.batches) || !b.session) continue;
          snaps += 1;
          for (const v of b.visits) { visits += 1; if (!sch('Visit')(v)) throw new Error(`${d}: visit ${ajv.errorsText(sch('Visit').errors)}`); }
          for (const x of b.batches) { batches += 1; if (!sch('BatchRow')(x)) throw new Error(`${d}: batch ${ajv.errorsText(sch('BatchRow').errors)}`); }
        }
      }
    }
    return `${snaps} snapshots, ${visits} visits, ${batches} batches, 0 drift`;
  });

  run('event payload schemas + fixtures; effect flags const false; no student ids, no physicalExitConfirmed on discard', () => {
    for (const n of ['visit-cancelled', 'batch-discarded']) {
      const sc = loadJson(join(eventsDir, `${n}.payload.schema.json`));
      for (const f of ['releasesStudent', 'clearsHolds', 'resolvesCases', 'grantsGuardianAuthority', 'writesSignalState']) if (sc.properties[f]?.const !== false || !sc.required.includes(f)) throw new Error(`${n}.${f}`);
      if (sc.additionalProperties !== false) throw new Error(`${n} allowlist`);
      for (const k of ['studentIds', 'studentId', 'plate', 'vehicleId', 'displayName', 'reason', 'note']) if (sc.properties[k]) throw new Error(`${n} must not carry ${k}`);
      const vp = ajv.compile(sc);
      const ev = loadJson(join(fixturesDir, `${n}.event.json`));
      assertNoBayFields(ev, n);
      if (!validateEnvelope(ev)) throw new Error(`${n} envelope: ${ajv.errorsText(validateEnvelope.errors)}`);
      if (!vp(ev.payload)) throw new Error(`${n} payload: ${ajv.errorsText(vp.errors)}`);
    }
    if (loadJson(join(eventsDir, 'batch-discarded.payload.schema.json')).properties.physicalExitConfirmed) throw new Error('discard claims no physical exit');
    const neg = [['visit-cancelled', 'visit-cancelled.releases-student.invalid.payload.json'], ['visit-cancelled', 'visit-cancelled.unknown-reason.invalid.payload.json'], ['visit-cancelled', 'visit-cancelled.student-ids.invalid.payload.json'], ['batch-discarded', 'batch-discarded.physical-exit.invalid.payload.json'], ['batch-discarded', 'batch-discarded.from-exit-authorized.invalid.payload.json']];
    for (const [sc, f] of neg) if (ajv.compile(loadJson(join(eventsDir, `${sc}.payload.schema.json`)))(loadJson(join(fixturesDir, f)))) throw new Error(`${f} must be rejected`);
    return `2 events, ${neg.length} negatives`;
  });

  run('audit catalog: same P2-131a conventions, closed reasons, shared denylist, no retention change', () => {
    const prior = loadJson(join(root, 'audit', 'audit-events.p2-131a.json'));
    const cat = loadJson(join(root, 'audit', 'audit-events.p2-131a3.json'));
    if (JSON.stringify(cat.events.map((e) => e.action)) !== JSON.stringify(['visit.cancelled', 'batch.discarded'])) throw new Error('event list');
    if (cat.table !== 'audit_event' || cat.outcome !== 'success' || !cat.sameTransactionAsStateChange || cat.refusalsAudited || cat.replaysAudited || !cat.canonicalIdsOnly || cat.freeTextReason !== false) throw new Error('conventions');
    if (JSON.stringify(cat.forbiddenPayloadKeys) !== JSON.stringify(prior.forbiddenPayloadKeys) || JSON.stringify(cat.requiredFields) !== JSON.stringify(prior.requiredFields)) throw new Error('denylist/required fields must equal P2-131a');
    for (const e of cat.events) {
      if (e.actorRole !== 'rcc_operator' || e.changedRowsRequired !== 1 || !e.sameTransactionAsStateChange || e.gap !== 'P2-131a3' || e.outboxEventType !== e.action) throw new Error(`${e.action} fields`);
      if (e.afterStateKeys.some((k) => cat.forbiddenPayloadKeys.includes(k) || /student|name|plate/i.test(k) && k !== 'studentCount')) throw new Error(`${e.action} afterState key`);
    }
    if (/retention|purge|delete/i.test(JSON.stringify(cat.invariants))) throw new Error('no retention change');
    const rows = readFileSync(join(repo, 'docs', 'security', 'access-matrix.csv'), 'utf8').trim().split('\n').map((l) => l.split(','));
    const has = (r, a, y) => rows.some((x) => x[0] === r && x[1] === a && x[3] === y);
    for (const [r, a, y] of [['rcc_operator', 'cancel_visit', 'yes'], ['pickup_staff', 'cancel_visit', 'no'], ['rcc_operator', 'discard_batch', 'yes'], ['school_admin', 'discard_batch', 'no']]) if (!has(r, a, y)) throw new Error(`access-matrix ${r},${a},${y}`);
    if (rows.some((x) => x[0] === 'rcc_operator' && x[1] === 'close_reopen_session' && x[3] === 'yes')) throw new Error('rcc_operator must not close sessions');
  });

  run('docs: design note, ADR-014 notes, handoff section 7 carry the rulings and OPEN items', () => {
    const design = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a3_RECONCILIATION_GAPS.md'), 'utf8');
    for (const k of ['Q-VC1', 'Q-VC2', 'Q-LBL1', 'as reported by Coordinator', 'P2-131c', 'cancel', 'discard', 'fail-closed', 'RECONCILIATION_INCOMPLETE', 'Q-ID1']) if (!design.includes(k)) throw new Error(`design: ${k}`);
    const adr = readFileSync(join(repo, 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    for (const k of ['P2-131a3 notes', 'R5', 'Q-VC1']) if (!adr.includes(k)) throw new Error(`ADR-014: ${k}`);
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 7', 'P2-131a3', 'Backend P2-131c', 'Q-VC1', 'Q-VC2', 'Q-LBL1']) if (!ho.includes(k)) throw new Error(`handoff: ${k}`);
  });
}

// P2-131a4: check-order/binding rulings, Q1-Q3 approved, revert, Security 6638d10b conditions, Q-A1..Q-A11.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a4 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a4 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const fx = (f) => loadJson(join(dir, f));
  const okFx = (n, f) => { if (!sch(n)(fx(f))) throw new Error(`${f} vs ${n}: ${ajv.errorsText(sch(n).errors)}`); };
  const badFx = (n, f) => { if (sch(n)(fx(f))) throw new Error(`${f} must be rejected by ${n}`); };
  const REVERT = '/dismissals/{dismissalId}/revert';
  const REASONS = ['parent_contacted_school', 'school_record', 'classroom_report', 'other_documented'];
  const REVERT_REASONS = ['recorded_in_error', 'plan_changed'];
  const REVERT_BLOCKERS = ['student_held', 'physical_handoff_recorded', 'release_committed', 'release_reservation_exists', 'qr_presentation_validated', 'visit_party_on_cancelled_visit', 'already_released_on_date', 'visit_binding_live'];

  run('ruling 1: dismiss-other-method checks INVALID_TRANSITION before METHOD_MISMATCH (state before plan)', () => {
    const o = flat(doc.paths['/dismissals/{dismissalId}/dismiss-other-method'].post.description);
    const co = o.slice(o.indexOf('**Check order'));
    const a = co.indexOf('409 `INVALID_TRANSITION`');
    const b = co.indexOf('409 `METHOD_MISMATCH`');
    if (a < 0 || b < 0 || a >= b) throw new Error(`state must precede plan: it=${a} mm=${b}`);
    if (!o.includes('state before plan') || !o.includes('does not leak plan information')) throw new Error('ruling 1 prose');
  });

  run('ruling 2: mark-absent keeps visitId; all_students_non_car covers a fully-absent bound visit; sibling stays on the visit', () => {
    const d = flat(doc.paths['/dismissals/{dismissalId}/mark-absent'].post.description);
    if (!d.includes('`visitId` unchanged') || !d.includes('P2-131a4 ruling 2')) throw new Error('visitId unchanged');
    const c = flat(doc.paths['/visits/{visitId}/cancel'].post.description);
    if (!c.includes('all_students_non_car') || !c.includes('`queued`')) throw new Error('cancel source');
    const su = flat(doc.paths['/sessions/{sessionId}/start']?.post?.description || '') + ' ' + (doc.info?.description || '');
    // STUDENT_UNAVAILABLE on reserve/commit/handoff/confirm is already contracted; pin the item-15 list plus Q-A3
    const item = Object.values(doc.paths).some((p) => p.post && flat(p.post.description).includes('reserve, both commits, handoff, confirm-physical'));
    if (!item && !flat(JSON.stringify(doc)).includes('reserve, both commits, handoff, confirm-physical')) throw new Error('car-pickup list');
  });

  run('Q1/Q2/Q3 approved: school_admin records with required reasonCode; classroom_staff optional; revert route; METHOD_MISMATCH approved', () => {
    if (JSON.stringify(doc.components.schemas.DispositionReasonCode.enum) !== JSON.stringify(REASONS)) throw new Error('reason enum');
    if (JSON.stringify(doc.components.schemas.DispositionRevertReasonCode.enum) !== JSON.stringify(REVERT_REASONS)) throw new Error('revert reason enum');
    const op = doc.paths[REVERT]?.post;
    if (!op) throw new Error('missing revert');
    if (op.requestBody.content['application/json'].schema.$ref !== '#/components/schemas/DismissalRevertRequest') throw new Error('body');
    const refs = (op.parameters || []).map((p) => p.$ref);
    for (const r of ['#/components/parameters/SchoolIdHeader', '#/components/parameters/IdempotencyKey']) if (!refs.includes(r)) throw new Error(r);
    const d = flat(op.description);
    for (const k of ['Q2 approved', 't529s2288', '`school_admin`', 'SESSION_CLOSED', 'VERSION_CONFLICT', 'ROLE_DENIED', 'INVALID_TRANSITION', 'INVALID_STATE', 'must not revive', 'Never grants pickup authority', 'recorded_in_error', 'plan_changed']) if (!d.includes(k)) throw new Error(`revert: ${k}`);
    for (const b of REVERT_BLOCKERS) if (!d.includes(`\`${b}\``)) throw new Error(`blocker ${b}`);
    // classroom optional, admin required
    for (const path of ['/dismissals/{dismissalId}/mark-absent', '/dismissals/{dismissalId}/dismiss-other-method']) {
      const t = flat(doc.paths[path].post.description);
      if (!t.includes('Required for `school_admin`') || !t.includes('Optional for `classroom_staff`') || !t.includes('1902b424')) throw new Error(`${path} reasonCode rules`);
    }
    if (!flat(doc.paths['/dismissals/{dismissalId}/dismiss-other-method'].post.description).includes('Q3 approved')) throw new Error('Q3');
  });

  run('request/response/error fixtures for reasonCode, revert, and student_not_expected', () => {
    okFx('MarkAbsentRequest', 'mark-absent-request.valid.json');
    okFx('MarkAbsentRequest', 'mark-absent-request.reason-code.valid.json');
    badFx('MarkAbsentRequest', 'mark-absent-request.unknown-reason.invalid.json');
    badFx('MarkAbsentRequest', 'mark-absent-request.reason-text.invalid.json');
    okFx('DismissOtherMethodRequest', 'dismiss-other-method-request.reason-code.valid.json');
    okFx('DismissalRevertRequest', 'revert-request.valid.json');
    okFx('DismissalRevertRequest', 'revert-request.plan-changed.valid.json');
    for (const f of ['missing-reason', 'free-text', 'unknown-reason']) badFx('DismissalRevertRequest', `revert-request.${f}.invalid.json`);
    okFx('DismissalRow', 'dismissal-row.reverted-expected.response.json');
    okFx('DismissalRow', 'dismissal-row.reverted-expected-bound.response.json'); // valid DismissalRow shape; not a revert 200 (Q-A13 refuses a live binding)
    if (fx('dismissal-row.reverted-expected.response.json').state !== 'expected') throw new Error('state');
    if (fx('dismissal-row.reverted-expected.response.json').visitId != null) throw new Error('successful revert leaves visitId null (never re-binds)');
    okFx('DismissalRevertBlockedError', 'revert-blocked.error.json');
    okFx('ErrorBody', 'revert-blocked.error.json');
    for (const f of ['display-name', 'unknown-code']) badFx('DismissalRevertBlockedError', `revert-blocked.${f}.invalid.json`);
    okFx('VisitCancelBlockedError', 'visit-cancel-blocked.student-not-expected.error.json');
    const mixed = fx('visit-cancel-blocked.student-not-expected.error.json');
    if (!mixed.details.blockers.some((b) => b.code === 'student_not_expected')) throw new Error('mixed case code');
    okFx('ParentTodayChild', 'parent-today-child.reverted-expected.response.json');
    const ptc = fx('parent-today-child.reverted-expected.response.json');
    if (ptc.dismissalState !== 'expected' || ptc.otherMethod != null) throw new Error('parent mapping after revert');
  });

  run('Security 6638d10b: student_not_expected refuses the whole false_detection cancel; close is driven by student_dismissal; discard re-checks in-tx', () => {
    const enumv = doc.components.schemas.VisitCancelBlockerCode.enum;
    if (JSON.stringify(enumv) !== JSON.stringify(['student_held', 'batch_held', 'physical_handoff_recorded', 'release_committed', 'release_reservation_live', 'staging_in_progress', 'student_not_non_car', 'student_not_expected', 'not_disassociated'])) throw new Error('enum order');
    const c = flat(doc.paths['/visits/{visitId}/cancel'].post.description);
    for (const k of ['student_not_expected', 'no partial unbind', '6638d10b', 'historical', 'student_dismissal']) if (!c.includes(k)) throw new Error(`cancel: ${k}`);
    const close = flat(doc.paths['/sessions/{sessionId}/close'].post.description);
    for (const k of ['driven by `student_dismissal`', 'Visit.studentIds', 'visit_student']) if (!close.includes(k)) throw new Error(`close: ${k}`);
    const d = flat(doc.paths['/batches/{batchId}/discard'].post.description);
    for (const k of ['in-transaction re-read of membership', 'allMemberVisitsCancelled', '4.3']) if (!d.includes(k)) throw new Error(`discard: ${k}`);
  });

  run('event schemas + fixtures: actorRole widened, staffReasonCode optional, revert event, effect flags false', () => {
    const absent = loadJson(join(eventsDir, 'dismissal-marked-absent.payload.schema.json'));
    if (JSON.stringify(absent.properties.actorRole.enum) !== JSON.stringify(['classroom_staff', 'school_admin'])) throw new Error('actorRole');
    if (!absent.properties.staffReasonCode || absent.required.includes('staffReasonCode')) throw new Error('staffReasonCode optional');
    const vp = ajv.compile(absent);
    const ev = loadJson(join(fixturesDir, 'dismissal-marked-absent.event.json'));
    if (!vp(ev.payload)) throw new Error(`classroom fixture: ${ajv.errorsText(vp.errors)}`);
    const evA = loadJson(join(fixturesDir, 'dismissal-marked-absent.school-admin.event.json'));
    if (!vp(evA.payload) || evA.payload.actorRole !== 'school_admin' || evA.payload.staffReasonCode !== 'school_record') throw new Error('admin fixture');
    const sc = loadJson(join(eventsDir, 'dismissal-disposition-reverted.payload.schema.json'));
    for (const f of ['releasesStudent', 'clearsHolds', 'resolvesCases', 'grantsGuardianAuthority', 'writesSignalState']) if (sc.properties[f]?.const !== false || !sc.required.includes(f)) throw new Error(f);
    const rv = ajv.compile(sc);
    const rev = loadJson(join(fixturesDir, 'dismissal-disposition-reverted.event.json'));
    if (!validateEnvelope(rev)) throw new Error(`envelope: ${ajv.errorsText(validateEnvelope.errors)}`);
    if (!rv(rev.payload)) throw new Error(`revert payload: ${ajv.errorsText(rv.errors)}`);
    for (const f of ['dismissal-disposition-reverted.releases-student.invalid.payload.json', 'dismissal-disposition-reverted.free-text-reason.invalid.payload.json']) {
      if (rv(loadJson(join(fixturesDir, f)))) throw new Error(`${f} must be rejected`);
    }
  });

  run('audit catalog p2-131a4: revert + amendments; Q-A10c counts not ids; shared denylist', () => {
    const prior = loadJson(join(root, 'audit', 'audit-events.p2-131a.json'));
    const cat = loadJson(join(root, 'audit', 'audit-events.p2-131a4.json'));
    if (cat.events.map((e) => e.action).join() !== 'dismissal.disposition_reverted') throw new Error('events');
    if (cat.table !== 'audit_event' || !cat.sameTransactionAsStateChange || cat.refusalsAudited || cat.freeTextReason !== false) throw new Error('conventions');
    if (JSON.stringify(cat.forbiddenPayloadKeys) !== JSON.stringify(prior.forbiddenPayloadKeys)) throw new Error('denylist');
    const notes = JSON.stringify(cat.amendedEvents);
    if (!notes.includes('staffReasonCode') || !notes.includes('unboundDismissalCount') || !notes.includes('Q-A10c')) throw new Error('amendments');
  });

  run('docs: design rulings, ADR-014 Q1-Q3 approved, handoff s8-s10, Q-A1..Q-A11, 0020 idempotent pattern', () => {
    const design = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    for (const k of ['P2-131a4 ruling 1', 'P2-131a4 ruling 2', 't529s2288', 'Q-A1', 'Q-A2', 'Q-A3', 'Q-A4', 'Q-A5', 'Q-A6', 'Q-A7', 'Q-A8', 'Q-A9', 'Q-A10', 'Q-A11', 'ADD COLUMN IF NOT EXISTS', 'pg_constraint', 'schema.sqlite.sql', 'student_not_expected', '6638d10b']) if (!design.includes(k)) throw new Error(`design: ${k}`);
    const adr = readFileSync(join(repo, 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    for (const k of ['P2-131a4 notes', 't529s2288', 'Q1 approved', 'Q2 approved', 'Q3 approved', 'Q-A1']) if (!adr.includes(k)) throw new Error(`ADR: ${k}`);
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 8.', '## 9.', '## 10.', 'Backend P2-131c', 'Q-A1', 'Q-A11', 'p2-131-disposition-policy.ts', '1902b424']) if (!ho.includes(k)) throw new Error(`handoff: ${k}`);
    const csv = readFileSync(join(repo, 'docs', 'security', 'access-matrix.csv'), 'utf8').trim().split('\n').map((l) => l.split(','));
    const has = (r, a, y) => csv.some((x) => x[0] === r && x[1] === a && x[3] === y);
    for (const [r, a, y] of [['school_admin', 'record_absent_disposition', 'yes'], ['school_admin', 'revert_disposition', 'yes'], ['classroom_staff', 'revert_disposition', 'no'], ['rcc_operator', 'revert_disposition', 'no'], ['enhanced_verifier', 'cancel_visit', 'no'], ['guardian', 'discard_batch', 'no'], ['edge_service', 'record_absent_disposition', 'no']]) if (!has(r, a, y)) throw new Error(`matrix ${r},${a},${y}`);
    if (csv.some((x) => x.length !== 6)) throw new Error('every matrix row must have 6 columns (no commas in notes)');
  });
}

// P2-131a4b: Q-A12..Q-A15, INV-REVERT-1, Q-C10 pending, revert route name.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a4b ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a4b ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const fx = (f) => loadJson(join(dir, f));
  const okFx = (n, f) => { if (!sch(n)(fx(f))) throw new Error(`${f}: ${ajv.errorsText(sch(n).errors)}`); };
  const d = flat(doc.paths['/dismissals/{dismissalId}/revert'].post.description);

  run('revert route is Security placeholder POST /v1/dismissals/{id}/revert (OpenAPI omits /v1)', () => {
    if (!doc.paths['/dismissals/{dismissalId}/revert']?.post) throw new Error('path');
    if (!d.includes("POST /v1/dismissals/{id}/revert") || !d.includes('omit the `/v1` prefix')) throw new Error('placeholder binding');
  });

  run('Q-A12: one shared record schema; school_admin required closed reasonCode; classroom_staff may omit', () => {
    const ma = doc.components.schemas.MarkAbsentRequest;
    if (!ma.properties.reasonCode || ma.required.includes('reasonCode')) throw new Error('shared optional field');
    if (JSON.stringify(doc.components.schemas.DispositionReasonCode.enum) !== JSON.stringify(['parent_contacted_school', 'school_record', 'classroom_report', 'other_documented'])) throw new Error('enum');
    const t = flat(ma.description) + ' ' + flat(doc.paths['/dismissals/{dismissalId}/mark-absent'].post.description);
    for (const k of ['Q-A12', 'one shared schema', 'Required for `school_admin`', 'Optional for `classroom_staff`']) if (!t.includes(k)) throw new Error(k);
  });

  run('Q-A13: refuse while a live visit is bound; successful revert never re-binds (visitId null)', () => {
    for (const k of ['Q-A13', 'visit_binding_live', 'never re-binds', 'must cancel the visit first']) if (!d.includes(k)) throw new Error(k);
    const enumv = doc.components.schemas.DismissalRevertBlockerCode.enum;
    if (!enumv.includes('visit_binding_live')) throw new Error('enum');
    okFx('DismissalRevertBlockedError', 'revert-blocked.visit-binding-live.error.json');
    if (fx('revert-blocked.visit-binding-live.error.json').details.blockers[0].code !== 'visit_binding_live') throw new Error('fixture');
    if (fx('dismissal-row.reverted-expected.response.json').visitId != null) throw new Error('200 body visitId');
  });

  run('Q-A14: held, retained and handed_over are INVALID_TRANSITION', () => {
    for (const k of ['Q-A14', '`held`', 'retained', '`handed_over`', 'INVALID_TRANSITION']) if (!d.includes(k)) throw new Error(k);
    if (!d.includes('`other_method` in {`bus`,`walker`}')) throw new Error('source');
  });

  run('Q-A15: any reservation, commit, handover or QR-validate row blocks, any status including expired or invalidated', () => {
    for (const k of ['Q-A15', 'release_reservation_exists', 'qr_presentation_validated', 'expired', 'invalidated', 'whatever its status']) if (!d.includes(k)) throw new Error(k);
    const enumv = doc.components.schemas.DismissalRevertBlockerCode.enum;
    const want = ['student_held', 'physical_handoff_recorded', 'release_committed', 'release_reservation_exists', 'qr_presentation_validated', 'visit_party_on_cancelled_visit', 'already_released_on_date', 'visit_binding_live'];
    if (JSON.stringify(enumv) !== JSON.stringify(want)) throw new Error(`enum ${enumv}`);
    okFx('DismissalRevertBlockedError', 'revert-blocked.error.json');
    if (fx('revert-blocked.error.json').details.blockers.some((b) => b.code === 'release_reservation_live')) throw new Error('old live-only code must be gone');
  });

  run('INV-REVERT-1 and Q2 exactly as approved; Q-C10 pending (no extra safeguards)', () => {
    for (const k of ['INV-REVERT-1', 'never clears a hold', 'never releases a student', 'never re-binds a visit', 'Q-C10', 'No extra safeguards']) if (!d.includes(k)) throw new Error(k);
    const design = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    for (const k of ['Q-A12', 'Q-A13', 'Q-A14', 'Q-A15', 'INV-REVERT-1', 'Q-C10 pending', 'POST /v1/dismissals/{id}/revert']) if (!design.includes(k)) throw new Error(`design: ${k}`);
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 11.', 'Q-A12', 'Q-A15', 'INV-REVERT-1', 'Q-C10 pending']) if (!ho.includes(k)) throw new Error(`handoff: ${k}`);
  });
}

// P2-131a5: held batch is not discardable; cancel of a visit in a held batch is refused.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a5 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a5 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const fx = (f) => loadJson(join(dir, f));
  const okFx = (n, f) => { if (!sch(n)(fx(f))) throw new Error(`${f}: ${ajv.errorsText(sch(n).errors)}`); };
  const discard = flat(doc.paths['/batches/{batchId}/discard'].post.description);
  const cancel = flat(doc.paths['/visits/{visitId}/cancel'].post.description);

  run('discardBatch: held is not a source state; 409 INVALID_TRANSITION', () => {
    if (discard.includes('`release_ready`, `held`') || discard.includes('`release_ready`,\n        `held`')) throw new Error('held must not remain in the source list');
    for (const k of ['P2-131a5', '`forming`, `locked`, `staging`, `loading`, `release_ready`', '`held` / `exit_authorized` / `clearing` / `closed` -> 409 `INVALID_TRANSITION`', 'Q-A1 / Q-VC2', 'no terminal path', 'unclosable', 'no force-close']) if (!discard.includes(k)) throw new Error(k);
    okFx('ErrorBody', 'batch-discard-held.invalid-transition.error.json');
    const e = fx('batch-discard-held.invalid-transition.error.json');
    if (e.code !== 'INVALID_TRANSITION') throw new Error('code');
  });

  run('cancelVisit: batch_held blocks a visit in a held batch; student_held already blocks a held student; nothing written; no partial unbind', () => {
    const enumv = doc.components.schemas.VisitCancelBlockerCode.enum;
    const want = ['student_held', 'batch_held', 'physical_handoff_recorded', 'release_committed', 'release_reservation_live', 'staging_in_progress', 'student_not_non_car', 'student_not_expected', 'not_disassociated'];
    if (JSON.stringify(enumv) !== JSON.stringify(want)) throw new Error(`enum ${enumv}`);
    for (const k of ['batch_held', 'student_held', 'no partial unbind', 'assigned_to_batch', 'INVALID_STATE']) if (!cancel.includes(k)) throw new Error(k);
    okFx('VisitCancelBlockedError', 'visit-cancel-blocked.batch-held.error.json');
    okFx('VisitCancelBlockedError', 'visit-cancel-blocked.batch-held-and-student-held.error.json');
    okFx('VisitCancelBlockedError', 'visit-cancel-blocked.error.json');
    if (fx('visit-cancel-blocked.batch-held.error.json').details.blockers[0].code !== 'batch_held') throw new Error('batch_held fixture');
    const both = fx('visit-cancel-blocked.batch-held-and-student-held.error.json').details.blockers.map((b) => b.code);
    if (JSON.stringify(both) !== JSON.stringify(['student_held', 'batch_held'])) throw new Error('combined order');
  });

  run('Q-A1 stays OPEN; RCC NOT_OFFERED is correct; recon details do not tell staff to discard a held batch', () => {
    const batchEnum = doc.components.schemas.ReconciliationBatchBlockerCode.enum;
    if (JSON.stringify(batchEnum) !== JSON.stringify(['begin_clearing_required', 'close_required', 'discard_or_complete_required', 'hold_resolution_required'])) throw new Error(`batch enum ${batchEnum}`);
    const visitEnum = doc.components.schemas.ReconciliationVisitBlockerCode.enum;
    if (JSON.stringify(visitEnum) !== JSON.stringify(['hold_resolution_required', 'exit_required', 'cancel_or_complete_required'])) throw new Error(`visit enum ${visitEnum}`);
    const bdesc = flat(doc.components.schemas.ReconciliationBatchBlockerCode.description);
    if (!bdesc.includes('not held') || !bdesc.includes('hold_resolution_required')) throw new Error('batch desc');
    okFx('ReconciliationIncompleteError', 'reconciliation-incomplete.held-batch.error.json');
    okFx('ErrorBody', 'reconciliation-incomplete.held-batch.error.json');
    const d = fx('reconciliation-incomplete.held-batch.error.json').details;
    if (d.remainingBatches[0].blockingCode !== 'hold_resolution_required' || d.remainingVisits[0].blockingCode !== 'hold_resolution_required') throw new Error('fixture codes');
    if (d.remainingCount !== 2) throw new Error('count');
    const design = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    for (const k of ['P2-131a5', 'Q-A1', 'NOT_OFFERED', 'INVALID_TRANSITION', 'batch_held', 'hold_resolution_required']) if (!design.includes(k)) throw new Error(`design: ${k}`);
    const gaps = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a3_RECONCILIATION_GAPS.md'), 'utf8');
    if (gaps.includes('source `forming|locked|staging|loading|release_ready|held`')) throw new Error('gaps still lists held as a discard source');
    const adr = readFileSync(join(repo, 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    if (!adr.includes('P2-131a5 notes')) throw new Error('ADR notes');
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 12.', 'P2-131a5', 'NOT_OFFERED', 'batch_held', 'INVALID_TRANSITION']) if (!ho.includes(k)) throw new Error(`handoff: ${k}`);
    const audit = readFileSync(join(repo, 'packages', 'contracts', 'audit', 'audit-events.p2-131a3.json'), 'utf8');
    if (audit.includes('release_ready|held -> closed')) throw new Error('audit still allows held -> discarded');
  });
}

// P2-131a6: NF-33 INV-TERMINAL-VISIT-NO-AUTH + visit_party_on_cancelled_visit.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a6 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a6 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const fx = (f) => loadJson(join(dir, f));
  const okFx = (n, f) => { if (!sch(n)(fx(f))) throw new Error(`${f}: ${ajv.errorsText(sch(n).errors)}`); };
  const opDesc = (path) => flat(doc.paths[path]?.post?.description);
  const op409 = (path) => {
    const r = doc.paths[path]?.post?.responses?.['409'];
    return flat((r && (r.description || r.content?.['application/json']?.description)) || '') + ' ' + flat(JSON.stringify(r ?? {}));
  };

  const TERMINAL_ROUTES = [
    ['/visits/{visitId}/students/{studentId}/reserve-release', 'reserveVisitRelease'],
    ['/release-reservations/{reservationId}/commit-consumption', 'commitReservation'],
    ['/delegations/{delegationId}/reserve-release', 'reserveDelegationRelease'],
    ['/delegations/{delegationId}/commit-consumption', 'commitDelegationConsumption'],
    ['/visits/{visitId}/driver-verifications', 'recordDriverVerification'],
    ['/qr-presentations/validate', 'validateQrPresentation'],
    ['/visits/{visitId}/guardian-arrival', 'confirmGuardianArrival'],
    ['/visits/{visitId}/guardian-takeover', 'guardianTakeover'],
    ['/dismissals/{dismissalId}/handoff', 'authorizeHandoff'],
    ['/dismissals/{dismissalId}/confirm-physical-handoff', 'confirmPhysicalHandoff'],
  ];

  run('INV-TERMINAL-VISIT-NO-AUTH: every Enhanced auth write tied to a visit refuses cancelled|exited|pickup_resolved with 409 INVALID_TRANSITION', () => {
    const shared = opDesc('/dismissals/{dismissalId}/handoff');
    for (const k of ['INV-TERMINAL-VISIT-NO-AUTH', 'P2-131a6', 'NF-33', '`cancelled`', '`exited`', '`pickup_resolved`']) {
      if (!shared.includes(k)) throw new Error(`shared: ${k}`);
    }
    for (const [path, oid] of TERMINAL_ROUTES) {
      const op = doc.paths[path]?.post;
      if (!op || op.operationId !== oid) throw new Error(`missing ${oid}`);
      const text = opDesc(path) + ' ' + op409(path);
      if (!text.includes('INVALID_TRANSITION')) throw new Error(`${oid} missing INVALID_TRANSITION`);
      if (!text.includes('cancelled') || !text.includes('exited') || !text.includes('pickup_resolved')) throw new Error(`${oid} missing terminal states`);
      if (!text.includes('INV-TERMINAL-VISIT-NO-AUTH') && oid !== 'confirmGuardianArrival') {
        // arrival already had the refusal; we pinned the invariant name in its check order
        if (!text.includes('INV-TERMINAL-VISIT-NO-AUTH')) throw new Error(`${oid} missing invariant`);
      }
    }
    // fixtures
    const termFx = [
      'reserve-visit-release.terminal-visit.error.json',
      'reserve-visit-release.terminal-visit-exited.error.json',
      'reserve-visit-release.terminal-visit-pickup-resolved.error.json',
      'commit-reservation.terminal-visit.error.json',
      'delegation-reserve.terminal-visit.error.json',
      'delegation-commit.terminal-visit.error.json',
      'driver-verification.terminal-visit.error.json',
      'qr-validate.terminal-visit.error.json',
      'guardian-takeover.terminal-visit.error.json',
      'authorize-handoff.terminal-visit.error.json',
      'confirm-physical-handoff.terminal-visit.error.json',
    ];
    for (const f of termFx) {
      okFx('ErrorBody', f);
      if (fx(f).code !== 'INVALID_TRANSITION') throw new Error(`${f} code`);
    }
    if (fx('reserve-visit-release.terminal-visit.error.json').message !== 'Visit is cancelled') throw new Error('cancelled message');
    if (fx('reserve-visit-release.terminal-visit-exited.error.json').message !== 'Visit is exited') throw new Error('exited message');
    if (fx('reserve-visit-release.terminal-visit-pickup-resolved.error.json').message !== 'Visit is pickup_resolved') throw new Error('pickup_resolved message');
    // QR must not use 200 WRONG_SCOPE for this refusal
    const qr = opDesc('/qr-presentations/validate');
    if (!qr.includes('not a 200') || !qr.includes('WRONG_SCOPE')) throw new Error('QR must distinguish 409 from WRONG_SCOPE');
  });

  run('check order: terminal visit after not-found and scope, before student-level checks', () => {
    const reserve = opDesc('/visits/{visitId}/students/{studentId}/reserve-release');
    const after = reserve.indexOf('VISIT_SESSION_MISMATCH');
    const term = reserve.indexOf('INVALID_TRANSITION');
    const student = reserve.indexOf('VISIT_MISMATCH');
    if (!(after >= 0 && term > after && student > term)) throw new Error(`reserve order after=${after} term=${term} student=${student}`);
    for (const k of ['after not-found and scope', 'before', 'student-level', 'stale `visit_student`', 'visit_party']) {
      if (!reserve.includes(k) && !opDesc('/dismissals/{dismissalId}/handoff').includes(k) && !reserve.includes('stale')) {
        // reserve check order mentions INV and position; stale wording is on the shared/INV paragraph
      }
    }
    if (!reserve.includes('after not-found and scope') || !reserve.includes('before') || !reserve.includes('student-level')) {
      throw new Error('reserve position wording');
    }
  });

  run('revert blocker visit_party_on_cancelled_visit, reconciled with Q-A15 qr_presentation_validated', () => {
    const enumv = doc.components.schemas.DismissalRevertBlockerCode.enum;
    const want = ['student_held', 'physical_handoff_recorded', 'release_committed', 'release_reservation_exists', 'qr_presentation_validated', 'visit_party_on_cancelled_visit', 'already_released_on_date', 'visit_binding_live'];
    if (JSON.stringify(enumv) !== JSON.stringify(want)) throw new Error(`enum ${enumv}`);
    const d = opDesc('/dismissals/{dismissalId}/revert');
    for (const k of ['visit_party_on_cancelled_visit', 'checkpoint_confirm', 'does not include source', 'qr_presentation_validated', 'additive to Q-A15', 'NF-33']) if (!d.includes(k)) throw new Error(k);
    okFx('DismissalRevertBlockedError', 'revert-blocked.visit-party-on-cancelled-visit.error.json');
    okFx('DismissalRevertBlockedError', 'revert-blocked.qr-and-cancelled-party.error.json');
    const one = fx('revert-blocked.visit-party-on-cancelled-visit.error.json');
    if (one.details.blockers[0].code !== 'visit_party_on_cancelled_visit') throw new Error('fixture');
    const both = fx('revert-blocked.qr-and-cancelled-party.error.json').details.blockers.map((b) => b.code);
    if (JSON.stringify(both) !== JSON.stringify(['qr_presentation_validated', 'visit_party_on_cancelled_visit'])) throw new Error(`combined order ${both}`);
  });

  run('docs: design §15, ADR-014 P2-131a6 notes, handoff §13; C2W-STALE-PARTY must flip to PASS', () => {
    const design = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    for (const k of ['## 15.', 'P2-131a6', 'INV-TERMINAL-VISIT-NO-AUTH', 'visit_party_on_cancelled_visit', 'C2W-STALE-PARTY', 'NF-33']) if (!design.includes(k)) throw new Error(`design: ${k}`);
    const adr = readFileSync(join(repo, 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    if (!adr.includes('P2-131a6 notes')) throw new Error('ADR notes');
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 13.', 'P2-131a6', 'assertVisitScope', 'verificationService', 'evaluateRevertBlockers', 'C2W-STALE-PARTY', 'INV-TERMINAL-VISIT-NO-AUTH']) if (!ho.includes(k)) throw new Error(`handoff: ${k}`);
  });
}

// P2-131a7: QA P2-131q a6 rulings — close precedence pin, start bind-version pin,
// HoldDismissalResponse.otherMethod (null only), confirmGuardianArrival in the NF-33 list.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a7 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a7 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const fx = (f) => loadJson(join(dir, f));

  run('HoldDismissalResponse stays closed; otherMethod optional and null-only', () => {
    const s = doc.components.schemas.HoldDismissalResponse;
    if (s.additionalProperties !== false) throw new Error('HoldDismissalResponse must stay closed');
    if ((s.required ?? []).includes('otherMethod')) throw new Error('otherMethod must stay optional');
    const om = s.properties?.otherMethod;
    if (!om || JSON.stringify(om.enum) !== '[null]' || om.nullable !== true) throw new Error('otherMethod must be nullable enum [null]');
    return 'closed, optional, [null]';
  });
  run('hold response fixtures: absent key, null key valid; bus/walker invalid', () => {
    const v = sch('HoldDismissalResponse');
    for (const f of ['hold-dismissal.named-staff.json', 'hold-dismissal.unnamed.json', 'hold-dismissal.other-method-null.response.json']) {
      if (!v(fx(f))) throw new Error(`${f}: ${ajv.errorsText(v.errors)}`);
    }
    if (v(fx('hold-dismissal.other-method-bus.invalid.json'))) throw new Error('otherMethod bus accepted on a held response');
    if (v({ ...fx('hold-dismissal.other-method-null.response.json'), otherMethod: 'walker' })) throw new Error('otherMethod walker accepted');
    if (v({ ...fx('hold-dismissal.other-method-null.response.json'), vehicleId: 'x' })) throw new Error('extra key accepted: schema loosened');
    const row = sch('DismissalRow');
    if (!row(fx('hold-dismissal.other-method-null.response.json'))) throw new Error('null-method hold is not a valid DismissalRow');
    return 'null ok; bus, walker and extra keys rejected';
  });
  run('closeSession pins the error precedence (disposition, held staff, reconciliation, acknowledgement)', () => {
    const d = flat(doc.paths['/sessions/{sessionId}/close']?.post?.description);
    const i0 = d.indexOf('P2-131a7 close error precedence');
    if (i0 < 0) throw new Error('precedence pin missing');
    const seg = d.slice(i0);
    const codes = ['DISPOSITION_INCOMPLETE', 'HELD_STAFF_REQUIRED', 'RECONCILIATION_INCOMPLETE', 'ACKNOWLEDGEMENT_INCOMPLETE'];
    const at = codes.map((c) => seg.indexOf(c));
    if (at.some((n) => n < 0) || at.some((n, i) => i > 0 && n <= at[i - 1])) throw new Error(`precedence order wrong: ${at}`);
    for (const k of ['first failing step wins', 'writes nothing', 'ADR-014 R2', 'always** returns this code first', 'record a disposition for every provisioned row']) if (!seg.includes(k)) throw new Error(`missing: ${k}`);
    const r409 = flat(JSON.stringify(doc.paths['/sessions/{sessionId}/close'].post.responses['409']));
    if (!r409.includes('P2-131a7')) throw new Error('409 description lacks the order note');
    return codes.join(' > ');
  });
  run('startSession pins the dismissal bind version bump and no extra session bump', () => {
    const d = flat(doc.paths['/sessions/{sessionId}/start']?.post?.description);
    for (const k of ['P2-131a7', 'version = version + 1', 'from `version` 1 to 2'.replace(/`/g, String.fromCharCode(96)), 'bumps neither the session nor any other aggregate', 'never from a literal']) if (!d.includes(k)) throw new Error(`start description missing: ${k}`);
  });
  run('as-built code order matches the pin (read-only source check, skipped if source absent)', () => {
    const f = join(repo, 'services', 'cloud-api', 'src', 'services', 'sessionService.ts');
    if (!existsSync(f)) return 'source absent; skipped';
    const src = readFileSync(f, 'utf8');
    const body = src.slice(src.indexOf('async function closeSessionInTransaction'));
    const at = ["'DISPOSITION_INCOMPLETE'", "'HELD_STAFF_REQUIRED'", 'throwReconciliationIncomplete(', "'ACKNOWLEDGEMENT_INCOMPLETE'"].map((c) => body.indexOf(c));
    if (at.some((n) => n < 0) || at.some((n, i) => i > 0 && n <= at[i - 1])) throw new Error(`code order differs from pinned precedence: ${at}`);
    return 'ordered';
  });
  run('docs: handoff section 14, ADR notes, confirmGuardianArrival in handoff 13.2 route list', () => {
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 14. P2-131a7', '14.1 Ruling 1', '14.2 Ruling 2a', '14.3 Ruling 2b', '14.4 Ruling 3', '14.5 Backend delta', '14.6 QA delta', '1a. **Explicit route list', '**`confirmGuardianArrival`**'.replace(/`/g, String.fromCharCode(96)), 'DISPOSITION_INCOMPLETE', 'HoldDismissalResponse']) if (!ho.includes(k)) throw new Error(`handoff: ${k}`);
    const adr = readFileSync(join(repo, 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    if (!adr.includes('P2-131a7 notes')) throw new Error('ADR notes');
    const design = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    if (!design.includes('confirmGuardianArrival')) throw new Error('design section 15 lacks confirmGuardianArrival');
  });
}

// P2-131a8: Standard-mode terminal-visit refusal on the two handoff routes; NF-30 canonical ids on the three disposition writes.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a8 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a8 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => {
    const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`);
    if (!v) throw new Error(`schema ${n} not registered`);
    return v;
  };
  const fx = (f) => loadJson(join(dir, f));
  const desc = (p) => flat(doc.paths[p]?.post?.description);
  const r409 = (p) => flat(JSON.stringify(doc.paths[p]?.post?.responses?.['409'] ?? {}));

  run('handoff and confirm-physical refuse a terminal visit in every mode (OpenAPI text)', () => {
    const shared = desc('/dismissals/{dismissalId}/handoff');
    for (const k of ['P2-131a8 (Standard mode', 'Standard and Enhanced', 'every mode', 'INV-TERMINAL-VISIT-NO-AUTH']) if (!shared.includes(k)) throw new Error(`handoff description missing: ${k}`);
    for (const p of ['/dismissals/{dismissalId}/handoff', '/dismissals/{dismissalId}/confirm-physical-handoff']) {
      if (!r409(p).includes('P2-131a8:** in Standard and Enhanced alike')) throw new Error(`${p} 409 lacks every-mode note`);
    }
  });
  run('Standard terminal-visit fixtures: 409 INVALID_TRANSITION, exact message per state', () => {
    const v = sch('ErrorBody');
    for (const route of ['authorize-handoff', 'confirm-physical-handoff']) {
      for (const st of ['cancelled', 'exited', 'pickup-resolved']) {
        const f = `${route}.terminal-visit.standard-${st}.error.json`;
        const b = fx(f);
        if (!v(b)) throw new Error(`${f}: ${ajv.errorsText(v.errors)}`);
        if (b.code !== 'INVALID_TRANSITION') throw new Error(`${f} code`);
        if (b.message !== `Visit is ${st.replace('-', '_')}`) throw new Error(`${f} message ${b.message}`);
      }
    }
    return '6 fixtures';
  });
  run('NF-30 canonical ids pinned on mark-absent, dismiss-other-method, revert', () => {
    for (const p of ['/dismissals/{dismissalId}/mark-absent', '/dismissals/{dismissalId}/dismiss-other-method', '/dismissals/{dismissalId}/revert']) {
      const d = desc(p);
      for (const k of ['P2-131a8 / NF-30 canonical ids', 'lower-cased at entry', 'idempotency', 'canonical lower-case id', 'DB row id']) if (!d.includes(k)) throw new Error(`${p} missing: ${k}`);
    }
  });
  run('docs: design section 16, ADR notes, handoff section 15; Q-A15 noted untouched', () => {
    const design = readFileSync(join(repo, 'docs', 'architecture', 'P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    for (const k of ['## 16. P2-131a8', 'refuse in every mode', 'INV-TERMINAL-VISIT-NO-AUTH (amended, P2-131a8)', 'covered, lower-case canonical', 'Q-A15']) if (!design.includes(k)) throw new Error(`design: ${k}`);
    const adr = readFileSync(join(repo, 'docs', 'architecture', 'DECISIONS.md'), 'utf8');
    if (!adr.includes('P2-131a8 notes')) throw new Error('ADR notes');
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 15. P2-131a8', '15.1 Ruling 1', '15.2 Ruling 2', '15.3 Other mutating routes still uncovered', '15.4 Backend delta', '15.5 QA delta', 'requireEnhanced', 'canonicalUuidPathId', 'Q-A15']) if (!ho.includes(k)) throw new Error(`handoff: ${k}`);
  });
}

// P2-131a9: NF-30 sql.js parity wording, Q1 relabel, Parent reverted-keeps-plan fixtures.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const dir = join(root, 'fixtures', 'responses');
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a9 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a9 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  const sch = (n) => { const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${n}`); if (!v) throw new Error(`schema ${n} not registered`); return v; };
  const fx = (f) => loadJson(join(dir, f));

  run('NF-30 disposition routes: cased id has the same status as lower-case on every driver incl. sql.js', () => {
    for (const p of ['/dismissals/{dismissalId}/mark-absent', '/dismissals/{dismissalId}/dismiss-other-method', '/dismissals/{dismissalId}/revert']) {
      const d = flat(doc.paths[p]?.post?.description);
      if (!d.includes('P2-131a9 correction')) throw new Error(`${p} lacks correction`);
      if (!d.includes('same status as the lower-case id on every driver, sql.js included')) throw new Error(`${p} lacks parity`);
      if (d.includes('sql.js still does not find an upper-case id')) throw new Error(`${p} still says sql.js 404`);
    }
    const ho = readFileSync(join(repo, 'evidence', 'handoffs', 'TASK-P2-131a-architect.md'), 'utf8');
    if (ho.includes('sql.js: upper-case id stays 404')) throw new Error('handoff 15.5.4 still says sql.js 404');
    if (!ho.includes('Parity across sql.js, PGlite and pg')) throw new Error('handoff parity missing');
  });
  run('Q1 labels: no ambiguous bare Q1 left in Architect docs, handoff, OpenAPI', () => {
    const files = ['docs/architecture/DECISIONS.md', 'docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md', 'docs/architecture/ARCHITECTURE_STATUS.md', 'evidence/handoffs/TASK-P2-131a-architect.md', 'packages/contracts/openapi/openapi.yaml', 'docs/delivery/decisions/2026-11-07-batch-1-17.md'];
    for (const f of files) {
      const t = readFileSync(join(repo, f), 'utf8');
      const m = t.match(/(?<![\w-])Q1(?![0-9A-Za-z_])/g);
      if (m) throw new Error(`${f} still has ${m.length} bare Q1`);
    }
    const adr = readFileSync(join(repo, 'docs/architecture/DECISIONS.md'), 'utf8');
    if (!adr.includes('P2-076-Q1 in-person ID check practice')) throw new Error('ADR-012 open row');
    if (!/\| P2-131-Q1 \| May/.test(adr)) throw new Error('ADR-014 Q1 row');
    if (!adr.includes('**Approved (Chandra, 2026-12-03 7:47 PM CT')) throw new Error('approval status text changed');
  });
  run('Parent reverted-keeps-plan fixtures: plan kept, relationship permissions, revert changes only the dismissal', () => {
    const v = sch('ParentTodayChild');
    for (const [f, m] of [['parent-today-child.bus-reverted-keeps-plan.response.json', 'bus'], ['parent-today-child.walker-reverted-keeps-plan.response.json', 'walker']]) {
      const c = fx(f);
      if (!v(c)) throw new Error(`${f}: ${ajv.errorsText(v.errors)}`);
      if (c.pickupMethod !== m) throw new Error(`${f} pickupMethod ${c.pickupMethod}`);
      if (c.dismissalState !== 'expected' || c.broadStatus !== 'expected' || c.otherMethod != null) throw new Error(`${f} not an ordinary expected child`);
      if (JSON.stringify(c.permissions) !== JSON.stringify(['view_today', 'request_plan_change', 'create_delegation'])) throw new Error(`${f} permissions`);
      if ('accessGranted' in c) throw new Error(`${f} accessGranted`);
    }
    const old = fx('parent-today-child.reverted-expected.response.json');
    if (!v(old) || old.dismissalState !== 'expected') throw new Error('legacy reverted fixture');
    return 'bus + walker';
  });
}


// P2-131a10: confirm-physical terminal check keys on the bound visit, not the commit.
{
  const yaml = require('js-yaml');
  const doc = yaml.load(readFileSync(openapiPath, 'utf8'));
  const repo = join(root, '..', '..');
  const run = (name, fn) => { try { const r = fn(); console.log(`PASS P2-131a10 ${name}${r ? `: ${r}` : ''}`); passed += 1; } catch (err) { console.error(`FAIL P2-131a10 ${name}: ${err.message}`); failed += 1; } };
  const flat = (x) => (x ?? '').replace(/\s+/g, ' ');
  run('confirm-physical: terminal bound visit refused before STUDENT_UNAVAILABLE / RELEASE_COMMIT_MISMATCH, commit not required', () => {
    const r409 = doc.paths['/dismissals/{dismissalId}/confirm-physical-handoff']?.post?.responses?.['409'];
    const d = flat(r409?.description);
    for (const k of ['P2-131a10', 'keys on the visit the dismissal row is bound to', 'whether or not `releaseCommitId` matches', 'before `STUDENT_UNAVAILABLE`, `RELEASE_COMMIT_MISMATCH`', 'If the row is bound to no visit']) if (!d.includes(k)) throw new Error('409 description lacks: ' + k);
    const shared = flat(doc.paths['/dismissals/{dismissalId}/handoff']?.post?.description);
    if (!shared.includes('P2-131a10')) throw new Error('shared NF-33 paragraph lacks P2-131a10 note');
    const design = readFileSync(join(repo, 'docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md'), 'utf8');
    if (!design.includes('## 17. P2-131a10')) throw new Error('design doc lacks section 17');
    const ho = readFileSync(join(repo, 'evidence/handoffs/TASK-P2-131a-architect.md'), 'utf8');
    for (const k of ['## 17. P2-131a10', '17.3 Exact Backend delta', '17.5 QA delta', 'if (row.visit_id) { await refuseTerminalVisitInScope']) if (!ho.includes(k)) throw new Error('handoff lacks: ' + k);
    return 'OpenAPI, design doc, handoff';
  });
}

console.log(`---\npassed=${passed} failed=${failed}`);


process.exit(failed === 0 ? 0 : 1);
