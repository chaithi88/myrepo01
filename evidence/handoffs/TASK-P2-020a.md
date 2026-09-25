# Engineering handoff

Task ID and requirement IDs: **TASK-P2-020a** (Stream A Backend) — Parent pickup-plan + delegation status/expiry APIs for integrated Parent demo
Author and reviewer: RG Backend (implementer); reviewers: RG Parent (P2-020 UI), RG Coordinator, RG Architect (additive OpenAPI only)
Repository branch and commit: `task/P2-020a-backend-parent-apis` — implementation `0cc9149d18aeb740a9f0a8f8ee8ce0bf6bc36535`; branch tip `2cd1e3762119f3743a1c5e177359d6f6538cf7d5`; parent main tip `7a5b3e2b14792c15099427d0f3c5aaaa93eba579`
Worktree: `/workspace/rideguard-wt-backend-p2020a` (local only; no remotes/push)
Specification and contract revisions read: `services/cloud-api/README.md` parent sections; `guardianService.ts` / `delegationService.ts` / `claimPresentationService.ts`; `routes/register.ts`; seed/ids; tests P2-002/004/010/015; OpenAPI parent/delegation paths; `docs/design/screens/parent-pickup-plan-change.md`; domain `authorization.ts` states

## What is implemented

### 1. Pickup-plan read + change-request (new additive `/v1`)
| Method | Path | Roles |
|--------|------|-------|
| GET | `/v1/pickup-plans` | `guardian` |
| GET | `/v1/pickup-plans/:studentId` | `guardian` |
| GET | `/v1/pickup-plans/:studentId/change-requests` | `guardian` |
| POST | `/v1/pickup-plans/:studentId/change-requests` | `guardian` + `request_plan_change` |
| POST | `/v1/pickup-plan-change-requests/:id/decide` | `school_admin` |

**Demo policy (documented in README):**
- **Demo-safe apply:** `car` \| `walker` + within cutoff (`PICKUP_PLAN_CUTOFF_HHMM`, default `13:30` school TZ) → disposition `applied` (mutates `pickup_plan`).
- **School review:** `bus` **or** past cutoff → `pending_school_review` (does **not** silently mutate live plan). Admin decide approve applies method.
- Relationship-gated, school-scoped; Casey (no `request_plan_change`) → 403; cross-school / unlinked → deny.

Schema: `pickup_plan_change_request` (+ migration `0008_p2_020a_pickup_plan_change.sql`).

### 2. Parent-side delegation (verified + gaps filled)
Existing create / list / get / revoke **kept**. Additive:
- **`parentStatus`** chip on DTOs (domain `state` remains protocol-authoritative).
- **Create** mints one-time plaintext `claimToken` (+ `claimExpiresAt` = window end); hash-only in `delegation_claim`.
- **Server-enforced lazy expiry:** if `active` and backend clock past `window_end` → transition `expired` on list/get/claim/validate/reserve/commit paths; then **fail closed** (claim outcome `expired`; mint `presentation: null`; reserve/commit 409).

### Parent status mapping
| Domain `state` | `parentStatus` |
|----------------|----------------|
| `proposed`, `pending_guardian_approval`, `pending_school_approval` | `pending` |
| `active`, `consumed` | `completed` |
| `revoked` | `revoked` |
| `expired` | `expired` |
| other | `failed` |

Use `state` to distinguish `active` vs `consumed`; `parentStatus` is the Parent chip vocabulary requested by P2-020.

### 3. Integrated seed demo path (reuse Avery + Jordan + Enhanced)
Same student/school/session/authorization — relative TTLs (never fixed Sep-17 rot):

| Key | Value |
|-----|-------|
| schoolOak | `22222222-2222-4222-8222-222222222201` |
| userOakGuardianAvery | `33333333-3333-4333-8333-333333333306` |
| studentJordan | `44444444-4444-4444-8444-444444444404` |
| sessionOakEnhanced | `bbbb2222-2222-4222-8222-222222222201` |
| visitOakEnhanced | `bbbb2222-2222-4222-8222-222222222211` |
| dismissalJordanEnhanced | `bbbb2222-2222-4222-8222-222222222221` |
| delegationJordanActive | `cccc3333-3333-4333-8333-333333333301` |
| claimTokenJordanLive | `synth-claim-jordan` |
| qrOpaqueTokenJordan | `synth-qr-opaque-jordan-2026-09-17` |

