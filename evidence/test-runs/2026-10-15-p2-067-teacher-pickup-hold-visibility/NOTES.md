# TASK-P2-067 evidence — TeacherView pickup Hold status visibility

Run: 2026-10-15 CT, box, Node v20.19.2. Worktree `/workspace/rideguard-wt-teacher-p2067`.
Base `86e6093ab209b93b2565074da5efd449c3e3200e` (main tip; P2-060 merged earlier as be3adc5).
Impl `80559aa3826e46959ae1c36152e4d6195382a15f`.

| Check | Command | Result | File |
|---|---|---|---|
| Typecheck | `npm run typecheck -w @rideguard/teacher-web` | exit 0 | `typecheck.txt` |
| Unit | `npm test -w @rideguard/teacher-web` | **85/85** pass, 17 suites, 0 fail (72 prior + 13 new in `test/pickup-hold-visibility.test.ts`) | `unit.txt` |
| Next build | `npm run build -w @rideguard/teacher-web` | exit 0; `/`, `/classroom`, `/pickup` static | `next-build.txt` |
| Integration | `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4167 npm run test:integration` vs temp cloud-api on :4167 (isolated sql.js `/tmp/p2067/teacher-it.sqlite`; signed-synthetic JWT; server stopped and DB deleted after) | **6/6** pass, 0 skipped | `integration-4167.txt` |

Ports 4000 and 3002 were not used by this task (shared listeners may exist; not called). `services/cloud-api` was not edited.
