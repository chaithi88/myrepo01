/**
 * TASK-P2-098 gap pins. These describe the repo AS IT IS at the P2-098 base. When a display
 * app / display role / display endpoint lands, these fail on purpose: replace them with real
 * display tests (scoping, freshness, timeout clearing, minimal fields) at that point.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('P2-098 gap pins — PRD-006.4 is blocked on these', () => {
  it('apps/display has no application source (only README, package.json, tsconfig, test/)', () => {
    const entries = readdirSync(join(ROOT, 'apps/display')).filter((e) => e !== 'node_modules').sort();
    assert.deepEqual(entries, ['README.md', 'package.json', 'test', 'tsconfig.json']);
  });
  it('server Roles has no display role', () => {
    const roles = read('services/cloud-api/src/auth/roles.ts');
    const block = roles.slice(roles.indexOf('export const Roles = {'), roles.indexOf('} as const;'));
    assert.doesNotMatch(block, /display/i);
  });
  it('LIVE_SESSION_READ_ROLES (snapshot + SSE) contains only staff roles — a display would need a staff credential', () => {
    const roles = read('services/cloud-api/src/auth/roles.ts');
    const i = roles.indexOf('export const LIVE_SESSION_READ_ROLES');
    const block = roles.slice(i, roles.indexOf('];', i));
    assert.doesNotMatch(block, /display/i);
    for (const r of ['schoolAdmin', 'rccOperator', 'classroomStaff', 'pickupStaff', 'enhancedVerifier', 'exceptionOperator']) {
      assert.match(block, new RegExp(`Roles\\.${r}`));
    }
  });
  it('OpenAPI has no display path and no display_account role', () => {
    const spec = read('packages/contracts/openapi/openapi.yaml');
    const paths = spec.split("\n").filter((l) => /^  \/\S*:\s*$/.test(l));
    assert.ok(paths.length > 10, 'parsed paths');
    assert.deepEqual(paths.filter((l) => /display/i.test(l)), []);
    assert.doesNotMatch(spec, /display_account/);
  });
  it('access matrix: display_account read_limited_staging is specified-not-built', () => {
    const csv = read('docs/security/access-matrix.csv');
    const row = csv.split('\n').find((l) => l.startsWith('display_account,'));
    assert.equal(row?.trim(), 'display_account,read_limited_staging,assigned_display,yes,specified-not-built,no mutations / minimal PII');
  });
  it('seed has no display user', () => {
    const ids = read('services/cloud-api/src/db/ids.ts');
    assert.doesNotMatch(ids, /display/i);
  });
});
