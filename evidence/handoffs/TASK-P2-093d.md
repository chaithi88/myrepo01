# TASK-P2-093d: Teacher docs, seed QR token removed

**Status:** DONE, committed locally on `task/P2-093d-teacher-docs-seed-token`. Base `584e84b` (P2-093c merged). Not pushed, not merged. Docs only, so no code or test changes.

## SHAs
- Docs: `b1d4ae1`
- Evidence/handoff: the commit that adds this file

## Changes
- `apps/teacher-web/README.md`:
  - Removed `qrOpaqueTokenJordan=<seed token>` from the Enhanced fixtures line.
  - Added "QR token entry (P2-093c)": the operator types or scans the opaque token from the delegate's pass (ParentView / delegate mobile web). Nothing is prefilled. The token survives board reload, re-snapshot and remount, and clears on a visit or school change.
  - Added "Dev-only demo helpers (OFF by default)": they need `NODE_ENV=development` (`next dev`) **and** `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1`. The button token comes from `NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN` in the operator's environment. The value is not written; get it from the pass or your local seed output (`qrOpaqueTokenJordan`).
- `apps/teacher-web/docs/TWO_MODE_CHECKLIST.md`:
  - Removed the token from the Enhanced fixtures row.
  - Added a "QR token" row describing the typed/scanned flow, and a short dev-helpers paragraph with the same rules as the README.

## rg (`evidence/test-runs/2026-10-25-p2-093d-teacher-docs/rg-seed-token.log`)
- `apps/teacher-web`, excluding `test/fixtures`: **0 hits**. Including fixtures: 1, which is `test/fixtures/seedQr.ts` (test-only, intended).
- `apps/teacher-mobile` and `apps/display`: 0 hits. They have no other docs mentioning the token.

## Mentions outside my paths (reported, not edited)
- `infra/DEMO_REFRESH_RUNBOOK.md:231`
- `services/cloud-api/README.md:181`
- `services/cloud-api/src/db/ids.ts:52` (the seed source of truth)
- `apps/delegate-web/src/api/seedIds.ts:11`
- `apps/delegate-web/test/mockClaimClient.test.ts:90`
- `evidence/`: 18 historical files, left as records

## Note on the P2-093c evidence
The repo `.gitignore` has `*.log`. My P2-093c evidence commit `6f52436` therefore committed only README.md, cleanup.txt, demo-ports-before.txt and next-output-seed-grep.txt. The 17 `*.log` files its README lists did not land in git. They still exist on disk in `/workspace/rideguard-wt-teacher-p2093c/evidence/test-runs/2026-10-25-p2-093c-teacher-cross-school-copy/`. They can be force-added in a follow-up, as P2-091s did; I have not done that here. This task's `rg-seed-token.log` was force-added.

## Evidence log backfill (follow-up commit)
- 62 `*.log` files that the root `.gitignore` (`*.log`) had kept out of git were backfilled across 7 folders: P2-085t, P2-085u, P2-085v, P2-093, P2-093b, P2-093c and display P2-098.
- They were scanned for secrets and redacted to `<redacted>` (12 redactions in 6 files), then force-added. See `evidence/test-runs/2026-10-25-p2-093d-teacher-docs/LOG-BACKFILL.md` for per-file counts.
- `.gitignore` was **not** changed. That rule is repo-wide and not mine to change.
- **Rule for future evidence:** run logs must be force-added (`git add -f <file>.log`) after a secret scan, or saved as `.txt`. Otherwise a plain `git add` silently drops them. After committing, check `git ls-files <folder> | grep -c '\.log$'` against the count on disk.
