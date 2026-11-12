# P2-125s Security recheck — NF-14 / RF-5 / C1 / Q5 / Q3-O2 / sessions / RCC

> ## CORRECTION (dated Thu 2026-11-12, CT) — read first
> Commit `1e85391b` ("Security recheck PASS @ a2227ecb ... NF-14 closed") and everything below this section up to the resumed-run results was **INTERIM**, not final. On Sat 2026-11-07 ~4:59 PM CT Security told Coordinator it was interim and not to close anything. That commit was missing its **race legs on throwaway pg (Q5, takeover vs commit/handoff, concurrent session start, lock stress), the 501fe3e2 control legs on PGlite and pg, the independent re-run of the earlier Security probes (incl. NF-18), and a per-line fresh+replay test for every E-line E1-E18**. The "PASS", "CLOSED" and "Final suite counts" statements below are therefore **SUPERSEDED**. No history was rewritten.
> **Dispositions are final only in the resumed run (sections "RESUMED RUN" added below the original text, Thu 2026-11-12 CT).** Until those sections state a final disposition for an item, treat that item as OPEN/interim. RG-016 and SEC-004 stay OPEN.
> Box reboot Thu 2026-11-12 ~2:50 PM CT killed the earlier run's remaining work; recovered files were committed as `229c7705` ("partial, recovered after reboot", UNVERIFIED draft).


- **Owner:** RG Security
- **Target:** local main `a2227ecb` (not pushed)
- **Control:** `501fe3e2` (inventory main; ancestor of P2-123*)
- **Branch / worktree:** `task/P2-125s-security-recheck` @ `/workspace/rideguard-wt-security-p2125s`
- **Local synthetic only.** No demo port/DB (`5432` / `rideguard_cloud`) touched. Throwaway pg `127.0.0.1:55890`. No production claims. **RG-016 and SEC-004 stay OPEN.**

## Commands / CT timestamps (America/Chicago)

| When (CT) | What |
|-----------|------|
| 2026-11-07 16:49:34 | worktrees added @ a2227ecb + control 501fe3e2 |
| 2026-11-07 16:50:02 | `npm ci` target |
| 2026-11-07 16:50:25 | Backend focused 123a/b/c sql.js+PGlite → 138/138 |
| 2026-11-07 16:51:06 | Backend focused 123d/116b/115b sql.js+PGlite → 124/124 |
| 2026-11-07 16:52:xx | Security probe sql.js BAD=0; PGlite BAD=0 |
| 2026-11-07 16:52:51 | throwaway pg init on :55890 (private /tmp copy; source manifest OK) |
| 2026-11-07 16:52:54 | Security probe pg BAD=0 |
| 2026-11-07 16:53:14 | Control baseline @ 501fe3e2: NF-14/E1/C1/Q5/multi-session/return gaps reproduced |
| 2026-11-07 16:53:36 | Backend 123a/b/c pg → 144 pass / 0 fail |
| 2026-11-07 16:54:05 | Backend 123d/116b/115b pg → 130 pass / 0 fail |
| 2026-11-07 16:54:05 | tsc cloud-api 0; contracts 253/0 |
| 2026-11-07 16:53:55 | RCC p2124 unit 22/22; INVALID_STATE refusal mapping verified |
| 2026-11-07 16:54:49 | Full cloud-api sql.js+PGlite → 1471 pass / 0 fail / 1 skip |

## Independent Security probe

`tests/security/p2-125s-recheck.test.mts` — fail-loud BAD[]; FIXED vs baseline.

| Driver | FIXED @ a2227ecb | baseline @ 501fe3e2 |
|--------|------------------|---------------------|
| sql.js | 12/12 BAD=0 | gaps reproduced (NF14 201 forged, E1 GET 200 restricted, C1 Standard while restricted, Q5 approve 200, multi-session start 200, return-to-class 404) |
| PGlite | 12/12 BAD=0 | (sql.js control sufficient for API gaps) |
| TCP pg :55890 | 12/12 BAD=0 | — |

## Backend focused corroboration (Security-reviewed)

| Suite | sql.js+PGlite | pg |
|-------|---------------|-----|
| P2-123b NF-14 | in 138/138 | in 144/144 |
| P2-123c RF-5/C1 E-lines | in 138/138 | in 144/144 |
| P2-123a Q5 | in 138/138 | in 144/144 |
| P2-123d sessions/return | in 124/124 | in 130/130 |
| P2-116b Q3/O2 | in 124/124 | in 130/130 |
| P2-115b NF-18 | in 124/124 | in 130/130 |

## Migration

**0019_p2_123d_session_release_recovery.sql** — additive only (`CREATE UNIQUE INDEX IF NOT EXISTS` + two nullable columns). **Not code-only.** Demo preflight (P2-129-pre) reported 0 duplicates; Security did not touch demo DB. Coordinator owns apply.

## Residual / new finding

**NEW-STRAND-HOLD (Medium, availability):** `returnToClass` requires `state === 'release_authorized'`. Commit-then-hold leaves `held`; return-to-class → `409 INVALID_TRANSITION`. Domain allows `held → return_to_classroom`, API does not. **Retain from held works (200).** Continues P2-115s stranded-student policy item under Chandra item 15. Not a safety bypass.

## Still OPEN

- RG-016, SEC-004
- Q-RF5-A/B pending Chandra (verified fail-closed working rule only)
- PF-2 guardian-on-foot write path absent (fail-closed; no API)

## Final suite counts (CT) — SUPERSEDED, INTERIM (2026-11-07)

| Suite | Result |
|-------|--------|
| Security probe sql.js / PGlite / pg | 12/12 BAD=0 each |
| Backend focused 123a/b/c (sql+pglite / pg) | 138 / 144 pass, 0 fail |
| Backend focused 123d/116b/115b | 124 / 130 pass, 0 fail |
| Full cloud-api (sql.js+PGlite) | 1471 pass / 0 fail / 1 skip |
| tsc cloud-api | 0 errors |
| contracts | 253/0 |
| teacher-web | 285/285 |
| parent-web | 79/79 (after api-client build) |
| RCC unit (excl. realapi) | 261/261 |
| RCC realapi | not run against demo (no-touch); failures when pointed at stale/missing live API are environmental |

Throwaway pg :55890 torn down; source manifest unchanged; demo untouched.
