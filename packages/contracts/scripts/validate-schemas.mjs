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

console.log(`---\npassed=${passed} failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);
