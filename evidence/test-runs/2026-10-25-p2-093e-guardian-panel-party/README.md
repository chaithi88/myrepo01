# P2-093e evidence: the guardian pickup panel checks the party (QA P2-091 O-5)

Base: main 8a0ee9e. Code commit: b4e697e. Run on 2026-10-25, around 15:40 CT. Synthetic data only.

All logs are saved as `.txt`, so `*.log` is not ignored and no force-add was needed. They were secret-scanned before committing:
- **Scan patterns:** eyJ JWT, Bearer tokens, DB URLs with userinfo, passwords, and the HMAC default key.
- **Redactions:** 8 shortened seed Bearer JWTs were set to `<redacted>`, 4 in each `seed-*.txt`.
- **Rescan:** 0 hits. The remaining "Bearer" matches are test names, and the migrate URL is already masked as `***`.

| File | What | Result |
|---|---|---|
| typecheck.txt | `npm run typecheck -w @rideguard/teacher-web` | exit 0 |
| unit.txt | `npm test -w @rideguard/teacher-web` | 270/270 pass, 0 fail (49 suites) |
| unit-base.txt | same, with the changes stashed (8a0ee9e) | 255/255 pass |
| build.txt | `npm run build -w @rideguard/teacher-web` (Next 16.3.5) | build=0 |
| live.txt | `test:integration` → API 127.0.0.1:4495, DB p2093e_live | 15/15 pass, 0 skipped |
| guardian.txt | `test:integration:guardian` → API 127.0.0.1:4496, DB p2093e_guardian | 21/21 pass, 0 skipped |
| migrate-*.txt, seed-*.txt | fresh DBs on throwaway PG 127.0.0.1:55293 (infra/tcp-postgres binaries) | exit 0 |
| api-4495.txt / api-4496.txt | temp cloud-api servers (`persistence:"pg"`) | started, then killed |
| pg-server.txt | throwaway PG server log | started, then stopped; data dir removed |
| ports-before/after.txt | demo 3002/4000/5432 (PIDs 36212/36168/34180) | same before and after; temp ports free after |

## Live delegate check (live.txt, `P2093E_LIVE`)

The test ran a delegate handoff: validate×2, then reserve, commit, authorize and physical. It then took the server dismissal and the panel's own GET (`listVisitStudentGuardians`) and fed them through `guardianPanelView`. Result:

```
{"dismissalState":"handed_over","hasReleaseCommitId":true,"partyRecorded":"delegate","viewKind":"delegate","doneSteps":[],"recover":null,"stateOnlyWouldMarkDone":true}
```

`stateOnlyWouldMarkDone:true` means this is exactly the O-5 input: the old logic, which looks only at dismissal state, would have shown steps 2–5 as done.

## Live guardian check (guardian.txt)

The guardian path still shows its steps as complete:
- **N2 reload during release_authorized:** with `partyRecorded:"guardian"` taken from the server, the view has `recovered:true`, arrival/reserve/commit/authorize done, and physical enabled.
- **After handed_over:** all 5 steps done and nothing enabled.
