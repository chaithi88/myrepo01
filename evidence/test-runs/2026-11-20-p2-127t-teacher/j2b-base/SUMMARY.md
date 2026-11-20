# TASK-P2-091 e2e journey run

- Commit under test: `c2cc4f8ea3ea6eaea27a549e48f957d88f583cc1` (worktree HEAD `c2cc4f8ea3ea6eaea27a549e48f957d88f583cc1`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: http://localhost:3185 (next dev, NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185); browser {"channel":"chrome","version":"156.0.8078.47","display":":12","headless":false,"teacherBase":"http://localhost:3185"}
- Started: 11/20/2026, 03:18:05 CST; ended: 11/20/2026, 03:18:28 CST
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh c2cc4f8e J2B`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j2b_mwornmsd

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 6 | 1 | 0 | 3 | 10 |

## passed (6)

| step | title | note |
|---|---|---|
| J2B.00 | API: Avery creates a delegation for Jordan; delegate claim approve-access + mint presentation (the delegate pass token); Jordan ready_for_pickup | specs/09 delegation + delegate pass; OpenAPI createDelegation / approveClaimAccess / mintPresentation |
| J2B.01 | UI verifier (enhanced_verifier): /pickup Enhanced session; field EMPTY (no seed prefill); operator types the delegate token; field holds exactly that token | TASK-P2-093c handoff (no seed-token prefill; typed token survives remount); specs/05 operator-assisted token entry |
| J2B.02 | UI Validate -> valid: true, consumed: false, delegationId shown; API: delegation still active, not consumed (validate is read-only) | specs/05 (validate != consume); OpenAPI validateQrPresentation |
| J2B.03 | UI pickup staff (new browser context): type token, Validate, Reserve release, Commit consumption -> API delegation consumed with releaseCommitId; dismissal NOT handed_over | specs/05 (consume != physical); OpenAPI reserve/commit; specs/09 |
| J2B.04 | UI split ready-card (Continue to physical): Authorize enabled, Physical DISABLED before authorize | P2-097 (e); specs/05 l.24/ADR-008; TASK-P2-093b |
| J2B.05 | UI NEGATIVE: Authorize with only the seeded (pre-party) verification -> refused (browser saw 403 DRIVER_VERIFICATION_REQUIRED); Physical STAYS disabled; dismissal unchanged | TASK-P2-101 NF-10 (only a verification recorded at/after the committed party, naming it, counts; else 403 DRIVER_VERIFICATION_REQUIRED); OpenAPI authorizeHandoff P2-097b; TASK-P2-093b |

## failed (1)

| step | title | error | classification |
|---|---|---|---|
| J2B.06 | UI verifier (enhanced_verifier page from J2B.01/02): "Record driver verification" AFTER the commit -> "Driver verified"; a new verification row exists on the visit | locator.waitFor: Timeout 15000ms exceeded. \| Call log: \|   - waiting for getByRole('region', { name: 'Enhanced verifier panel' }).getByRole('button', { name: /^Driver verified$/ }) to be visible \|  | unclassified |

## skipped (0)

_none_

## not-run (3)

| step | title | note |
|---|---|---|
| J2B.07 | UI Authorize (retry in the same ready-card) -> API release_authorized with releaseCommitId = delegate consumption commit; Physical enabled | depends on failed step J2B.06 |
| J2B.08 | UI Confirm physical handoff -> API handed_over; delegation stays consumed | depends on failed step J2B.06 |
| J2B.09 | Cross-surface: Parent Today handed_over/completed; Teacher list = snapshot = RCC (state, version, releaseCommitId) | depends on failed step J2B.06 |

## Per journey

- J2B: db `rg_qa_p2091_j2b_mwornmsd`, API log `logs/api-J2B.txt`, 11/20/2026, 03:18:05 CST → 11/20/2026, 03:18:27 CST

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
