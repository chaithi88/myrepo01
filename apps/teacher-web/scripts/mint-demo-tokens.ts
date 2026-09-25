/**
 * LOCAL DEMO ONLY — print signed synthetic JWTs for fixture actors.
 * Must match cloud-api SYNTHETIC_AUTH_* env (defaults align with P2-018 insecure local secret).
 *
 * Usage: npm run mint-demo-tokens -w @rideguard/teacher-web
 * Prefer: npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>
 */
import { SYNTHETIC_ACTORS, SYNTHETIC_IDS } from '../src/lib/actors';
import { mintDemoToken, INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET } from '../src/lib/mintDemoToken';

async function main() {
  console.log('LOCAL DEMO ONLY — signed synthetic tokens');
  console.log('Secret default prefix:', INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET.slice(0, 24) + '…');
  console.log('(override with SYNTHETIC_AUTH_HMAC_SECRET to match cloud-api)\n');
  for (const a of SYNTHETIC_ACTORS) {
    const token = await mintDemoToken(a.id);
    console.log(`${a.label}`);
    console.log(`  sub: ${a.id}`);
    console.log(`  school: ${a.schoolId}`);
    console.log(`  token: ${token.slice(0, 48)}… (${token.split('.').length} segments)\n`);
  }
  // Also mint RCC for seed scripts
  const rcc = await mintDemoToken(SYNTHETIC_IDS.userOakRcc);
  console.log('Oak RCC (seed):', rcc.slice(0, 48) + '…');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
