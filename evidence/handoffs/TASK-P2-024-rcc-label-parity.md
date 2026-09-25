# TASK-P2-024 RCC label parity follow-up

- Parent reference: tip `25361fd` (`task/P2-020-parent-completion`), whose `parentViewDismissalLabel` defines the shared chips.
- RCC follow-up branch: `task/P2-024-rcc-label-parity`, based on current `main` tip `857d95d`.
- `domainOutcomeLabel` now uses exact Parent strings for the three shared domain states:
  - `ready_for_pickup` → **Ready for pickup**
  - `release_authorized` → **Release authorized**
  - `handed_over` → **Handed over**
- Broad RCC labels remain secondary: **Pickup in progress** / **Completed**.
- Teacher tip `af11323` still documents the longer **Authorized release** / **Physical handoff confirmed** phrasing in its demo evidence, but the underlying domain statuses are the same (`release_authorized` / `handed_over`).
- Verification: `npm test -w @rideguard/rcc` — PASS (7 files, 44 tests); `npm run build -w @rideguard/rcc` — PASS.

Implementation commit is the tip of this local branch; no push performed.
