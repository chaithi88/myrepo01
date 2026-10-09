# Security bypass test on 6b4716f (P2-042f + contract P2-041e) — NOT the final tip

- Product commit run: `6b4716f21ad98071e96501f2f6f838994482fb85` (`git rev-parse HEAD` at suite time, 2026-10-09T12:56:56-05:00, `logs/bypass-6b4716f-rev-parse.txt`). Not final: Backend P2-042g (pglite) is still pending.
- Worktree: detached `/workspace/rideguard-wt-qa-p2045-6b47` at 6b4716f. `npm ci` + builds (domain, device-adapters, api-client, ui, edge, cloud-api) clean (`logs/bypass-6b4716f-install-build.txt`; package-lock unchanged vs f3b249e).
- Test: `tests/acceptance/p2-045/disassociation-bypass.test.ts` + `harness.ts` copied byte-for-byte from `task/P2-045-qa-closure-verify` (c35258a), uncommitted in that worktree. **No test change.**
- Contract check: P2-041e changed `VISIT_DISASSOCIATED` to be keyed on a recorded disassociation (was "disassociated and has no vehicle or family") and added `VISIT_ALREADY_BATCHED` on `POST /batches` (RG016 error table; OpenAPI createBatch/stageBatch/authorizeBatchExit). Both keep or tighten this test's oracles (409 VISIT_DISASSOCIATED on create/stage/authorize-exit, no signal command; rejected 409 writes nothing), so no oracle change was needed.
- Driver: default sql.js (harness forces `driver: 'sqljs'`), fresh file under `db/` (untracked), port 127.0.0.1:4073, AUTH_MODE=signed-synthetic.

Command (from the 6b47 worktree):
```bash
P2045_EVIDENCE_DIR=$PWD/evidence/test-runs/2026-10-09-p2-045-6b47 P2045_BYPASS_PORT=4073 AUTH_MODE=signed-synthetic \
  node --import tsx --test tests/acceptance/p2-045/disassociation-bypass.test.ts
```

## Result: passed 7/7 (0 fail, 0 skipped)
| Step | Expected | Actual on 6b4716f | f3b249e (for comparison) |
|---|---|---|---|
| (1) disassociate via mismatched_tag_plate | 200, disassociated, case open with visitDisassociation | 200, vehicleId null — passed | passed |
| (1b) control: batch before any 409 | 409 VISIT_DISASSOCIATED | 409 VISIT_DISASSOCIATED — passed | passed |
| (2) visit resolve + exception resolve rejected, nothing written | 409 + 409, visit row unchanged | 409 INVALID_TRANSITION + 409 STALE_VERSION; vehicle_id/family_id stay null — passed | failed (re-linked to vehicle …6601 / family …5501) |
| (3a) POST /batches | 409 VISIT_DISASSOCIATED | 409 VISIT_DISASSOCIATED — passed | failed (201) |
| (3b) POST /batches/{id}/stage | 409 VISIT_DISASSOCIATED | 409 VISIT_DISASSOCIATED (test-inserted locked batch, since API correctly refused to batch) — passed | failed (200) |
| (3c) POST /batches/{id}/authorize-exit | 409 VISIT_DISASSOCIATED | 409 VISIT_DISASSOCIATED — passed | failed (200) |
| (4) no signal command | 0 for session, total unchanged | 0 / 0 — passed | failed (1) |

Logs: `logs/bypass-6b4716f-test.txt`, `logs/bypass-6b4716f-results.jsonl`.
Only the bypass test was run on 6b4716f; every other result in SUMMARY.md is still f3b249e-only.
G1 not expanded; RG-016 and SEC-004 open; userOakRcc not touched; demo ports and 5432 untouched; no product code changed.
