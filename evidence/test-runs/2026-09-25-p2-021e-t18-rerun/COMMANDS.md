# Commands — P2-021e T18 focused re-run (RG QA)

Worktree: `/workspace/rideguard-wt-qa-p2021`
Branch: `task/P2-021-integrated-qa`
Tip under test: `a1bf22002437b7afa5cefb4de934d897a0ad1650`

```bash
cd /workspace/rideguard-wt-qa-p2021
git reset --hard a1bf22002437b7afa5cefb4de934d897a0ad1650
git rev-parse HEAD   # must start with a1bf220

npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/api-client
npm run build -w @rideguard/edge
npm run build -w @rideguard/cloud-api

# Default signed-synthetic — do NOT set AUTH_MODE=legacy-user-id
unset AUTH_MODE
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts

# Optional mini-matrix (inject only)
node --import tsx --test tests/acceptance/hold-retain-snapshot.test.ts
node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts
node --import tsx --test tests/acceptance/t08-partial-pickup.test.ts
node --import tsx --test tests/acceptance/priority-failures.test.ts
node --import tsx --test tests/security/parent-delegate-authz.mjs
node --import tsx --test tests/security/attack-fixtures.test.ts
node --import tsx --test tests/simulation/reconnect-no-replay.test.ts
```

Jordan / Teacher Enhanced browser smoke: **not-run** (multi-service setup expensive for focused re-run).
