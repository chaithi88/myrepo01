# Engineering handoff

Task ID and requirement IDs: **TASK-P2-006** — TeacherView Enhanced pickup verifier/scanner (consume P2-004 validate / reserve / commit APIs); D02 local
Author and reviewer: RG Teacher (implementer); reviewer: RG Coordinator / RG Backend (API contract) / RG Security (as needed)
Repository branch and commit: `task/P2-006-teacher-enhanced-verifier` — implementation `88295ba5c56ca5547d77b7f918987669b6ebf92e` — see git tip after commit
Specification and contract revisions read: `evidence/handoffs/TASK-P2-004.md`; `docs/design/screens/enhanced-verification.md`; `docs/design/screens/handoff-confirmation.md`; `services/cloud-api/test/authorization-protocol-p2-004.test.ts`; `services/cloud-api/src/db/ids.ts`

## What is implemented
- Replaced M2 Enhanced stubs with real Enhanced verifier panel on pickup workspace when session mode is `ENHANCED_SECURITY` (server-pinned).
- Client methods: `validateQrPresentation`, `reserveRelease`, `commitConsumption`, `recordDriverVerification` in `apps/teacher-web/src/lib/api.ts`.
- Flow: operator-assisted opaque token → validate (×N does not consume) → show grant context → reserve-release → commit-consumption → existing physical handoff confirm remains separate.
- Chips: QR validated · driver verified · release commit pending/done · physical completed (server-truth only; no optimistic success).
- Denials surfaced: MODE_NOT_ENHANCED, ROLE_DENIED, expired/revoked/wrong-window, RESERVATION_EXPIRED, STALE_AUTHORIZATION / STALE_EPOCH, ALREADY_CONSUMED / ALREADY_COMMITTED (+ staff alert copy), network/offline (no background replay queue).
- Standard Mode: Enhanced panel hidden; existing Standard handoff path unchanged.
- Classroom: Enhanced consequence chips only (no Scan/Verify).
- Camera: labeled unavailable in headless/simulated; operator-assisted token entry calls the **same** validate endpoint.
- Docs: `TWO_MODE_CHECKLIST.md` + README updated — Enhanced scanner implemented (simulated), not stubbed.
- **No G1. No cloud-api/domain/contracts/ui edits. Synthetic only. No bay UI.**

## Exact seed IDs (Oakridge synthetic)
| Key | UUID / value |
|-----|----------------|
| schoolOak | `22222222-2222-4222-8222-222222222201` |
| userOakRcc (pickup_staff + rcc_operator) | `33333333-3333-4333-8333-333333333301` |
| userOakVerifier (enhanced_verifier) | `33333333-3333-4333-8333-333333333305` |
| userOakTeacher (classroom_staff) | `33333333-3333-4333-8333-333333333302` |
| studentJordan | `44444444-4444-4444-8444-444444444404` |
| sessionOakEnhanced | `bbbb2222-2222-4222-8222-222222222201` |
| visitOakEnhanced | `bbbb2222-2222-4222-8222-222222222211` |
| delegationJordanActive | `cccc3333-3333-4333-8333-333333333301` |
| qrOpaqueTokenJordan | `synth-qr-opaque-jordan-2026-09-17` |

## Files changed (teacher-web + evidence only)
- `apps/teacher-web/src/lib/api.ts` — Enhanced client methods
- `apps/teacher-web/src/lib/enhanced-verification.ts` — chip/denial/role helpers
- `apps/teacher-web/src/lib/actors.ts` — verifier actor + Enhanced fixture IDs; enhanced_verifier → pickup workspace
- `apps/teacher-web/src/lib/synthetic-roster.ts` — Jordan display
- `apps/teacher-web/src/components/EnhancedVerifierPanel.tsx` — verifier UI
- `apps/teacher-web/src/components/HandoffConfirmDialog.tsx` — remove M2 stub copy
- `apps/teacher-web/src/app/pickup/page.tsx` — wire panel
- `apps/teacher-web/src/app/classroom/page.tsx` — consequence chips only
- `apps/teacher-web/src/app/globals.css` — Enhanced chip styles
- `apps/teacher-web/docs/TWO_MODE_CHECKLIST.md`, `apps/teacher-web/README.md`
- `apps/teacher-web/test/enhanced-verification.test.ts`, `apps/teacher-web/test/integration-live.test.ts`, `package.json` scripts
- `evidence/handoffs/TASK-P2-006.md`
- `evidence/test-runs/2026-09-17-p2-006-teacher-enhanced/*`

## How to run
```bash
cd /workspace/rideguard-wt-teacher-enhanced
npm install
npm run build -w @rideguard/domain
# fresh sqlite recommended for seed Jordan grant:
rm -f services/cloud-api/data/rideguard-local.sqlite*
npm start -w @rideguard/cloud-api   # :4000
npm run typecheck -w @rideguard/teacher-web
npm run test -w @rideguard/teacher-web
npm run test:integration -w @rideguard/teacher-web
npm run build -w @rideguard/teacher-web
npm run dev -w @rideguard/teacher-web   # :3002
```
Sign in as Oak RCC / Pickup (or Oak Enhanced Verifier for validate-only). Select Enhanced session. Paste `synth-qr-opaque-jordan-2026-09-17`.

## Observed results
- typecheck: **PASS**
- unit: **PASS** — 16 tests
- integration-live: **PASS** — 5 tests (Standard unchanged; Enhanced validate×2 → reserve → commit + MODE_NOT_ENHANCED denial)
- build: **PASS**

## Known gaps / limitations
- Physical handoff after Enhanced consume requires a ready Jordan dismissal on the Enhanced session (seed has visit+delegation but not a staged/ready dismissal). Integration notes skip when absent — consume ≠ physical.
- Enhanced authorize-release still needs backend driver verification + authorized_driver for non-delegation path (P2-004 residual); UI records verification when `enhanced_verifier` is signed in.
- Camera capture not implemented in headless — operator-assisted token entry only (same validate API).
- Hold/retain live test uses pickup actor (API DISMISSAL_HOLD_RETAIN_ROLES = pickup_staff | rcc_operator).
- Synthetic Bearer = app_user.id (SEC-003 still open upstream).

## Rollback
- Revert branch commits (teacher-web + evidence only).

## Next owner
- RG Coordinator: integrate when ready; **do not mark G1**.
- Optional: Backend seed a ready Enhanced dismissal for Jordan to exercise physical after commit in one scripted path.

## Readiness stage
**simulated** — UI + live API exercises on synthetic fixtures; not live-school / G1.
