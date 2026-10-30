# P2-106s probe porting log (RG Security)

Source of the regression probes: `rideguard-wt-security-p2101s/evidence/test-runs/2026-10-25-p2-101s-security-recheck/` (the P2-101s set, which already carried the P2-079s..P2-099 probes).
Reviewed tree: b474535 (`/workspace/rideguard-wt-security-final`). Synthetic/local only; no product code changed.

| Probe | Change vs P2-101s copy | Why |
|---|---|---|
| all 17 `probe-p20*/p2101s*` | `PROBE_ROOT` default -> `rideguard-wt-security-final/services/cloud-api`; header text 55881 -> 55882 | point at the b474535 worktree / this run's throwaway cluster |
| `probe-db.mts` | DB prefix `rg_sec_p2101s_` -> `rg_sec_p2106s_`, task id P2-106s, guard message | unique throwaway DB per probe file under this task's prefix; same 5432 / rideguard_cloud refusal before connect |
| `probe-p2099-recheck` L2 | stage `studentIds: []` now asserted `422/VALIDATION` (P2-103 PF-3 contract); the disassociation check is exercised by staging `[IDS.studentJordan]`, still asserted `409/VISIT_DISASSOCIATED` | P2-103 made an empty `studentIds` a 422 before any batch lookup, so the old staging never reached the P2-099 check. Expectation of the security property (stage refused after disassociation) is unchanged. No other probe stages an empty list (grep `/stage` -> only p2099-recheck). |
| new `probe-p2106s-inv` | NF-12 / NF-13 / NF-16 (accept/approve/deny E1-E7, X1-X3 forced interleavings, C1-C3 real races, N1/N2) | P2-104 recheck; `PROBE_MODE=pre` on the 75b8c78 prefix worktree reproduces the defect |
| new `probe-p2106s-tokens` | NF-15 (D1-D3) + NF-13 cross-check (D4) | P2-105b candidate finding; `PROBE_FIXED=1` flips the assertions for the P2-105 tip |
| new `probe-p2106s-nf16` | NF-16 anatomy without hooks (A approve||deny, B approve x3 row anatomy) | severity evidence for NF-16 |

No expectation was relaxed to make a probe pass. Round counts on pg are the probe defaults (x2 = 24 rounds, x3 = 12 rounds; p2088s3/s4 NR = 24).
