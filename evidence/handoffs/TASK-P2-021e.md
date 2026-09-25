# Engineering handoff

Task ID and requirement IDs: **TASK-P2-021e** — T18 wrong-window vs expired (blocks clean P2-021 gate); INV-04 / PRD-007 / spec 09 claim outcomes
Author and reviewer: RG Backend (implementer); reviewers: RG QA (oracle catalog), RG Coordinator (gate re-run)
Repository branch and commit: `task/P2-021e-t18-wrong-window` — parent main tip **`b9cde7896d21d220a7a5b350393a733efa77d641`** (`b9cde78`, includes named gate tip **`30aa595`** + QA evidence merge `18ab881`); impl SHA = branch tip (see `evidence/test-runs/2026-09-25-p2-021e-t18-wrong-window/tip-sha.txt`)
Worktree: `/workspace/rideguard-wt-backend-p2021e` (LOCAL only; no remotes/push; no CloudAgent)
Specification and contract revisions read:
- Specs: `09_ParentView_and_Delegate_Web.md` (expired / wrong-window distinct); `05_Authorization_QR_and_Offline.md` (wrong-day vs expired); `13_Test_Strategy` T18 vs T19
- Design chips: `docs/design/components/status-chips.md` (`expired` = Pass expired; `wrong-window` = Wrong pickup window)
- Backend: `claimPresentationService.ts` `computeOutcome`; `delegationService.ts` `lazyExpireDelegation`; cloud-api README lazy-expire (P2-020a)
- QA: `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts`; `docs/acceptance/T17-T30-catalog.md`; gate evidence `evidence/test-runs/2026-09-25-p2-021-gate/`

## Diagnosis

P2-021 gate on tip `30aa595`: parent-enhanced **14/15**, sole failure **T18** — actual claim mint outcome **`expired`**, expected **`wrong-window`**.

**Root cause (not Teacher):** T18 fixture moved Jordan grant `window_start`/`window_end` into **2020 (past)**. After **P2-020a**, `lazyExpireDelegation` transitions `active` → `expired` when backend clock is past `window_end`, then `computeOutcome` returns **`expired`**. The `wrong-window` branch only runs when the grant remains **`active`** but now is outside `[window_start, window_end]` — primarily **`now < window_start`** (wrong day / too early). The post-end `t > we` path is effectively superseded by lazy-expire.

**Coordinator routing:** **Backend** owns claim mint outcomes + oracle fixture alignment. **Do not route to Teacher** (Teacher Enhanced verifier was not the failing surface; claim presentation mint is Backend).

## Decision (prefer product)

| Scenario | Claim outcome | Rationale |
|----------|---------------|-----------|
| Past `window_end` | **`expired`** | P2-020a server lazy-expire; design "Pass expired"; README fail-closed |
| Before `window_start` (grant still active) | **`wrong-window`** | Spec 09 / design "Wrong pickup window"; `computeOutcome` window check |
| Presentation TTL past | validate `QR_EXPIRED` | T19 (unchanged) |

**Chosen:** keep product behavior; **correct T18 oracle fixture** to use a **future** window (not quietly accept `expired` for T18). This is alignment, not weakening the oracle.

## What is implemented

1. **T18 fixture** — set window to `2099-06-01` (before start); keep claim `expires_at` alive so claim TTL does not also yield `expired`; assert approve + mint → `wrong-window`, `presentation: null`.
2. **Focused Backend tests** in `claim-presentation-p2-010.test.ts`:
   - before `window_start` → `wrong-window` (grant stays `active`)
   - past `window_end` → `expired` (lazy-expire; **not** wrong-window)
3. **Docs** — `computeOutcome` precedence comment; cloud-api README wrong-window vs expired; T17–T30 catalog T18 setup row.
4. **Evidence** — `evidence/test-runs/2026-09-25-p2-021e-t18-wrong-window/`

No domain package behavior change (no domain dist rebuild required for green claim; domain rebuild still run for hygiene).

## Files changed

- `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts`
- `services/cloud-api/test/claim-presentation-p2-010.test.ts`
- `services/cloud-api/src/services/claimPresentationService.ts` (comment only)
- `services/cloud-api/README.md`
- `docs/acceptance/T17-T30-catalog.md`
- `evidence/test-runs/2026-09-25-p2-021e-t18-wrong-window/`
- `evidence/handoffs/TASK-P2-021e.md`

## Test results

| Suite | Count |
|-------|-------|
| claim-presentation-p2-010 | **10/10** |
| parent-enhanced acceptance | **15/15** (T18 PASS) |
| parent-apis-p2-020a | **15/15** |
| domain `npm test` | **24/24** |
| cloud-api `npm test` | **131/131** |
| cloud-api typecheck | PASS |

Auth: signed-synthetic. Stage: simulated.

## Explicit non-claims

- **G1 NOT claimed.** M2 Enhanced NOT claimed complete.
- No production / live messaging / hardware.
- Full P2-021 browser E2E gate **not re-run** in this task (QA/Coordinator owns gate re-verify after integrate).
- Does not change Teacher Enhanced verifier mapping.
- Does not reopen P2-020a lazy-expire semantics.

## How to verify

See `evidence/test-runs/2026-09-25-p2-021e-t18-wrong-window/COMMANDS.md`.

## Next owner

1. **Coordinator** — integrate `task/P2-021e-t18-wrong-window` onto main (rebase if tip advanced past `d71566c`).
2. **RG QA** — re-run P2-021 parent-enhanced (+ full gate as needed) on integrated tip; expect T18 green.
3. **Not Teacher.**

## Readiness stage

**simulated** — oracle/product aligned; gate unblock candidate after integrate + QA re-verify. **G1 still not claimed.**

---

## QA re-verify on integrated tip (RG QA) — 2026-09-25

Worktree: `/workspace/rideguard-wt-qa-p2021`  
Branch: `task/P2-021-integrated-qa`  
**Integrated tip under test: `a1bf220`** (`a1bf22002437b7afa5cefb4de934d897a0ad1650`)  
Evidence: `evidence/test-runs/2026-09-25-p2-021e-t18-rerun/`

| Item | Result |
|------|--------|
| parent-enhanced | **15/15** (T18 PASS) |
| Inject mini-matrix | hold 5/5, t01 1/1, t08 2/2, priority 7/7, authz 8/8, attack 17/17, reconnect 7/7 |
| Jordan browser | **not-run** |
| **G1** | **NOT claimed** |

Coordinator may be pinged: T18 confirmed green on main tip `a1bf220`. Full gate G1 still requires Coordinator call.
