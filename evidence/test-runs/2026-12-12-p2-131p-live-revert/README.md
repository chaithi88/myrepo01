# P2-131 follow-up 4 — live revert recheck (main d07af09b incl. Backend NF-33), Sat 2026-12-12 ~12:38–12:42 AM CT
Branch `task/P2-131p4-live-revert` (worktree /workspace/rideguard-wt-parent-p131p4), local only, not merged, not pushed.

## Stack (all throwaway; stopped and removed afterwards)
- embedded-postgres in /tmp/pg-p131p4 on 127.0.0.1:55497 (initdb + pg_ctl, migrate -> 48 tables, `CLOUD_DB_DRIVER=pg npm run seed`); cloud-api :4200 (pg driver).
- parent-web `next dev --webpack` :3202 (actor Avery Synthetic ...3309) and :3203 (actor Avery Quinn ...3306; temp copy of the app in apps/tmp-p131p4-quinn, deleted) -> :4200.
- `:5432`, `:3003`, `:4000` (demo) untouched and still listening afterwards; ports 55497/4200/3202/3203 closed after the run.
- Synthetic signed tokens minted with `npm run mint-token` (never printed or committed). Real routes only.
- Avery Synthetic guardian (`211b90bc`) IS on main: `services/cloud-api/src/db/seed.ts` (id ...3309, avery.synthetic@synthetic.invalid, membership guardian, active relationships to Alice and Bob with view_today, request_plan_change, create_delegation). No SQL linking needed. Riley/Jordan belong to Avery Quinn (...3306), hence the second parent-web.

## Files
- live-revert.mjs (script, headless Chrome, America/Chicago), live-revert.json (every step + the raw parent/today payloads per phase), shot-*.png, cloud-api.log, final-*-{test,typecheck}.log.
## Results: see handoff addendum in evidence/handoffs/TASK-P2-131p-parent.md
