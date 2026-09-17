# RideGuard Standard-slice catalog (T01–T16)

Owner: RG QA (independent). Synthetic Oakridge/Pinecrest data only.  
Stage: **simulated** (not bench/field/production). G1 not claimed complete.

Status values: `passed` | `failed` | `blocked` | `not-run`  
Evidence: `evidence/test-runs/2026-09-17-w1-010-qa-standard/` (exit 0 acceptance+simulation after dist build)

| ID | Title | Setup | Action | Expected | Prohibited side effects | Requirement IDs | Owner | Status |
|----|-------|-------|--------|----------|-------------------------|-----------------|-------|--------|
| T01 | Standard single child happy path | Oakridge STANDARD session; Alice + vehicleOak | session→visit→batch stage→handoff→authorize-exit | handed_over; exit_authorized; releaseCommitId present; no driver verification required | No bay fields; staging≠handoff; no second handoff commit | INV-01, INV-05, INV-06, INV-12; PRD-002 | RG QA | passed |
| T02 | Enhanced registered driver | — | — | — | — | INV-04 | RG QA | not-run |
| T03 | Enhanced delegate | — | — | — | — | INV-02, INV-04 | RG QA | not-run |
| T04 | Siblings across classes | — | — | — | — | INV-01 | RG QA | not-run |
| T05 | Complete carpool approvals | — | — | — | — | PRD-008 | RG QA | not-run |
| T06 | Missing guardian approval | — | — | — | — | PRD-008 | RG QA | not-run |
| T07 | Revoked carpool student | — | — | — | — | INV-11 | RG QA | not-run |
| T08 | Partial pickup retained sibling | — | — | — | — | INV-01, INV-07 | RG QA | not-run |
| T09 | Unknown RFID | SIMULATED unknown credential | ingest observation | needs_resolution / no auto-authorize | No release_commit; autoAuthorize=false | INV-08, INV-12 | RG QA | not-run |
| T10 | RFID/LPR conflict | identification-conflict fixture | batch ingest | associationConflict; needs_resolution | Never auto-authorize release | INV-08 | RG QA | not-run |
| T11 | Unreadable plate | — | — | — | — | — | RG QA | not-run |
| T12 | Duplicate tag observations | deviceId+deviceSequence replay | POST /v1/observations twice | duplicate:true; same receipt/visit; visit count=1 | No duplicate visit / no state regress | INV-08 | RG QA | passed |
| T13 | Vehicle returns | — | — | new visit, not regress prior | — | INV-08 | RG QA | not-run |
| T14 | Lane change / overtake | — | — | — | — | — | RG QA | not-run |
| T15 | Missed exit sensor | missed-exit-feedback fixture | signal feedback timeout | unverified→failed; not silent success | Timeouts never auto-green | INV-10 | RG QA | not-run |
| T16 | Stale display | — | — | UI must not show success before durable outcome | — | INV-12 | RG QA | not-run |

## Priority failure / reconnect cases (W1-010)

| Case | Suite | Status |
|------|-------|--------|
| Duplicate arrival/observation (INV-08) | `tests/acceptance/priority-failures.test.ts` (+ T12) | passed |
| Wrong school / tenant scope (INV-03) | `tests/acceptance/priority-failures.test.ts` | passed |
| Stale version denial (VERSION_CONFLICT) | `tests/acceptance/priority-failures.test.ts` | passed |
| Blocked/held denial | domain RELEASE_HOLD + BAY_FORBIDDEN in priority-failures | passed (hold HTTP API not on tip; domain oracle used) |
| Reconnect without stale/expired command replay (INV-09/10) | `tests/simulation/reconnect-no-replay.test.ts` + stale-command fixture | passed |

Runnable commands:
```bash
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters
node --import tsx --test tests/acceptance/*.test.ts
node --import tsx --test tests/simulation/*.test.ts
```
