# TASK-P2-021 — Teacher Enhanced E2E journey ready (RG QA)

Date (America/Chicago): **2026-09-25 ~16:28 CDT**  
Worktree: `/workspace/rideguard-wt-qa-p2021`  
Branch: `task/P2-021-integrated-qa`  
Rebase base: **`de4a6bb`** (main after P2-021 harness integrate)  
Stage: **simulated**. **G1 NOT claimed.**

## Journey (code complete)

`tests/e2e/specs/teacher-enhanced-smoke.spec.ts` + `tests/e2e/helpers/teacher.ts`:

1. Sign in as **Oak Enhanced Verifier** → pickup → select `ENHANCED_SECURITY` session
2. Assert ModeBadge **Enhanced Security Mode**, Enhanced verifier panel, **Validate QR (does not consume)**, chips, continue-to-physical **disabled** until consume, reserve/commit gated for verifier
3. Sign in as **Oak RCC Operator / Pickup Staff** → Enhanced session → Reserve/Commit consume controls + open **Confirm physical handoff** dialog asserting **Physical handoff is separate from consume**

## How to run

```bash
export DISPLAY=:12
export E2E_TEACHER_URL=http://localhost:3002
# API: fresh sqlite under worktree — never stale :4000 @ 330a2a1
CLOUD_SQLITE_PATH=…/fresh.sqlite PORT=4010 npm start -w @rideguard/cloud-api
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4010 npm run dev -w @rideguard/teacher-web
# Shell (default skip enhanced):
npm run test:e2e -- tests/e2e/specs/teacher-enhanced-smoke.spec.ts
# Full Enhanced journey:
E2E_TEACHER_ENHANCED=1 npm run test:e2e -- tests/e2e/specs/teacher-enhanced-smoke.spec.ts
```

## Results (pre-gate tip de4a6bb local apps)

| Case | Result |
|------|--------|
| `test:e2e:harness` | **passed** |
| Teacher shell (no flag) | **passed** + Enhanced **skipped** (blocked reason clear) |
| `E2E_TEACHER_ENHANCED=1` | **passed** 2/2 |

See SELECTORS.md, playwright-*-run.txt. Full integrated gate: see later `2026-09-25-p2-021-gate/`.
