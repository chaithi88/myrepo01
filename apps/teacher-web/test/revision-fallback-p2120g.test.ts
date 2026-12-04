/**
 * TASK-P2-120g-teacher (Security P2-120f C4/C6, Architect P2-120g §4 client guidance):
 * teacher-owned request code must never GUESS authorizationRevision (`?? 1`, `|| 1`) and
 * never send `null` (422 VALIDATION). Omit when unknown; send the observed value as-is.
 * Scope: teacher-web product source + its live request suites, teacher-mobile, display.
 * Display-only fallbacks (`?? '—'`) are not request values and are allowed.
 * P2-131t: the former documented exception (guardian live fixture literal 1) is gone — Backend
 * AR P2-123k-a (6de37649) accepts omission, so the fixture omits the field; checked below.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const APP = join(__dirname, '..');
const APPS = join(APP, '..');

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

const FILES = [
  ...walk(join(APP, 'src')),
  join(APP, 'test', 'integration-live.test.ts'),
  join(APP, 'test', 'integration-guardian-pickup.test.ts'),
  ...walk(join(APPS, 'teacher-mobile')),
  ...walk(join(APPS, 'display')),
];

const GUESS = /authorizationRevision[^\n;,]{0,80}?(\?\?|\|\|)\s*(\d|null)/;
const NULL_SENT = /authorizationRevision\s*:\s*null\b/;

describe('P2-120g C4/C6: no guessed or null authorizationRevision in teacher-owned requests', () => {
  it('scans a non-empty file set (guard against a vacuous pass)', () => {
    assert.ok(FILES.some((f) => f.endsWith('EnhancedVerifierPanel.tsx')));
    assert.ok(FILES.some((f) => f.endsWith('driverVerification.ts')));
  });
  for (const f of FILES) {
    it(`${relative(APPS, f)}: no \`?? <n>\` / \`|| <n>\` / null revision`, () => {
      const lines = readFileSync(f, 'utf8').split('\n');
      const bad = lines
        .map((l, i) => ({ l, n: i + 1 }))
        .filter(({ l }) => !/^\s*(\/\/|\*)/.test(l) && (GUESS.test(l) || NULL_SENT.test(l)));
      assert.deepEqual(bad.map((b) => `${b.n}: ${b.l.trim()}`), []);
    });
  }
  it('P2-131t: guardian live fixture omits authorizationRevision (no literal, no exception left)', () => {
    const g = readFileSync(join(APP, 'test', 'integration-guardian-pickup.test.ts'), 'utf8');
    const code = g.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    assert.doesNotMatch(code, /authorizationRevision\s*:/);
    assert.match(g, /authorizationRevision omitted per Security P2-120f/);
    assert.match(code, /recordDriverVerification\(/);
  });
});
