# TASK-P2-078 evidence — Teacher checkpoint guardian arrival (Option A)

Run: 2026-10-15 CT, box. Worktree `/workspace/rideguard-wt-teacher-p2078`.
Base `a6110a43439a2d6c7ea3ea5e7a55ffac9c74a143` (main tip; P2-076 contracts on main).
Impl `4a734e2d7f5b682bcc8505619ad43c51b65489c4`.

| Check | Command | Result | File |
|---|---|---|---|
| Typecheck | `npm run typecheck -w @rideguard/teacher-web` | exit 0 | `typecheck.txt` |
| Unit | `npm test -w @rideguard/teacher-web` | **97/97** pass, 23 suites (85 prior + 12 new in `test/guardian-arrival.test.ts`, mocked client) | `unit.txt` |
| Next build | `npm run build -w @rideguard/teacher-web` | exit 0; `/`, `/classroom`, `/pickup` | `next-build.txt` |
| Integration (regression) | `test:integration` vs temp cloud-api `:4178` isolated sql.js | **6/6** pass (existing paths; no guardian-arrival live) | `integration-4178.txt` |
| P2-077 probe | `POST /v1/visits/{id}/guardian-arrival` on temp :4178 | **404** route not found | `guardian-arrival-probe-404.txt` |

**P2-077 (Backend) is NOT on main** (`docs/delivery/tasks.csv` status `assigned`; no `guardian-arrival` in `services/cloud-api/src`). Live guardian-arrival integration deferred until P2-077. Client is typed to P2-076 OpenAPI and unit-tested with a mocked fetch.

Ports 3002 and 4000 were not used. Temp API on 4178 only; killed and DB deleted. `services/cloud-api` not edited.
RG-016 and SEC-004 stay open.
