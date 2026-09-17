# Engineering handoff

Task ID and requirement IDs: **TASK-W1-013** (RG Design — docs-first shared component specs using accepted brand pack + official logo); follows W1-002 tokens, D03 brand pack, W1-011/D03 doc-align, logo accept `@c51c332`  
Author and reviewer: RG Design (author); RG Coordinator (integrator review)  
Repository branch and commit: `task/W1-013-design-component-specs` (local worktree `/workspace/rideguard-wt-design`; no remote / D02). Base: main `@7d8455f031e5ae91232a15d674b63a1c1389b1ee` (includes logo commit `c51c332` and later). Implementation commit: `80aff64f9279f8e751729e60257a2b7627dfcc1a`; tip: `0633a8e7605e4981b374fcf8717ba306b04f0458`  
Specification and contract revisions read: `docs/design/brand/` (incl. official logo path); `docs/design/tokens.md`; `packages/ui` tokens (`tokens.ts` / `tokens.css` / `tokens.json`); screen matrices under `docs/design/screens/`; `docs/design/a11y-checklist.md`; `docs/source-package` specs 07/08/09/10 + agent `05_Design.md`; brand slide references `03-components-overview.png` / `04-components-ui-detail.png`. No delivery/backlog edits.

What is implemented:
- Docs-only shared component specs under `docs/design/components/`:
  - RCC KPI cards (dark navy chrome) with six screen states
  - Shared status chips mapped to existing screen / action / authz / delegate / parent / mode / staging vocabularies
  - Teacher PREPARE (teal) / READY (blue via existing severity-info) / NEXT BATCH (navy) columns
  - Parent alert banner (teal success + other severities from existing tokens)
- Design README index updated; a11y checklist extended for the four components; tokens.md logo asset table; `@rideguard/ui` README brand line points at official raster.
- Official logo path referenced: `packages/ui/assets/rideguard-kit-logo.png`. Slide-crop mark noted **superseded**. **No** invented SVG. **No** app/React code. **No** new hex token exports (READY blue binds existing `#4A6FA5`).

Files changed:
- `docs/design/components/README.md` (new)
- `docs/design/components/rcc-kpi-cards.md` (new)
- `docs/design/components/status-chips.md` (new)
- `docs/design/components/teacher-staging-columns.md` (new)
- `docs/design/components/parent-alert-banner.md` (new)
- `docs/design/README.md` (index + brand/logo + next-work)
- `docs/design/tokens.md` (logo assets + omit note)
- `docs/design/a11y-checklist.md` (shared components section)
- `packages/ui/README.md` (official logo + components pointer)
- `evidence/handoffs/TASK-W1-013.md` (this handoff)

Interfaces and migrations: none. No API/schema/app code. No token value changes.

How to run / verify:
```bash
cd /workspace/rideguard-wt-design
git merge-base --is-ancestor c51c332 HEAD && echo "logo ancestor OK"
test -f packages/ui/assets/rideguard-kit-logo.png
test -f docs/design/components/rcc-kpi-cards.md
test -f docs/design/components/status-chips.md
test -f docs/design/components/teacher-staging-columns.md
test -f docs/design/components/parent-alert-banner.md
rg -n "rideguard-kit-logo.png|superseded|do not invent SVG|PREPARE|Release commit pending|Verification pending" docs/design/components docs/design/README.md docs/design/tokens.md
rg -n "Shared components \(TASK-W1-013\)" docs/design/a11y-checklist.md
# Ensure no delivery/backlog edits in this commit:
git diff --name-only main...HEAD | rg -n "delivery|BACKLOG|OPEN_DECISIONS" || echo "no delivery/backlog paths"
cd packages/ui && npm run test
```

Observed results:
- Branch tip includes `c51c332` (official logo assets) as ancestor of base main `7d8455f`.
- Component specs + index + a11y extension present (docs-only).
- Synthetic example copy only (Lincoln / Harborview / Ms. Rivera / Avery Quinn demo family).
- Token selfcheck: **8/8 pass** (`cd packages/ui && npm run test`).
- Delivery/backlog **not** modified.
- No push (D02).

Known limitations:
- Official vector SVG still welcome; raster official logo is present; slide-crop mark superseded for chrome.
- READY column blue uses existing `--rg-color-severity-info` / `--rg-color-signal-requested` `#4A6FA5` — not a new brand hex.
- Buttons / dialogs / form controls still deferred (listed under next design work).
- Parent delegation-create wizard matrix still deferred.
- **D07** offline authority still unresolved (unchanged).
- No visual screenshot review (docs-first; no app UI in this task).

Rollback: revert this commit; brand tokens + logo assets remain from prior main commits (`9df0b42`, `c51c332`, …).

Next owner: RG Coordinator — integrate/ff onto main when ready. Do not push (D02). Downstream: RG RCC / RG Teacher / RG Parent consume specs when implementing chrome.

Readiness stage: **specified** (component docs + a11y checks). Not implemented as React components, not simulated UI, not field-tested, not approved for a named environment.
