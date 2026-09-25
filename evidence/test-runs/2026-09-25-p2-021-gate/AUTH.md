# AUTH — TASK-P2-021 gate (tip 30aa595)

- Default: `AUTH_MODE=signed-synthetic` (omit env).
- Acceptance inject helpers mint HS256 Bearer via `mintSyntheticToken`.
- Live apps: teacher/parent/rcc pointed at fresh sqljs `CLOUD_SQLITE_PATH=…/rideguard-qa-p2021-gate.sqlite` on `PORT=4010`.
- Never used stale teacher-enhanced `:4000` @ `330a2a1`. Foreign `:4000` (other worktree) left untouched.
- `AUTH_MODE=legacy-user-id` not used for this gate.
