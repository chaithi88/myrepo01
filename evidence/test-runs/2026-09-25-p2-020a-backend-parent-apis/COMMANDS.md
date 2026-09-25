# TASK-P2-020a test commands (America/Chicago)

Parent tip: `7a5b3e2b14792c15099427d0f3c5aaaa93eba579`
Branch: `task/P2-020a-backend-parent-apis`
Worktree: `/workspace/rideguard-wt-backend-p2020a`

```bash
cd /workspace/rideguard-wt-backend-p2020a
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run typecheck -w @rideguard/cloud-api
npm test
node --import tsx --test services/cloud-api/test/parent-apis-p2-020a.test.ts
```

## Results (2026-09-25 ~16:19 CDT)

| Suite | Tests | Result |
|-------|------:|--------|
| `@rideguard/domain` | 24 | PASS |
| `@rideguard/device-adapters` | 19 | PASS |
| `@rideguard/cloud-api` | 123 | PASS (includes 15 P2-020a) |
| Focused `parent-apis-p2-020a.test.ts` | 15 | PASS |

Artifacts: `npm-test-full.txt`, `parent-apis-p2-020a.txt`
