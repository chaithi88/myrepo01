# @rideguard/api-client

Shared **local-demo** helpers for RideGuard frontends.

## Signed synthetic auth (TASK-P2-019 / P2-018 / SEC-003)

cloud-api default `AUTH_MODE=signed-synthetic` rejects raw `Authorization: Bearer <app_user.id>` (`UNSIGNED_TOKEN_REJECTED`).

**Mint via CLI (preferred for curl / one-off):**

```bash
npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>
# Example Avery Quinn (Oakridge guardian seed):
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333306
```

**Mint via helper (parent-web / delegate-web demos):**

```ts
import { mintSyntheticToken, resolveLocalSyntheticBearer } from '@rideguard/api-client';

const token = mintSyntheticToken(appUserId); // labeled synthetic HS256 JWT
// or prefer env NEXT_PUBLIC_SYNTHETIC_BEARER when set:
const bearer = resolveLocalSyntheticBearer(appUserId);
```

Defaults match cloud-api (`SYNTHETIC_AUTH_HMAC_SECRET` insecure local default, `aud=rideguard-local`, TTL 86400). **Not OIDC. Not for networked/pilot.** Do not set `AUTH_MODE=legacy-user-id` except emergency local debug.

## Status

Scaffold package activated for P2-019 mint helper only — not a full HTTP SDK.