Flow: Parent Today / create delegation (or seed claim) → delegate-web `/d/{claimToken}` → approve-access → mint → Teacher validate → reserve → commit-consumption → physical handoff (P2-015) → Parent + RCC same Jordan outcome.

```bash
# AUTH_MODE=signed-synthetic (default)
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333306
curl -s -H "Authorization: Bearer <token>" \
  -H "X-School-Id: 22222222-2222-4222-8222-222222222201" \
  "http://127.0.0.1:4000/v1/parent/today"
curl -s "http://127.0.0.1:4000/v1/claims/synth-claim-jordan"
```

### 4. Tests
- New: `services/cloud-api/test/parent-apis-p2-020a.test.ts` (15) — pickup-plan gates/change-request; delegation create/list/revoke; expired+revoked fail-closed; integrated smoke.
- Updated: P2-004 / P2-014 fixtures to **relative windows** (fixed Sep-17 inserts were being correctly lazy-expired).
- Authz-first on create (relationship before window validation) so isolation denials stay 403.

### 5. OpenAPI
Additive `/pickup-plans*` + `/pickup-plan-change-requests/{id}/decide`; Delegation schema gains `parentStatus` + optional create-only `claimToken` / `claimExpiresAt`. Architect wholesale evolution not required for Parent handoff.

## Files changed
- `database/schema.sql`, `database/sqlite/schema.sqlite.sql`, `database/migrations/0008_p2_020a_pickup_plan_change.sql`
- `services/cloud-api/src/db/pglite-store.ts`
- `services/cloud-api/src/services/pickupPlanService.ts` (new)
- `services/cloud-api/src/services/delegationService.ts`
- `services/cloud-api/src/services/claimPresentationService.ts`
- `services/cloud-api/src/services/authorizationProtocolService.ts`
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/test/parent-apis-p2-020a.test.ts` (new)
- `services/cloud-api/test/authorization-protocol-p2-004.test.ts`
- `services/cloud-api/test/guardian-isolation-p2-014.test.ts`
- `services/cloud-api/README.md`
- `packages/contracts/openapi/openapi.yaml`
- `evidence/test-runs/2026-09-25-p2-020a-backend-parent-apis/*`
- `evidence/handoffs/TASK-P2-020a.md`

## How to run / exact verification
See `evidence/test-runs/2026-09-25-p2-020a-backend-parent-apis/COMMANDS.md`.

```bash
cd /workspace/rideguard-wt-backend-p2020a
npm test
npm run typecheck -w @rideguard/cloud-api
```

## Observed results
- domain **24** PASS · device-adapters **19** PASS · cloud-api **123** PASS
- focused P2-020a **15** PASS
- cloud-api typecheck PASS

## Negative evidence
- Unlinked / wrong-school pickup-plan read → 403
- Casey without `request_plan_change` → 403
- `bus` / past-cutoff change → `pending_school_review` (plan unchanged)
- Revoked / lazy-expired grants → claim `expired`/`revoked`; mint null; reserve 409
- Create for unlinked Alice still 403 (authz before window validation)

## Residuals / ETA remaining after this tip
- **0h — ready for Parent (P2-020)** on Avery→Jordan seed path + new pickup-plan / change-request / `parentStatus` / create-claimToken.
- Optional polish (~1–2h, non-blocking): Architect may later rename provisional paths; school-admin UI for decide; SMS delivery chips still out of scope (no live SMS).
- Not in scope: G1, live OIDC/SIS/hardware, SEC-004, bay assignment.

## Constraints honored
Synthetic only · additive OpenAPI · Standard + Enhanced only · no bay · per-student authz · one-time delegated QR · signed synthetic Bearer (P2-018) · local worktree no push.
