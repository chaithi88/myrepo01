# TASK-P2-050 evidence — TeacherView hold reason / disposition after refresh

Run: 2026-10-09 ~14:37 CT, box, Node v20.19.2. Worktree `/workspace/rideguard-wt-teacher-p2050`.
Base `1a47a2f` (main at start). Impl `ea580c3`.

| Check | Command | Result | File |
|---|---|---|---|
| Typecheck | `npm run typecheck -w @rideguard/teacher-web` | exit 0 | `typecheck.txt` |
| Unit | `npm test -w @rideguard/teacher-web` | 62/62 pass, 10 suites, 0 fail (46 prior + 16 new in `test/hold-reason.test.ts`) | `unit.txt` |
| Next build | `npm run build -w @rideguard/teacher-web` | exit 0; `/`, `/classroom`, `/pickup` static | `next-build.txt` |

Not run: `test:integration` (needs cloud-api on :4000; not started, not called). The shared :3002 process was not touched (`next build` does not start a server).
Server shape was proven from source only. See `evidence/handoffs/TASK-P2-050.md` for the file and line references.
