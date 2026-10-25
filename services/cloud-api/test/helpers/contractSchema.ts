/**
 * TASK-P2-094 — validate a response body against a packages/contracts OpenAPI component schema
 * (same ajv 2020 + ajv-formats + nullable → anyOf null setup as packages/contracts/scripts/validate-schemas.mjs).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const contractsDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'packages', 'contracts');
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

/** Returns null when valid, else the ajv errors as JSON. */
export function contractErrors(schemaName: string, body: unknown): string | null {
  const v = ajv.getSchema(`rideguard-openapi#/components/schemas/${schemaName}`);
  if (!v) throw new Error(`schema ${schemaName} not found`);
  return v(body) ? null : JSON.stringify(v.errors);
}
