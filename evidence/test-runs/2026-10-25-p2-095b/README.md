P2-095b live evidence (base 51f7956). Throwaway only: sql.js in-memory cloud-api (:4195 Chicago, :4196 SCHOOL_TZ=Pacific/Kiritimati),
delegate-web `next dev --webpack -p 3196` with NEXT_PUBLIC_API_MODE=cloud. Synthetic claims: synth-claim-p2095b-valid / -denied (+ seed synth-claim-jordan).
- throwaway-api.mts: `cd services/cloud-api && PORT=4195 [SCHOOL_TZ=..] npx tsx ../../evidence/test-runs/2026-10-25-p2-095b/throwaway-api.mts`
- live-delegate-pass.mjs <apiPort> <deviceTz>: valid/denied/invalid pass DOM + raw /v1/claims fields
- live-seed-multiday.mjs <apiPort> <deviceTz>: multi-day window render (before/after fix)
