# P2-061s security re-check — test runs (NEW-4 / NEW-5 / NEW-6)

Reviewed tips (main):
- **Final: `af41ae3a788dc06cf48000828865438f1f2c679b`** (board tip after P2-061b merge `7a7ef42`). **P2-061b IS included.**
- Earlier pass: `4512fa1c178fe1894ffc8fcc0dfb37e3620a908e` (P2-061 merge `14dde57`, no P2-061b). Those logs are kept in `at-4512fa1/`.
  `4512fa1..af41ae3` changes only `dismissalService.ts` (hold staff-id code) + P2-061b test/evidence, so everything was re-run on `af41ae3` anyway (cheap).
Every log starts with `# reviewed=<hash> ...`. Synthetic/local only. No G1. RG-016 and SEC-004 NOT closed.

## Drivers
| Driver | How |
|---|---|
| sql.js | in-process; NEW-5 probe + full cloud-api `npm test` |
| PGlite | `pgliteMemory`; NEW-5 probe + full `npm test` |
| TCP Postgres 18.4 | throwaway `initdb`/`pg_ctl` (embedded-postgres binaries), `127.0.0.1:55872`, temp dir in `/tmp`, random password in a 0600 file outside the repo (never logged, deleted at teardown); per-file DB `rg_sec_p2061s_<uuid>` via QA `tests/acceptance/tcp-pg-harness.ts`, dropped after. NEW-4/NEW-6 concurrency (12 rounds each), NEW-5, P2-058s D-1 regression probe |

NEW-4/NEW-6 concurrency tests are real parallel HTTP requests (`Promise.all` of `app.inject`) against the pg pool; they are skipped on sql.js/PGlite (single connection, no real concurrency).

## Guard (never 5432 / rideguard_cloud)
`pg-env.sh` → `PRECONNECT-GUARD` line (`pg-preconnect-guard.log`, repeated at the top of each pg log); `probe-db.mts` refuses 5432/rideguard_cloud before import; QA harness `guardAdminUrl` + post-open checks → `pg-guard.jsonl` (password masked). Probe also asserts `inet_server_port()!=5432` and db name. Teardown: `pg-teardown.log` (no 5432 listener before or after).

## Files
`probe-p2061s.test.mts` (new), `probe-p2058s-d1-regress.test.mts` (P2-058s probe, root path changed only), `probe-db.mts`, `pg-env.sh`;
logs `probe-p2061s-{sqljs,pglite,pg}.log`, `probe-p2058s-d1-regress-pg.log`, `npm-test-{sqljs,pglite}.log`, `tsc-cloud-api.log`.

## Re-run
`source pg-env.sh && cd services/cloud-api && PROBE_DRIVER=pg PROBE_ROUNDS=12 node --import tsx --test <dir>/probe-p2061s.test.mts`

## Known probe strictness (not product failures)
- `probe-p2061s` NEW-6 counts a round as "FAIL" when a loser gets 409 `PROPOSAL_SUPERSEDED` instead of `STALE_VERSION`. Task criterion is "no 500, losers 409" → PASS. See handoff.
- `probe-p2058s-d1-regress` item5 fails exactly as on P2-058s (pg accepts upper-case / trailing-space form of a *valid* staff uuid on hold and stores the canonical id). Pre-existing, unchanged, not in P2-061 scope.
