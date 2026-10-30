# P2-109c — code-only demo restart to e87e7be9 (2026-10-30, Coordinator GO 3:58 PM CT)

- **Serving code:** `/workspace/rideguard-wt-devops-p2109c-serve`, detached at **e87e7be9** exactly (`git worktree add --detach`).
- **Evidence and docs:** `/workspace/rideguard-wt-devops-p2109c`, branch `task/P2-109c-code-restart`, based on main **9988b283** (merge-ready).
- **Why two worktrees:** main 9988b283's product tree differs from e87e7be9 outside evidence/docs. The extra main files include contracts
  fixtures (visitid mixed/upper-case errors, validate-qr-request lower/mixed/upper), `openapi.yaml`, `validate-schemas.mjs`, and tests
  (acceptance p2-108f, parent-enhanced priority-negatives and t17-t23-protocol). Serving from main would not be e87e7be9 exactly.
- **Diff check:** `git diff --name-only efce4fd e87e7be9` has no migrations, `database/` or seed files. See `run/` and `diff-efce4fd-e87e7be9.txt`.
- **Replaced:** P2-109b processes from `/workspace/rideguard-wt-devops-p2109b` (efce4fd). Postgres 38233 was not touched.
- **Backup:** `/workspace/rideguard-backups/2026-10-30-p2-109c-restart/` (read-only pg_dump, SHA256SUMS).
- **Steps:** `restart.sh base|plan|restart|verify`, adapted from P2-109b (W = serve worktree, EV = this dir). Agent env vars were cleared for
  npm ci and starts, so no AGENTS.md/CLAUDE.md appears in apps/. `next-env.d.ts` was reverted in the serve worktree after start.
- **DEMO_SCRIPT.md:** NF-17 "still green" caveat removed; WRONG_SCOPE copy and the visitId 422 added.
