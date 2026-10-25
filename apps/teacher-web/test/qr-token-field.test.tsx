/**
 * TASK-P2-093c defect (P2-035 flake triage product note): EnhancedVerifierPanel remounted on
 * visitId resolution and `useState(qrPrefill)` silently replaced the operator-typed QR token with
 * the Oak seed token. Fix: page-owned token (lib/qrTokenField.ts), no seed prefill in product,
 * dev-only explicit "Fill demo token" button (lib/demoHelpers.ts).
 */
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EnhancedVerifierPanel } from '../src/components/EnhancedVerifierPanel';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import { demoHelpersEnabled, devDemoQrToken } from '../src/lib/demoHelpers';
import {
  EMPTY_QR_TOKEN_FIELD,
  reconcileQrTokenField,
  typeQrToken,
  type QrTokenFieldState,
} from '../src/lib/qrTokenField';
import type { ActorSession } from '../src/lib/types';
import { SEED_QR_OPAQUE_TOKEN_JORDAN } from './fixtures/seedQr';

const OAK = SYNTHETIC_IDS.schoolOak;
const PINE = SYNTHETIC_IDS.schoolPine;
const VISIT = SYNTHETIC_IDS.visitOakEnhanced;
const MINTED = 'pres_operator_typed_synthetic_0001';
const SRC = join(__dirname, '..', 'src');

const actor: ActorSession = {
  actorId: SYNTHETIC_IDS.userOakVerifier,
  schoolId: OAK,
  displayName: 'Oak verifier (synthetic)',
  roles: ['enhanced_verifier', 'pickup_staff'],
  schoolLabel: 'Oak',
  // Render-only placeholder (authFromSession requires one); no request is ever made in these tests.
  accessToken: 'render-only.placeholder.jwt',
};

/** A fresh mount each call — exactly what the `key` remount does. */
function mountPanel(f: QrTokenFieldState, visitId: string, demoToken = ''): string {
  return renderToStaticMarkup(
    createElement(EnhancedVerifierPanel, {
      key: `${f.schoolId ?? 'none'}:${visitId}`,
      actor,
      sessionId: SYNTHETIC_IDS.sessionOakEnhanced,
      visitId,
      token: f.token,
      onTokenChange: () => {},
      demoToken,
      studentIds: [],
      mode: 'ENHANCED_SECURITY',
      online: true,
      connection: 'online',
    }),
  );
}
const inputValue = (html: string) => /<input[^>]*id="qr-token"[^>]*value="([^"]*)"/.exec(html)?.[1] ?? null;

const env = process.env as Record<string, string | undefined>;
const saved = { NODE_ENV: env.NODE_ENV, FLAG: env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS, TOK: env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN };
afterEach(() => {
  env.NODE_ENV = saved.NODE_ENV;
  if (saved.FLAG === undefined) delete env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS;
  else env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS = saved.FLAG;
  if (saved.TOK === undefined) delete env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN;
  else env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN = saved.TOK;
});

describe('P2-093c typed QR token survives board load / reload / remount', () => {
  it('reproduces the P2-035 race: typed before the board lands, board resolves the visit → token kept', () => {
    let f = reconcileQrTokenField(EMPTY_QR_TOKEN_FIELD, { schoolId: OAK, visitId: '' });
    f = typeQrToken(f, MINTED); // operator types while "No Enhanced visit" is shown
    assert.equal(inputValue(mountPanel(f, '')), MINTED);
    f = reconcileQrTokenField(f, { schoolId: OAK, visitId: VISIT }); // board lands → panel remounts
    const html = mountPanel(f, VISIT);
    assert.equal(inputValue(html), MINTED);
    assert.doesNotMatch(html, new RegExp(SEED_QR_OPAQUE_TOKEN_JORDAN));
  });
  it('re-snapshot / reload of the same visit keeps the token (same object, no re-render loop)', () => {
    let f = reconcileQrTokenField(EMPTY_QR_TOKEN_FIELD, { schoolId: OAK, visitId: VISIT });
    f = typeQrToken(f, MINTED);
    const again = reconcileQrTokenField(f, { schoolId: OAK, visitId: VISIT });
    assert.equal(again, f);
    for (let i = 0; i < 3; i++) assert.equal(inputValue(mountPanel(again, VISIT)), MINTED);
  });
  it('transient empty board (X → "" → X) keeps the token', () => {
    let f = typeQrToken(reconcileQrTokenField(EMPTY_QR_TOKEN_FIELD, { schoolId: OAK, visitId: VISIT }), MINTED);
    f = reconcileQrTokenField(f, { schoolId: OAK, visitId: '' });
    f = reconcileQrTokenField(f, { schoolId: OAK, visitId: VISIT });
    assert.equal(f.token, MINTED);
  });
  it('changing the visit clears the token', () => {
    let f = typeQrToken(reconcileQrTokenField(EMPTY_QR_TOKEN_FIELD, { schoolId: OAK, visitId: VISIT }), MINTED);
    f = reconcileQrTokenField(f, { schoolId: OAK, visitId: 'oak-other-visit' });
    assert.equal(f.token, '');
    assert.equal(f.boundVisitId, 'oak-other-visit');
    assert.equal(inputValue(mountPanel(f, 'oak-other-visit')), '');
  });
  it('changing the school clears the token', () => {
    let f = typeQrToken(reconcileQrTokenField(EMPTY_QR_TOKEN_FIELD, { schoolId: OAK, visitId: VISIT }), MINTED);
    f = reconcileQrTokenField(f, { schoolId: PINE, visitId: '' });
    assert.equal(f.token, '');
    assert.equal(f.schoolId, PINE);
  });
  it('a fresh field is empty — never a seed token', () => {
    const f = reconcileQrTokenField(EMPTY_QR_TOKEN_FIELD, { schoolId: OAK, visitId: VISIT });
    assert.equal(f.token, '');
    const html = mountPanel(f, VISIT);
    assert.equal(inputValue(html), '');
    assert.doesNotMatch(html, /synth-qr-opaque/);
  });
});

