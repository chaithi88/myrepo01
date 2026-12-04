# P2-131p evidence (base main d15d9b75; parent-web only)
Throwaway only: sql.js in-memory cloud-api :4198 (throwaway-api.mts, synthetic seed), parent-web `next dev --webpack -p 3199`
(NEXT_PUBLIC_API_MODE=cloud NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4198), headless Chrome, device zone Asia/Tokyo.
Demo :3003/:4000 and the :5432 DB untouched. Both throwaway servers stopped afterwards.
- live-p2-131p.mjs / live-p2-131p.json: part 1 = REAL server response (no `otherMethod`, P2-131b not on main) → no disposition badge,
  existing badges unchanged, no non-GET requests, 0 page errors. Part 2 = browser-level MOCK (test double, NOT proof that P2-131b is live):
  /v1/parent/today fulfilled with contract-shaped children plus leaking keys (recordedByName/staffName/reason/note) → Absent/Bus/Walker
  badges, Retained/Expected show none, leak strings absent from the DOM, no inputs/forms, only the 2 pre-existing card buttons.
- Setup: `npm ci --no-audit --no-fund` (root) and in infra/tcp-postgres; `npm run build -w @rideguard/{domain,api-client,ui,device-adapters}`.
- Suites: see handoff (final results recorded in final-*.log).
