# TASK-P2-021b test commands

Parent base: `eea543972c8482d8eb416be1dd67dfd111ae84ee` (`eea5439`)
Impl: `79b56894eedf66f06e191d00516e835023d95c66` (`79b5689`)
Worktree: `/workspace/rideguard-wt-backend-p2021b`
Branch: `task/P2-021b-sse-live-read-roles`
When: 2026-09-25 16:24:29 CDT (America/Chicago)

```bash
cd /workspace/rideguard-wt-backend-p2021b
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run typecheck -w @rideguard/cloud-api
cd services/cloud-api && node --import tsx --test test/sse-live-read-roles-p2-021b.test.ts
cd services/cloud-api && node --import tsx --test test/live-freshness-w1-017.test.ts
cd /workspace/rideguard-wt-backend-p2021b && npm test
```

Results:
- focused P2-021b: **6/6 pass**
- live-freshness W1-017 regression: **4/4 pass**
- `npm test`: domain **24** + device-adapters **19** + cloud-api **129** (all pass)
- cloud-api typecheck: PASS
