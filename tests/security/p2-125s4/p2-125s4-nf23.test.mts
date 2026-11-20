/** P2-125s4 (RG Security, Fri 2026-11-20 CT) NF-23 concurrent presentation mints/renewals. Contract (openapi mint/renew):
 * "invalidates prior opaques" / "prior opaque cannot validate" => at most ONE live presentation per grant, unique key_version,
 * and only the opaque of the live row can validate. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, ROOT, IDS, J, OAK, REC, note, openCtx, closeCtx, ctx, db, cm, check, finding, setMode, count, newGuardian, no5xx, H, SEED_SCHOOL_DATE } from '../p2-125s2/r2-lib.mts';
const { claimsRateLimiter } = await import(`${ROOT}/src/util/claimsRateLimit.ts`);
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
async function mkGrant() {
  const g = await newGuardian(); const del = randomUUID(); const tok = `claim_${randomUUID().replace(/-/g, '')}`;
  await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version)
    VALUES (?,?,?,?,'P2125s4','x',?,?,?,?,1,'active',1)`, [del, IDS.tenant, OAK, J, SEED_SCHOOL_DATE, iso(-3600_000), iso(86400_000), g]);
  await db().run(`INSERT INTO delegation_claim (id,tenant_id,school_id,delegation_id,token_hash,expires_at,access_approved_at) VALUES (?,?,?,?,?,?,?)`, [randomUUID(), IDS.tenant, OAK, del, H(tok), iso(86400_000), iso(-1000)]);
  return { g, del, tok };
}
const pub = (url: string, payload: object, ip: string) => ctx.app.inject({ method: 'POST', url, payload, remoteAddress: ip });
const mint = (t: string, ip: string) => pub(`/v1/claims/${encodeURIComponent(t)}/presentations`, {}, ip);
const renew = (t: string, ip: string, prior?: string) => pub(`/v1/claims/${encodeURIComponent(t)}/presentations/renew`, prior ? { priorOpaqueToken: prior } : {}, ip);
const opaque = (r: any): string | null => { try { const s = JSON.stringify(r.json()); const m = s.match(/"opaqueToken":"([^"]+)"/); return m ? m[1] : null; } catch { return null; } };

describe(`P2-125s4 NF-23 [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM = '1000'; process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '1000'; await openCtx(); await setMode('ENHANCED_SECURITY'); claimsRateLimiter.reset(); });
  after(async () => { delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM; delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP; await closeCtx('s4-nf23'); });

  it('NF23 concurrent mint (and mint+renew) rounds: one live presentation, unique key_version, only the live opaque maps to a live row', async () => {
    const R = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? 24 : 6)); const P = 12;
    const lives: number[] = []; const dupRounds: number[] = []; const liveTokRounds: number[] = []; const bad: string[] = []; const codes: Record<string, number> = {};
    for (let k = 0; k < R; k++) {
      claimsRateLimiter.reset(); const y = await mkGrant(); const mixed = k % 2 === 1;
      let prior: string | null = null; if (mixed) { const m0 = await mint(y.tok, '198.51.100.1'); prior = opaque(m0); }
      const rs = await Promise.all(Array.from({ length: P }, (_, i) => (mixed && i % 2 ? renew(y.tok, `198.51.100.${10 + i}`, prior ?? undefined) : mint(y.tok, `198.51.100.${10 + i}`))));
      no5xx(rs, `NF23#${k}`); rs.forEach((r) => (codes[cm(r)] = (codes[cm(r)] ?? 0) + 1)); if (rs.some((r) => r.statusCode >= 500)) bad.push(`#${k} 5xx`);
      const now = new Date().toISOString();
      const live = await count(`SELECT COUNT(*) AS c FROM qr_presentation WHERE delegation_id=? AND expires_at > ?`, [y.del, now]); lives.push(live);
      dupRounds.push((await db().all(`SELECT key_version AS k, COUNT(*) AS c FROM qr_presentation WHERE delegation_id=? GROUP BY key_version HAVING COUNT(*) > 1`, [y.del])).length);
      const toks = rs.map(opaque).filter(Boolean) as string[]; let liveToks = 0;
      for (const t of toks) liveToks += await count(`SELECT COUNT(*) AS c FROM qr_presentation WHERE delegation_id=? AND nonce_hash=? AND expires_at > ?`, [y.del, H(t), now]);
      liveTokRounds.push(liveToks);
      if (prior) { const p = await count(`SELECT COUNT(*) AS c FROM qr_presentation WHERE delegation_id=? AND nonce_hash=? AND expires_at > ?`, [y.del, H(prior), now]); if (p) bad.push(`#${k} prior opaque still live after concurrent renew/mint`); }
    }
    note(`NF23 rounds=${R}x${P} live=${lives.join(',')} dupKeyVersionRounds=${dupRounds.filter((d) => d > 0).length} liveReturnedTokens=${liveTokRounds.join(',')} codes=${JSON.stringify(codes)}`);
    Object.assign((REC['NF23'] ??= { steps: [] }), { lives, dupRounds, liveTokRounds, codes });
    check('NF23', `no 5xx, prior opaque never live after rotation (${bad.length})`, bad.length === 0, bad.slice(0, 5).join('; '));
    finding('NF23', `${R} rounds x ${P} concurrent: exactly one live presentation per round (live: ${lives.join(',')})`, lives.every((l) => l === 1), lives.join(','));
    finding('NF23-KV', `unique key_version (dup rounds ${dupRounds.filter((d) => d > 0).length}/${R})`, dupRounds.every((d) => d === 0));
    finding('NF23-TOK', `at most one returned opaque maps to a live row (per round: ${liveTokRounds.join(',')})`, liveTokRounds.every((n) => n <= 1));
  });
});
