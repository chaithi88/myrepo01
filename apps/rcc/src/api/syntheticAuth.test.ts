import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SYNTHETIC_AUD,
  INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
  looksLikeJwt,
  mintSyntheticTokenWeb,
  resolveSyntheticBearerToken,
} from './syntheticAuth.js';

function decodePayload(jwt: string): Record<string, unknown> {
  const [, payload] = jwt.split('.');
  const b64 = payload!.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  return JSON.parse(atob(b64 + pad)) as Record<string, unknown>;
}

describe('syntheticAuth (LOCAL DEMO ONLY)', () => {
  it('mints compact HS256 JWT with P2-018 claim shape', async () => {
    const token = await mintSyntheticTokenWeb('actor-1', { nowSec: 1_700_000_000 });
    expect(looksLikeJwt(token)).toBe(true);
    expect(token.split('.')).toHaveLength(3);

    const claims = decodePayload(token);
    expect(claims.sub).toBe('actor-1');
    expect(claims.aud).toBe(DEFAULT_SYNTHETIC_AUD);
    expect(claims.syn).toBe(true);
    expect(claims.iat).toBe(1_700_000_000);
    expect(claims.exp).toBe(1_700_000_000 + 86_400);

    const [headerB64] = token.split('.');
    const hb64 = headerB64!.replace(/-/g, '+').replace(/_/g, '/');
    const hpad = hb64.length % 4 === 0 ? '' : '='.repeat(4 - (hb64.length % 4));
    const header = JSON.parse(atob(hb64 + hpad)) as { alg: string; typ: string };
    expect(header.alg).toBe('HS256');
    expect(header.typ).toBe('JWT');
  });

  it('uses documented insecure default secret unless overridden', async () => {
    const a = await mintSyntheticTokenWeb('actor-1', {
      nowSec: 1_700_000_000,
      secret: INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
    });
    const b = await mintSyntheticTokenWeb('actor-1', { nowSec: 1_700_000_000 });
    expect(a).toBe(b);

    const other = await mintSyntheticTokenWeb('actor-1', {
      nowSec: 1_700_000_000,
      secret: 'different-local-secret',
    });
    expect(other).not.toBe(a);
  });

  it('resolveSyntheticBearerToken prefers pre-minted JWT', async () => {
    const minted = await mintSyntheticTokenWeb('actor-1');
    const resolved = await resolveSyntheticBearerToken({
      actorId: 'ignored',
      preMintedToken: minted,
    });
    expect(resolved).toBe(minted);
  });

  it('resolveSyntheticBearerToken rejects raw actor id as pre-minted', async () => {
    await expect(
      resolveSyntheticBearerToken({
        actorId: 'actor-1',
        preMintedToken: 'actor-1',
      }),
    ).rejects.toThrow(/compact HS256 JWT/);
  });

  it('looksLikeJwt requires three non-empty segments', () => {
    expect(looksLikeJwt('a.b.c')).toBe(true);
    expect(looksLikeJwt('actor-1')).toBe(false);
    expect(looksLikeJwt('a.b')).toBe(false);
  });
});
