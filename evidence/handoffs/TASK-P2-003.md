# Engineering handoff

Task ID and requirement IDs: **TASK-P2-003** (RG Design — Mobile-first Parent screen state matrices beyond Today); specs 09 + 01 (ParentView surfaces / PRD-006–010); builds on W1-005 Parent Today vocabulary + W1-013 components; closes deferred create-delegation wizard from W1-005  
Author and reviewer: RG Design (author); RG Coordinator (integrator review)  
Repository branch and commit: `task/P2-003-design-parent-matrices` (local worktree `/workspace/rideguard-wt-design-p2003`; no remote / D02). Base: main @ `076b7f8`. Implementation commit: `36ced35cc68b833f9891c691790afdbbf297747d`  
Specification and contract revisions read: docs/source-package specs 01, 09; docs/design `parentview-today.md`, `delegate-qr.md`, modes-and-roles, copy-and-privacy, a11y, tokens, README, parent-alert-banner; OPEN_DECISIONS **D07** referenced as unresolved — not claimed solved; D03 theme accepted (official raster logo)

What is implemented:
- Docs-first **state-by-state** design requirements (mobile-first) for five Parent surfaces beyond Today:
  1. **Onboarding** — school-issued invite / school-reviewed linking; pending-school-approval; auth≠access; multi-school; recovery without bypassing approval.
  2. **Pickup-plan change** — within-cutoff vs cutoff-passed-school-review; never silent live-workflow mutation; sibling independence.
  3. **Vehicles & authorized drivers** — minimum plate/jurisdiction/description; school-reviewed association/tag; lost tag deactivate/replace; lasting drivers ≠ temporary delegate; no other families’ vehicles.
  4. **Create-delegation wizard** (previously deferred) — children/date/window/delegate/policy/submit/track/resend/revoke; SMS delivery ≠ acceptance; revocation-pending vs confirmed; per-child eligibility; terminal names aligned with delegate-qr; Standard unavailable honest deny.
  5. **Settings** — account/schools/notifications/history/support/sign-out; privacy-aware notifications; school switcher isolation; native reinstall/revoked-access notes.
- Shared six screen states reused (`normal` / `stale` / `error` / `denied` / `offline` / `loading`); Kit brand navy `#001C49` / teal `#008B8B` / accent `#00A86B`; official logo `packages/ui/assets/rideguard-kit-logo.png`.
- Design README index + vocabulary extended; a11y checklist extended for all five surfaces.
- **W1-005 Today matrix not rewritten.** No apps/, no delivery/backlog edits, no token rewrite, no invented SVG, no pickup-bay UI.

Files changed:
- `docs/design/screens/parent-onboarding.md` (new)
- `docs/design/screens/parent-pickup-plan-change.md` (new)
- `docs/design/screens/parent-vehicles-drivers.md` (new)
- `docs/design/screens/parent-create-delegation.md` (new)
- `docs/design/screens/parent-settings.md` (new)
- `docs/design/README.md` (index + vocabulary + next work)
- `docs/design/a11y-checklist.md` (P2-003 Parent surface checks)
- `evidence/handoffs/TASK-P2-003.md` (this handoff)

Interfaces and migrations: none (no API/schema/app changes).

How to run:
```bash
# Docs-only slice — no package build required
test -f docs/design/screens/parent-onboarding.md
test -f docs/design/screens/parent-pickup-plan-change.md
test -f docs/design/screens/parent-vehicles-drivers.md
test -f docs/design/screens/parent-create-delegation.md
test -f docs/design/screens/parent-settings.md
```

Exact verification commands:
```bash
cd /workspace/rideguard-wt-design-p2003
test -f docs/design/screens/parent-onboarding.md
test -f docs/design/screens/parent-pickup-plan-change.md
test -f docs/design/screens/parent-vehicles-drivers.md
test -f docs/design/screens/parent-create-delegation.md
test -f docs/design/screens/parent-settings.md
test -f evidence/handoffs/TASK-P2-003.md
rg -n "normal|stale|error|denied|offline|loading" docs/design/screens/parent-onboarding.md docs/design/screens/parent-pickup-plan-change.md docs/design/screens/parent-vehicles-drivers.md docs/design/screens/parent-create-delegation.md docs/design/screens/parent-settings.md
rg -n "pending-school-approval|within-cutoff|cutoff-passed-school-review|queued|delivered|failed|revocation-pending|noPickupBayUi|001C49|008B8B|00A86B|rideguard-kit-logo" docs/design/screens/parent-*.md
rg -n "parent-onboarding|parent-pickup-plan-change|parent-vehicles-drivers|parent-create-delegation|parent-settings|P2-003" docs/design/README.md docs/design/a11y-checklist.md
# Confirm Today matrix untouched in this task working tree vs base:
git diff 076b7f8 -- docs/design/screens/parentview-today.md
test -f packages/ui/assets/rideguard-kit-logo.png
```

Observed pass fail blocked or not run results:
- File presence / vocabulary rg checks: **run at commit time** (agent session).
- `git diff` Today matrix: **expect empty** (not rewritten).
- Visual screenshot review: **not run** (docs-first; no prototype/app UI in this task).
- Contrast lab measurement: **not run** (checklist extended for implementers).
- Token selfcheck: **not modified** this task.

Negative case and side-effect evidence: docs forbid schoolwide queue / other families’ vehicles, inventing modes, SMS delivery as acceptance, collapsing multi-child eligibility, pickup-bay UI, inventing SVG, claiming D07 solved, rewriting W1-005 Today, editing apps/ or delivery/backlog.

Security privacy and operational implications: minimize cross-family exposure; synthetic data only; no real tokens/QR secrets in docs; account recovery must not bypass relationship approval; offline revoke/create shows pending vs confirmed honestly; privacy-aware notifications.

Known limitations and unresolved decisions:
- **D07** offline Enhanced freshness / online-authority policy — referenced for Parent offline honesty, not decided here.
- Official vector SVG logo still welcome — raster official; do not invent SVG.
- No React components / prototypes in this slice.
- Apps (Parent web/native) not updated — design contract only.

Rollback and compatibility: delete the five new screen docs; revert README/a11y/handoff; no migrations; apps not dependent yet; Today matrix unchanged.

Next owner and concrete next task:
- **RG Coordinator**: review/integrate TASK-P2-003; Design does not edit delivery/backlog.
- **RG Parent / web**: implement surfaces against these matrices; keep Today on `parentview-today.md` and delegate page on `delegate-qr.md`.
- **RG Design** next: shared primitives (buttons/forms/dialogs/skeletons) once apps consume W1-013 specs.

Readiness stage: **specified** (design requirements docs). Not implemented in apps, not simulated UI, not field-tested, not approved for any named environment.
