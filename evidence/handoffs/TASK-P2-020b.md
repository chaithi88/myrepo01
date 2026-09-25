# Engineering handoff

Task ID and requirement IDs: **TASK-P2-020b** (RG Design — Parent state gap-fill for Parent completion Stream A); specs 09 + 01 (ParentView / PRD-006–010); builds on W1-005 Today + P2-003 five-screen matrices + W1-013 components; does **not** rewrite W1-005 or P2-003 wholesale  
Author and reviewer: RG Design (author); RG Coordinator (integrator review); consumer **RG Parent**  
Repository branch and commit: `task/P2-020b-design-parent-states` (worktree `/workspace/rideguard-wt-design-p2020b`; tip = `git rev-parse HEAD` on this branch; no remote / D02). Base: main @ `7a5b3e2`. Content hash (8 design docs, excl. handoff tip stamp): `3dcb812b85f4957e450c739e4d4207090364d331aa58f78e3644a2201d1608d5`
Specification and contract revisions read: docs/source-package specs 01, 09; OpenAPI `Delegation.state`; docs/design parent* screens (Today + P2-003), parent-alert-banner, status-chips; evidence/handoffs/TASK-P2-003.md; OPEN_DECISIONS **D07** referenced unresolved — not claimed solved; D03 theme accepted (official raster logo)

What is implemented (docs-first, additive):
1. **Pickup-plan view/change coverage** — new `parent-pickup-plan-view.md` with V1–V12 view/status states; pointers from `parent-pickup-plan-change.md` so Parent ships view + change, not change-only.
2. **Delegation create / status / expiry / revoke** — new `parent-delegation-lifecycle.md` with clear vocabulary table mapping Parent shorthand **pending / failed / expired / revoked / completed** → existing contract keys (`completed` ≡ `consumed`); L1–L10 coverage; pointers + shorthand row on `parent-create-delegation.md`; status-chips family E2.
3. **Onboarding beyond demo selector** — additive G–M on `parent-onboarding.md` distinguishing local demo actor picker from product invite/auth/link/first-run/zero-links states.
4. Design README index + vocabulary + next-work note; a11y checklist P2-020b section.
5. Constraints honored: local only (D02); no G1; docs-first; synthetic only; Brand Kit navy `#001C49` / teal `#008B8B` / accent `#00A86B`; logo `packages/ui/assets/rideguard-kit-logo.png`; modes≠roles; Standard/Enhanced only; noPickupBayUi; no invented SVG; no delivery/backlog/apps edits.

Files changed:
- `docs/design/screens/parent-pickup-plan-view.md` (new)
- `docs/design/screens/parent-delegation-lifecycle.md` (new)
- `docs/design/screens/parent-onboarding.md` (additive G–M gap-fill)
- `docs/design/screens/parent-pickup-plan-change.md` (additive Related + handoff pointer)
- `docs/design/screens/parent-create-delegation.md` (additive Related + shorthand vocab + handoff pointer)
- `docs/design/components/status-chips.md` (family E2 + don’t)
- `docs/design/README.md` (index + vocabulary + next work)
- `docs/design/a11y-checklist.md` (P2-020b checks)
- `evidence/handoffs/TASK-P2-020b.md` (this handoff)

Interfaces and migrations: none (no API/schema/app changes).

How to run:
```bash
# Docs-only slice — no package build required
test -f docs/design/screens/parent-pickup-plan-view.md
test -f docs/design/screens/parent-delegation-lifecycle.md
test -f evidence/handoffs/TASK-P2-020b.md
```

Exact verification commands:
```bash
cd /workspace/rideguard-wt-design-p2020b
test -f docs/design/screens/parent-pickup-plan-view.md
test -f docs/design/screens/parent-delegation-lifecycle.md
test -f evidence/handoffs/TASK-P2-020b.md
rg -n "pending|failed|expired|revoked|completed|consumed" docs/design/screens/parent-delegation-lifecycle.md
rg -n "V1\.|V12\.|within-cutoff|cutoff-passed-school-review|noPickupBayUi" docs/design/screens/parent-pickup-plan-view.md
rg -n "Gap-fill \(TASK-P2-020b\)|demo actor picker|Local demo only" docs/design/screens/parent-onboarding.md
rg -n "parent-pickup-plan-view|parent-delegation-lifecycle|P2-020b" docs/design/README.md docs/design/a11y-checklist.md docs/design/components/status-chips.md
rg -n "001C49|008B8B|00A86B|rideguard-kit-logo" docs/design/screens/parent-pickup-plan-view.md docs/design/screens/parent-delegation-lifecycle.md
# Confirm Today matrix not rewritten:
git diff 7a5b3e2 -- docs/design/screens/parentview-today.md
test -f packages/ui/assets/rideguard-kit-logo.png
# No apps/delivery/backlog edits:
git diff --name-only 7a5b3e2 -- | rg -n "^(apps/|docs/delivery/)" || echo "no apps/delivery paths"
```

Observed pass fail blocked or not run results:
- File presence / vocabulary rg checks: **run at commit time** (agent session).
- `git diff` Today matrix: **expect empty** (not rewritten).
- Visual screenshot review: **not run** (docs-first; no prototype/app UI in this task).
- Contrast lab measurement: **not run** (checklist extended for implementers).
- Token selfcheck: **not modified** this task.

Negative case and side-effect evidence: docs forbid treating demo actor picker as product onboarding; inventing OpenAPI states for Parent shorthand; SMS delivery as acceptance; collapsing multi-child outcomes; pickup-bay UI; inventing SVG; claiming D07 solved; rewriting W1-005 Today or P2-003 wholesale; editing apps/ or delivery/backlog.

Security privacy and operational implications: minimize cross-family exposure; synthetic data only; no real tokens/QR secrets in docs; account recovery must not bypass relationship approval; offline revoke/create shows pending vs confirmed honestly; privacy-aware notifications.

Known limitations and unresolved decisions:
- **D07** offline Enhanced freshness / online-authority policy — referenced for Parent offline honesty, not decided here.
- Official vector SVG logo still welcome — raster official; do not invent SVG.
- No React components / prototypes in this slice.
- Apps (Parent web/native) not updated — design contract only; RG Parent implements Stream A against these docs.
- OpenAPI still uses `consumed` (not a `completed` enum) — Parent UI may label “Completed” via the mapping table.

Rollback and compatibility: delete the two new screen docs; revert additive edits to onboarding/change/create-delegation/status-chips/README/a11y/handoff; no migrations; apps not dependent yet; Today + P2-003 matrices remain.

Next owner and concrete next task:
- **RG Coordinator**: review/integrate TASK-P2-020b; Design does not edit delivery/backlog.
- **RG Parent**: implement pickup-plan view+change, delegation lifecycle (pending/failed/expired/revoked/completed), and real onboarding states against these supplements + P2-003 matrices.
- **RG Design** next: shared primitives (buttons/forms/dialogs/skeletons) once apps consume W1-013 specs — unchanged.

Readiness stage: **specified** (design requirements docs). Not implemented in apps, not simulated UI, not field-tested, not approved for any named environment.
