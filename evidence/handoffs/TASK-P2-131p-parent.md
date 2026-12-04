# TASK-P2-131p-parent — read-only disposition status in parent-web (Parent)

- Authority: Chandra t529u (Thu 2026-12-03 6:49 PM CT), as reported by Coordinator. Contract: ADR-014, P2-131a design doc §7, TASK-P2-131a-architect.md §2.
- Branch `task/P2-131p-parent-dispositions`, fresh worktree `/workspace/rideguard-wt-parent-p131p`, base main `d15d9b75`. Local only, not pushed.
- Scope: `apps/parent-web` only (+ this handoff and `evidence/test-runs/2026-12-03-p2-131p/`). No parent-mobile, delegate-web, packages/ or services/ change.

## What parent-web shows (ChildCard badge `disposition-status`, linked/active children only)
| Server child (`/v1/parent/today`) | Added badge | Existing UI (unchanged) |
|---|---|---|
| `dismissalState: absent`, `otherMethod: null` | `Absent (recorded by school)` | broadStatus `other` → "Other method"; dismissalLabel "Absent" |
| `dismissed_other_method` + `otherMethod: bus` | `Bus (recorded by school; not a vehicle pickup)` | "Other method" + "Other method" |
| `dismissed_other_method` + `otherMethod: walker` | `Walker (recorded by school; not a vehicle pickup)` | same |
| retained (`dismissed_other_method`, `otherMethod` null) | none | unchanged |
| `otherMethod` absent (P2-131b not live), unknown/wrong-type value, `otherMethod` on any other state, or pending-school-approval link | none (fail closed, no crash) | unchanged |
Wording never says collected/released/handed over (INV-DISP-1/5). Labels are suggestions from the contract; wording is Parent's.

## Design / guarantees
- Additive only: new `TodayChildCard.disposition` (from `src/lib/dispositionStatus.ts`) and optional `ParentTodayChildDto.otherMethod`.
  `mapBroad`, `parentViewDismissalLabel`, `statusLabel`, `emptyDay` and `suggestsEnhancedMode` are untouched (t461u item 7).
- No staff names / reason text: the mapper builds the card only from `dismissalState` + `otherMethod` + existing fields, so extra payload keys are never copied.
  Tests inject recordedByName/staffName/actorName/reason/note/nested objects and prove they appear in neither the mapped card nor the rendered markup.
- No actions: no button, form, input, select or link is added (tested by markup counts vs a plain child; live: 0 inputs, 0 non-GET requests).
  Parents record nothing and no mutation is wired.
- Built against main's fixtures `parent-today-child.{bus,absent}.response.json`. No walker ParentTodayChild fixture exists on main,
  so walker is derived from the bus fixture in the test.

## Tests
- New `apps/parent-web/test/dispositionStatus.test.ts` (14; 10 fail when the mapper/card change is removed). Existing tests unchanged and passing.
- Final suite counts: see the report and `evidence/test-runs/2026-12-03-p2-131p/final-*.log`.

## Live
- Backend P2-131b is NOT on main (no 131b commit; a Backend worktree exists but is unmerged), so the real field cannot be verified live yet.
  Part 1 (real server, field absent): tolerant, no badge, no errors. Part 2 uses a labelled browser-level mock only to prove DOM rendering. Re-verify live once P2-131b merges.

## Contract gaps / outside Parent paths (flagged, not changed)
1. No `parent-today-child.walker.response.json` fixture (`packages/contracts/fixtures/responses/`); validator list at `packages/contracts/scripts/validate-schemas.mjs:2973` covers only bus + absent.
2. OpenAPI `ParentTodayChild.otherMethod` (`openapi.yaml:6692`) is declared on a schema that is `additionalProperties: false`, so anything other than the listed fields would be a contract violation; the live server today also sends `accessGranted`, which is not in the OpenAPI schema (observed in the live payload keys). Architect/Backend to reconcile.
3. The contract table says Parent shows `absent` with `otherMethod: null`; absent is distinguishable only by `dismissalState: absent`. Parent relies on that.
4. Pre-existing, unchanged: ChildCard has "Request plan change" / "Self-report arrival" buttons for every child, including ones with a recorded disposition. Not dispositions, but Coordinator may want them disabled for absent/bus/walker.
5. Q1–Q3 (ADR-014) remain open; PRD-009.1 stays Not met / OPEN. No G1 / Enhanced-complete / production-ready claim.
