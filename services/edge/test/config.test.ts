/**
 * Edge config Bearer resolution (TASK-P2-019d) — mint, never raw UUID.
 */
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { mintSyntheticToken } from '@rideguard/api-client';
import {
  loadEdgeConfig,
  looksLikeCompactJwt,
  resolveEdgeBearer,
  SIMULATED_SEED,
} from '../src/config.ts';

const saved: Record<string, string | undefined> = {};

function stashEnv(...keys: string[]): void {
  for (const k of keys) {
    saved[k] = process.env[k];
  }
}

function restoreEnv(): void {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const k of Object.keys(saved)) delete saved[k];
}

afterEach(() => {
  restoreEnv();
});

describe('loadEdgeConfig / resolveEdgeBearer (P2-019d)', () => {
  it('looksLikeCompactJwt accepts 3-segment JWT and rejects UUID', () => {
    const jwt = mintSyntheticToken(SIMULATED_SEED.userOakRcc);
    assert.equal(looksLikeCompactJwt(jwt), true);
    assert.equal(looksLikeCompactJwt(SIMULATED_SEED.userOakRcc), false);
    assert.equal(looksLikeCompactJwt(''), false);
    assert.equal(looksLikeCompactJwt('a.b'), false);
  });

  it('mints JWT when EDGE_BEARER_TOKEN unset', () => {
    stashEnv('EDGE_BEARER_TOKEN', 'EDGE_ACTOR_ID');
    delete process.env.EDGE_BEARER_TOKEN;
    delete process.env.EDGE_ACTOR_ID;
    const cfg = loadEdgeConfig({ dataDir: '/tmp/rg-edge-cfg-test' });
    assert.equal(cfg.actorId, SIMULATED_SEED.userOakRcc);
    assert.ok(looksLikeCompactJwt(cfg.bearerToken));
    assert.notEqual(cfg.bearerToken, SIMULATED_SEED.userOakRcc);
  });

  it('mints when EDGE_BEARER_TOKEN is raw UUID', () => {
    stashEnv('EDGE_BEARER_TOKEN', 'EDGE_ACTOR_ID');
    process.env.EDGE_BEARER_TOKEN = SIMULATED_SEED.userOakRcc;
    delete process.env.EDGE_ACTOR_ID;
    const cfg = loadEdgeConfig({ dataDir: '/tmp/rg-edge-cfg-test' });
    assert.ok(looksLikeCompactJwt(cfg.bearerToken));
    assert.notEqual(cfg.bearerToken, SIMULATED_SEED.userOakRcc);
  });

  it('uses pre-minted EDGE_BEARER_TOKEN JWT as-is', () => {
    stashEnv('EDGE_BEARER_TOKEN', 'EDGE_ACTOR_ID');
    const pre = mintSyntheticToken(SIMULATED_SEED.userOakRcc, { nowSec: 1_700_000_000 });
    process.env.EDGE_BEARER_TOKEN = pre;
    const cfg = loadEdgeConfig({ dataDir: '/tmp/rg-edge-cfg-test' });
    assert.equal(cfg.bearerToken, pre);
  });

  it('respects EDGE_ACTOR_ID for mint subject', () => {
    stashEnv('EDGE_BEARER_TOKEN', 'EDGE_ACTOR_ID');
    delete process.env.EDGE_BEARER_TOKEN;
    const other = '33333333-3333-4333-8333-333333333399';
    process.env.EDGE_ACTOR_ID = other;
    const cfg = loadEdgeConfig({ dataDir: '/tmp/rg-edge-cfg-test' });
    assert.equal(cfg.actorId, other);
    assert.ok(looksLikeCompactJwt(cfg.bearerToken));
    // payload sub should be other — decode middle segment
    const payload = JSON.parse(
      Buffer.from(cfg.bearerToken.split('.')[1]!, 'base64url').toString('utf8'),
    ) as { sub: string; syn: boolean };
    assert.equal(payload.sub, other);
    assert.equal(payload.syn, true);
  });

  it('resolveEdgeBearer never returns raw UUID', () => {
    const minted = resolveEdgeBearer(SIMULATED_SEED.userOakRcc, SIMULATED_SEED.userOakRcc);
    assert.ok(looksLikeCompactJwt(minted));
    const empty = resolveEdgeBearer(SIMULATED_SEED.userOakRcc, '');
    assert.ok(looksLikeCompactJwt(empty));
  });
});
