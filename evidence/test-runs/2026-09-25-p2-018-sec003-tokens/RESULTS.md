# TASK-P2-018 test results (local)

Date: 2026-09-25 (America/Chicago)

```
npm test
```

| Workspace | tests | pass | fail |
|-----------|-------|------|------|
| @rideguard/domain | 24 | 24 | 0 |
| @rideguard/device-adapters | 19 | 19 | 0 |
| @rideguard/cloud-api | 108 | 108 | 0 |

cloud-api includes focused suite `signed-synthetic-auth-p2-018.test.ts` (7 cases).

Also: `npm run typecheck -w @rideguard/cloud-api` PASS; domain + device-adapters build PASS.
