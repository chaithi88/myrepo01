# Engineering handoff

Task ID and requirement IDs: **TASK-P2-015** — Enhanced seed: ready Jordan dismissal for physical-after-consume (Teacher P2-006 gap)
Author and reviewer: RG Backend (implementer); reviewer: RG Coordinator / RG Teacher / RG QA
Repository branch and commit: `task/P2-015-enhanced-seed` — implementation `82e94f003a0b024d089565c8f5f2513f29a49c94`; parent tip `2f54127ac44c1cb9d74cf7ece0ff80d987316fd2` (branch tip = `git rev-parse HEAD` after stamp commit)
Specification and contract revisions read: `evidence/handoffs/TASK-P2-006.md` (gap); `evidence/handoffs/TASK-P2-004.md`; `docs/design/screens/handoff-confirmation.md`; `packages/domain/src/states/studentDismissal.ts`; `services/cloud-api/src/services/dismissalService.ts`; `services/cloud-api/src/db/seed.ts`

## What is implemented
- Extended Oakridge synthetic seed so Jordan is ready for **staff physical handoff after Enhanced QR consume** without missing FK/state blockers.
- Kept live consume path: Enhanced session active; Jordan delegation **active** + QR presentation + claim unchanged (consume ≠ physical).
- Added:
  - `student_dismissal` for Jordan on Enhanced session/visit — state `ready_for_pickup`, `visit_id` = `visitOakEnhanced`, `release_commit_id` null.
  - `authorized_driver` for Jordan (Enhanced authorize-release requires per-student authz).
  - Seeded `driver_verification` on Enhanced visit (`driverVerified` without an extra write).
- **Wall-clock TTL fix (Coordinator regression 2026-09-25):** `SEED_SCHOOL_DATE` is Chicago "today"; Jordan pickup `window_start`/`window_end` and claim `expires_at` are relative (`now-1h`…`now+7d`); QR presentation remains far-future `2099-01-01`. No fixed Sep-17 anchors that rot.
- Focused API test: seed readiness (incl. claim resolve `eligible`) + reserve→commit → handoff → confirm-physical → `handed_over`.
- P2-002 Parent Today expectation: Jordan `broadStatus` is `in-progress` (ready dismissal on today's Enhanced session).
- **No G1. No live SMS/actuation. No bay fields. Synthetic only.**

## Exact seed IDs (Oakridge synthetic)
| Key | UUID / value |
|-----|----------------|
| schoolOak | `22222222-2222-4222-8222-222222222201` |
| userOakRcc (pickup_staff + rcc_operator) | `33333333-3333-4333-8333-333333333301` |
| userOakVerifier (enhanced_verifier) | `33333333-3333-4333-8333-333333333305` |
| studentJordan | `44444444-4444-4444-8444-444444444404` |
| sessionOakEnhanced | `bbbb2222-2222-4222-8222-222222222201` |
| visitOakEnhanced | `bbbb2222-2222-4222-8222-222222222211` |
| dismissalJordanEnhanced | `bbbb2222-2222-4222-8222-222222222221` |
| delegationJordanActive | `cccc3333-3333-4333-8333-333333333301` |
| qrOpaqueTokenJordan | `synth-qr-opaque-jordan-2026-09-17` |
| claimTokenJordanLive | `synth-claim-jordan` |
| driverJordan | `77777777-7777-4777-8777-777777777702` |
| verificationJordanEnhanced | `eeee5555-5555-4555-8555-555555555501` |

## How Teacher / QA triggers physical confirm
1. Fresh local DB recommended (refreshes relative claim/window TTLs): `rm -f services/cloud-api/data/rideguard-local.sqlite*`
2. Start API: `npm start -w @rideguard/cloud-api` (`:4000`)
3. Teacher pickup: sign in as Oak RCC / Pickup; select **Enhanced** session `sessionOakEnhanced` (school_date = Chicago today).
4. Enhanced verifier panel: paste `synth-qr-opaque-jordan-2026-09-17` → validate (×N) → reserve-release → commit-consumption (delegation → `consumed`).
5. Physical is separate: Jordan dismissal `dismissalJordanEnhanced` is already `ready_for_pickup` on `visitOakEnhanced`. Use Confirm physical handoff (UI runs authorize-release / handoff then confirm-physical).
6. API after seed (and after live consume if desired):
   ```http
   POST /v1/dismissals/bbbb2222-2222-4222-8222-222222222221/handoff
   Authorization: Bearer 33333333-3333-4333-8333-333333333301
   X-School-Id: 22222222-2222-4222-8222-222222222201
   Idempotency-Key: p2-015-handoff-auth
   { "expectedVersion": 1, "visitId": "bbbb2222-2222-4222-8222-222222222211",
     "verificationId": "eeee5555-5555-4555-8555-555555555501" }

   POST /v1/dismissals/bbbb2222-2222-4222-8222-222222222221/confirm-physical-handoff
   Idempotency-Key: p2-015-handoff-phys
   { "expectedVersion": <from handoff>, "releaseCommitId": "<from handoff>" }
   ```
7. Delegation consume `releaseCommitId` ≠ dismissal `releaseCommitId` (minted at handoff/authorize-release). Physical confirm uses the **dismissal** commit id.

## Why not seed already-consumed
- Teacher P2-006 live path needs an **active** grant + QR for validate→reserve→commit.
- Seeding `consumed` + `release_authorized` on the shared Jordan grant would break P2-004 / Teacher consume demos.
- Ready dismissal + authz/verification unblocks physical **after** typical consume without FK blockers.

## Files changed
- `services/cloud-api/src/db/ids.ts` — dismissal / driver / verification IDs
- `services/cloud-api/src/db/seed.ts` — ready dismissal + Jordan driver + visit verification + relative claim/window TTLs
- `services/cloud-api/test/enhanced-seed-p2-015.test.ts` — focused seed + physical path + claim-eligible guard
- `services/cloud-api/test/guardian-apis-p2-002.test.ts` — Jordan Parent Today `in-progress`
- `services/cloud-api/README.md` — seed note
- `evidence/handoffs/TASK-P2-015.md`
- `evidence/test-runs/2026-09-17-p2-015-enhanced-seed/` (verify logs; `*.log` gitignored)

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-backend-seed
npm install
npm run build -w @rideguard/domain
npm test
```

## Observed results
- domain build: **PASS**
- device-adapters build: **PASS** (needed for root `npm test`)
- `npm test` (2026-09-25 CT): **PASS** — domain 24, device-adapters 19, cloud-api 79 (incl. P2-015 ×2 + claim resolve `eligible`)
- synth-claim-jordan resolve outcome: **eligible** (not expired/wrong-window)
- implementation commit: `82e94f003a0b024d089565c8f5f2513f29a49c94`

## Known gaps / limitations
- Dismissal `releaseCommitId` is minted at authorize-release / handoff, not copied from delegation consume — by design (consume ≠ physical).
- Seeded verification is synthetic staff visual check; production would record live verifier evidence.
- Relative claim/window TTLs refresh on each fresh seed; long-lived sqlite without re-seed can still age out after 7d — `rm` local sqlite + restart API to refresh.
- Synthetic Bearer = `app_user.id` (SEC-003 still open upstream).
- No G1.

## Rollback
- Revert branch commits (seed/ids/test/README/evidence only).

## Next owner
- **RG Teacher / RG QA**: re-run Enhanced live path; physical-after-consume should no longer skip for missing ready dismissal.
- **RG Coordinator**: integrate when ready; **do not mark G1**.

## Readiness stage
**simulated** — seed + API test on synthetic fixtures; not live-school / G1.
