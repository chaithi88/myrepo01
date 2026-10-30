# RG-016 acceptance-criteria matrix (TASK-P2-097 Part 3)

**Status:** evidence assessment only, as of main `1a6d0f5` (Oct 25 2026). **RG-016 is not closed and SEC-004 stays open.** This document does not claim closure, does not define new criteria, and does not change any status in `docs/delivery/`. Authorization: Chandra, Oct 25 2026 2:15 PM CT, as reported by Coordinator.

## Where the criteria come from

RG-016 has no criteria file of its own: there is no `specs/` directory at the repo root, and `docs/acceptance/` only catalogs T01–T30. The criteria below are every criterion the repo attaches to RG-016, quoted verbatim:

1. The RG-016 task row's `acceptance` column: `docs/delivery/tasks.csv:17` (same text in `docs/source-package/templates/initial_backlog.csv:17`).
2. The requirements that row links (`"PRD-006,009"`): `docs/source-package/specs/01_Product_Requirements.md:14` and `:17`.
3. The acceptance scenarios that `docs/product/REQUIREMENTS_TRACEABILITY.md:18` maps to PRD-009 ("T41–T42"). Their text is in `docs/source-package/specs/13_Test_Strategy_and_Acceptance.md:35` (was :26 before the P2-097s INV-01 amendment).

PRD-006 and PRD-009 each have several sentences. To assess them, I gave each sentence its own row (suffix `.1`, `.2`, …). The text is unchanged. Each suffix is only a row label, not a new criterion.

Considered but **not** used as criteria:
- `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` and `RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` are contracts and decisions (A2, B1, C3, D1, E1, ADR-012), not acceptance criteria. They are cited only as evidence.
- The pilot-wide "Acceptance" paragraph in `01_Product_Requirements.md` is a pilot-candidate gate, not RG-016's.
- RCC UX acceptance (`07_RCC_Application.md:27`) belongs to RCC generally and is not linked to RG-016.

## Rules used
- **Met:** a test on main asserts the criterion, and a complete recorded run on main passed it.
- **Not met:** main lacks the capability (no route, schema path or test exists).
- **Unverified:** the only evidence is on a branch, is partial (for example the incomplete P2-088 post-merge run, `evidence/test-runs/2026-10-16-p2-088-postmerge/SUMMARY.md`), is indirect, or is missing.
- **Blocked:** not met, because it cannot be verified while a required component is not built. A Blocked row counts as not met for closure and never loosens any criterion (rule added P2-097o, approved by Coordinator as integrator).

## Matrix

