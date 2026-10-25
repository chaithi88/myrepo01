# P2-103q: p2-045 disassociation-bypass (3b) update for P2-103 / contract 11e0899

- Base: main 75b8c78 (Backend P2-103). Worktree /workspace/rideguard-wt-qa-p2103q, branch task/P2-103q-disassoc-fix. Run Oct 25 2026, ~4:05 PM CT.
- Why: P2-103 makes stageBatch return 422 VALIDATION for empty, missing or duplicate studentIds, before any batch lookup (contract 11e0899, P2-097g). (3b) sent `studentIds: []` and so no longer reached the disassociation guard.
- Change: (3b) now sends a real, well-formed student id (`IDS.studentAlice`). The assertion is unchanged: 409 VISIT_DISASSOCIATED.
- New (3b-422): `studentIds: []` gives 422 VALIDATION, and the batch row is unchanged.

| Run | Driver | Result |
|---|---|---|
| disassociation-bypass.test.ts | sqljs | passed 8/8 (incl. 3b, 3b-422) |
| full acceptance (12-file canonical list, P2080_DRIVERS=sqljs) | sqljs | passed 128/128 (127 + new 3b-422) |
| acceptance on TCP pg | pg | not-run (the throwaway PG port is in use by the P2-091 dry run; it will be covered in the P2-091 official run) |

Commands:
- `P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec tests/acceptance/p2-045/disassociation-bypass.test.ts`
- `P2080_DRIVERS=sqljs node --import tsx --test --test-reporter=spec <canonical acceptance list> tests/acceptance/p2-080/*.test.ts`

Note: `npm run build` failed only in services/edge (missing @rideguard/api-client types). That's unrelated to this test; domain and cloud-api were built.
