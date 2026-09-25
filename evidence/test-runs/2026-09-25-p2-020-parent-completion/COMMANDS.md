# P2-020 Parent completion — verification commands

```bash
cd /workspace/rideguard-wt-parent-p2020
git rev-parse HEAD
git merge-base --is-ancestor 5a5f844 HEAD && echo rebased_on_5a5f844

npm run typecheck -w @rideguard/parent-web
npm run typecheck -w @rideguard/delegate-web
npm test -w @rideguard/parent-web

# tip cloud-api on :4000 (AUTH_MODE=signed-synthetic default)
CLOUD_API_URL=http://127.0.0.1:4000 node --import tsx apps/parent-web/test/live-smoke-p2-020.ts
```

Expected: typechecks PASS; parent-web tests 17 PASS; live smoke prints `PARENT_P2_020_LIVE_SMOKE_OK`.