| Id | Criterion (verbatim) | Status | Evidence (on main unless noted) |
|---|---|---|---|
| RG-016 | "All remaining students have explicit disposition" | **Met** (server-enforced at session close) | Rule: `RG016_SESSION_CLOSE_AND_RESOLUTIONS.md:31` (`handed_over` / `dismissed_other_method` / `absent` / `held`, else 409 `DISPOSITION_INCOMPLETE`). Code: `services/cloud-api/src/services/sessionService.ts:152-153`. Test: `tests/acceptance/p2-045/closure-matrix.test.ts:79-93` (1a) and `:144` (1d). Runs: `evidence/test-runs/2026-10-09-p2-045/final-4606f78.md` (closure-matrix 31/31 on sql.js and pglite, 0 skip); corroborated on `1fe6030` by `2026-10-16-p2-088-postmerge/logs/A-acceptance-{sqljs,pg}.txt` (134/134, 120/120). Caveats (from `evidence/handoffs/RG-016.md`): no API route sets `absent`, and none marks a visit exited or a batch closed, so reaching a valid close through the product API alone is not shown. Enforcement holds; achievability is a gap. |
| PRD-006.1 | "RCC has Live, Exception, and Admin workspaces." | **Met** | `apps/rcc/src/App.tsx:212-214`; `tests/e2e/specs/p2-045-rcc-closure.spec.ts` passed 4/4 on sql.js and pg at main `e453dc0` (`evidence/test-runs/2026-10-16-p2-085b/logs/E-{sqljs,pg}-p2-045-rcc-closure.txt`, SUMMARY.md:35); also 4/4 at `4606f78` (P2-045 final). |
| PRD-006.2 | "TeacherView supports classroom and pickup staff permissions." | **Unverified** | No RG-016 evidence. The only recent run is teacher unit 137 passed in the **incomplete** P2-088 post-merge run. Earlier P2-030/P2-085t evidence was not re-assessed here. |
| PRD-006.3 | "ParentView supports family tasks." | **Unverified** | No RG-016 evidence. Parent unit 33 passed in the incomplete P2-088 post-merge run. The p2-035 browser journey **failed 2/3 twice on PGlite** in that run (passed on sql.js and pg). |
| PRD-006.4 | "Indoor displays show scoped staging information." | **Blocked** (P2-097n) | P2-098 verdict **BLOCKED** (`evidence/handoffs/TASK-P2-098.md`, merged `ebb40f3`; runs `evidence/test-runs/2026-10-25-p2-098-display-staging-scope/`): `apps/display` is a scaffold with no source/UI/API client; no display role, display account or display OpenAPI path exists. Server-side session scoping is only partially evidenced via staff stand-in credentials (live run 11/11, unit gap pins 22/22). Needs a display account/projection (cloud-api) and a display app. Counts as not met for closure (see Rules, Blocked). |
| PRD-009.1 | "Car pickup, bus, and walker dismissal are supported." | **Not met** | Re-verified P2-097n at main `9077a89` (`services/cloud-api/src` identical to `e1ca55d`): bus and walker exist only as a pickup-plan `method` (`database/schema.sql:164,180`; `pickupPlanService.ts:34-35`). `routes/register.ts` has no bus/walker dismissal route; dismissal routes are acknowledge-staging / ready / handoff / confirm-physical-handoff / hold / retain (`register.ts:627-812`), plus batch lock / stage / authorize-exit / hold (`:479-577`). No route writes dismissal `absent`, visit `exited` or batch `closed`: those states are only read (`sessionService.ts:152-157,166,536`; `batchService.ts:442,446,482`). `dismissed_other_method` is reachable only via retain. RCC code has no bus/walker handling (`rg -i '\bbus\b|walker' apps/rcc/src` finds only tests). |
| PRD-009.2 | "RCC must identify who remains." | **Met** (P2-097n) | Contract: TASK-P2-097 Part 4 (`DispositionIncompleteError.details.remainingStudents`). Server: Backend P2-094 (`sessionService.ts:158-165` non-terminal set). Test on main: `apps/rcc/realapi/p2096pending.realapi.test.ts` (B) "PRD-009.2 close 409 DISPOSITION_INCOMPLETE details … RCC panel names everyone" (also `apps/rcc/realapi/p2096.realapi.test.ts`, `apps/rcc/src/lib/p2096RemainingStudents.test.tsx`). Runs on main: **P2-096e** at `51f7956`, real-API 6 files 52/52 (`evidence/test-runs/2026-10-25-p2-096-rcc-completion-verify/main-51f7956-summary.log`, `main-51f7956-vitest-realapi-all.log`; `evidence/handoffs/TASK-P2-096.md` "Verified on main 51f7956"); **P2-096v** at `b474535`, real-API 7 files 58/58 and vitest 266/266 (`evidence/test-runs/2026-10-25-verify-b474535/SUMMARY.md`, `vitest-realapi-all.log:15`). Caveat: the RCC real-API harness runs on sql.js only (P2-096v risk 2). |
| PRD-009.3 | "Bus and walker flows do not borrow vehicle identification as release evidence." | **Unverified** | No bus or walker flows exist (see PRD-009.1), so there is nothing to test. This is not counted as met. |
| T41 | "bus/walker dismissal" | **Not met** | Re-verified P2-097n at main `9077a89`: no test named or covering T41 (`rg T41` hits only docs/status). No route (see PRD-009.1). |
| T42 | "held student at session close" | **Met** | `closure-matrix.test.ts:79-93` (held without named staff → 409 `HELD_STAFF_REQUIRED`) and `:144-195` (valid close with a held student: the report counts `held` = 1, the hold stays). Same runs as row RG-016. |

## Counts
- Met: **4** (RG-016, PRD-006.1, PRD-009.2, T42)
- Not met: **2** (PRD-009.1, T41)
- Blocked: **1** (PRD-006.4)
- Unverified: **3** (PRD-006.2, PRD-006.3, PRD-009.3)
- (Counts refreshed by P2-097n, Oct 30 2026; other rows not re-assessed.)

## Notes for Coordinator and Chandra
- Bus and walker dismissal (PRD-009.1, T41) is the one capability gap. Building it is a product and scope decision; this matrix does not propose a design.
- Recorded RG-016 deferrals (`evidence/handoffs/RG-016.md`) affect whether a session can actually reach close. Examples: no route for visit exited, batch closed or `absent`; and the case-owner assignment rule (Chandra).
- A complete post-merge run on current main would turn some "unverified" rows into a definite status. The P2-088 post-merge run is incomplete, and the PGlite p2-035 flake is untriaged.
- RG-016 remains **PARTIALLY COMPLETE, not closed** (`docs/delivery/BACKLOG.md:157`). SEC-004 remains open.