describe('P2-093c demo helpers are dev-only and explicit', () => {
  it('off without the flag (test / production / development-without-flag)', () => {
    delete env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS;
    env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN = SEED_QR_OPAQUE_TOKEN_JORDAN;
    for (const mode of [undefined, 'test', 'production', 'development']) {
      env.NODE_ENV = mode;
      assert.equal(demoHelpersEnabled(), false, `NODE_ENV=${mode}`);
      assert.equal(devDemoQrToken(OAK), '', `NODE_ENV=${mode}`);
    }
  });
  it('off in production even with the flag', () => {
    env.NODE_ENV = 'production';
    env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS = '1';
    env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN = SEED_QR_OPAQUE_TOKEN_JORDAN;
    assert.equal(demoHelpersEnabled(), false);
    assert.equal(devDemoQrToken(OAK), '');
  });
  it('on only with NODE_ENV=development AND NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1, Oak only', () => {
    env.NODE_ENV = 'development';
    env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS = '1';
    assert.equal(demoHelpersEnabled(), true);
    delete env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN;
    assert.equal(devDemoQrToken(OAK), ''); // no token configured → no button
    env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN = SEED_QR_OPAQUE_TOKEN_JORDAN;
    assert.equal(devDemoQrToken(OAK), SEED_QR_OPAQUE_TOKEN_JORDAN);
    assert.equal(devDemoQrToken(PINE), '');
  });
  it('no "Fill demo token" button without a demo token; visible button (not a prefill) with one', () => {
    const f = reconcileQrTokenField(EMPTY_QR_TOKEN_FIELD, { schoolId: OAK, visitId: VISIT });
    assert.doesNotMatch(mountPanel(f, VISIT), /fill-demo-token|Fill demo token/);
    const dev = mountPanel(f, VISIT, SEED_QR_OPAQUE_TOKEN_JORDAN);
    assert.match(dev, /data-testid="fill-demo-token"/);
    assert.equal(inputValue(dev), ''); // still not prefilled — operator must click
  });
  it('page gates the Jordan banner and the button on the dev helpers (source)', () => {
    const page = readFileSync(join(SRC, 'app/pickup/page.tsx'), 'utf8');
    assert.match(page, /const demo = demoHelpersEnabled\(\) \? enhancedDemoDefaultsForSchool\(actorSchoolId\) : null;/);
    assert.match(page, /if \(!demo\) return null;[^\n]*\n[\s\S]*data-shared-outcome="jordan-enhanced"/);
    assert.match(page, /demoToken=\{devDemoQrToken\(actorSchoolId\)\}/);
    assert.match(page, /token=\{qrField\.token\}/);
    assert.doesNotMatch(page, /qrPrefill/);
  });
  it('panel owns no token state and has no prefill prop (source)', () => {
    const panel = readFileSync(join(SRC, 'components/EnhancedVerifierPanel.tsx'), 'utf8');
    assert.doesNotMatch(panel, /qrPrefill/);
    assert.doesNotMatch(panel, /useState<string>\(/);
    assert.doesNotMatch(panel, /setToken\(/);
  });
  it('seed token string appears in no teacher-web source file', () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(n) && readFileSync(p, 'utf8').includes(SEED_QR_OPAQUE_TOKEN_JORDAN)) hits.push(p.slice(SRC.length + 1));
      }
    };
    walk(SRC);
    assert.deepEqual(hits, []);
  });
});
