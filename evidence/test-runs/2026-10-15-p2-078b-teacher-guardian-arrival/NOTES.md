# TASK-P2-078b evidence — Teacher guardian arrival via listVisitStudentGuardians

Run: 2026-10-15 CT. Worktree `/workspace/rideguard-wt-teacher-p2078`.
Rebased onto main `74b73d823c67d85317eb05188f29f917e15e6b50` (P2-077 + P2-077b).
Impl `33cffb59f1c7b95807ad154750ea094fa26606ba`.

| Check | Command | Result | File |
|---|---|---|---|
| Typecheck | `npm run typecheck -w @rideguard/teacher-web` | exit 0 | `typecheck.txt` |
| Unit | `npm test -w @rideguard/teacher-web` | **99/99** pass | `unit.txt` |
| Next build | `npm run build -w @rideguard/teacher-web` | exit 0 | `next-build.txt` |
| Integration | `test:integration` vs temp cloud-api `:4179` (fresh sql.js; additive migrate incl. 0017; signed JWT; killed after) | **9/9** pass (6 prior + 3 guardian-arrival: list/restricted, fresh confirm Avery, ROLE_DENIED) | `integration-4179.txt` |

Demo ports 3002/4000 not used. `services/cloud-api` not edited.
Migration 0017 applied only on the isolated temp DB (sql.js additive path), not the demo DB.
RG-016 and SEC-004 stay open.
