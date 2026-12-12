# P2-131 follow-up 5 — short live Parent rerun on main d9ec4c6e (Backend c4), Sat 2026-12-12 ~1:17–1:20 AM CT
Branch `task/P2-131p5-c4-rerun` (worktree /workspace/rideguard-wt-parent-p131p5), local only, not merged, not pushed. Base d9ec4c6e includes 1587ac88 (follow-up 4).

## Stack (throwaway; stopped and removed afterwards)
- embedded-postgres in /tmp/pg-p131p5 on 127.0.0.1:55498 (migrate -> 48 tables, seed); cloud-api :4201 (pg driver).
- parent-web `next dev --webpack` :3204 (Avery Synthetic ...3309: Alice, Bob) and :3205 (Avery Quinn ...3306: Jordan, Riley; temp copy apps/tmp-p131p5-quinn, deleted).
- :5432 / :3003 / :4000 (demo) untouched and still listening afterwards; 55498 / 4201 / 3204 / 3205 closed after the run.
- Synthetic signed tokens (mint-token), never printed or committed. Real routes only.

## Files
- c4-rerun.mjs / c4-rerun.json / shot-*.png: Parent flow (baseline, record absent/bus/walker, school_admin revert, authz, leaks, page-load writes).
- c4-terminal-probe.mjs / c4-terminal-probe.json: Jordan car visit + handoff on a cancelled visit in a Standard and an Enhanced session (future school dates, so today's Parent view is unaffected). Observation only.
- cloud-api.log, final-*-{test,typecheck}.log.
Results: see the follow-up 5 addendum in evidence/handoffs/TASK-P2-131p-parent.md.
