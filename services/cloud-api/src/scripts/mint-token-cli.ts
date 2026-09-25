#!/usr/bin/env node
/**
 * Mint a signed synthetic Bearer token for local demos (TASK-P2-018 / SEC-003).
 *
 * Usage:
 *   npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>
 *   npm run mint-token -w @rideguard/cloud-api -- --sub <id> --ttl 3600 --aud rideguard-local
 *
 * INSECURE default HMAC secret used when SYNTHETIC_AUTH_HMAC_SECRET unset — local only.
 */
import {
  DEFAULT_SYNTHETIC_AUD,
  getSyntheticAudience,
  getSyntheticHmacSecret,
  getSyntheticTtlSec,
  INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
  mintSyntheticToken,
} from '../auth/syntheticToken.js';
import { IDS } from '../db/ids.js';

function usage(): never {
  console.error(`Mint signed synthetic auth token (LOCAL DEMO ONLY — not OIDC).

Usage:
  npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id> [--ttl SEC] [--aud AUD]

Env:
  SYNTHETIC_AUTH_HMAC_SECRET  (default: documented insecure local secret)
  SYNTHETIC_AUTH_AUD          (default: ${DEFAULT_SYNTHETIC_AUD})
  SYNTHETIC_AUTH_TTL_SEC      (default: 86400)

Seed user ids (examples):
  Oak RCC:       ${IDS.userOakRcc}
  Oak guardian:  ${IDS.userOakGuardianAvery}
`);
  process.exit(2);
}

const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help') || args.length === 0) usage();

let sub = '';
let ttl: number | undefined;
let aud: string | undefined;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--sub' || a === '-s') {
    sub = args[++i] ?? '';
  } else if (a === '--ttl') {
    ttl = Number(args[++i]);
  } else if (a === '--aud') {
    aud = args[++i];
  } else if (!a.startsWith('-') && !sub) {
    sub = a;
  } else {
    console.error('Unknown arg:', a);
    usage();
  }
}
if (!sub) usage();

const secret = getSyntheticHmacSecret();
const usingDefault = secret === INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET;
const token = mintSyntheticToken(sub, { ttlSec: ttl, aud });

console.log(JSON.stringify({
  label: 'signed-synthetic LOCAL DEMO ONLY — not production IdP (ADR-006 proposed)',
  authModeDefault: 'signed-synthetic',
  sub,
  aud: aud ?? getSyntheticAudience(),
  ttlSec: ttl ?? getSyntheticTtlSec(),
  usingInsecureDefaultSecret: usingDefault,
  authorization: `Bearer ${token}`,
  token,
}, null, 2));
