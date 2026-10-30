# P2-108s token triage: QA P2-108d evidence-check hits in `evidence/handoffs/` (read-only)

- Reviewed tip: main `7129761` (evidence-only merge of QA P2-108d on `66775d3`). Worktree `/workspace/rideguard-wt-security-tokentriage`, branch `task/P2-108s-token-triage`. Main worktree not modified. No pg started, no tests run.
- Scanner: QA `tests/e2e-journeys/p2-091/evidence-check.sh scan` (P2-108d added 4 patterns: claims-url-token, delegate-pass-url-token, accept-or-claim-token-value, raw-claim-or-invite-token). Run on `evidence/handoffs` with the throwaway-pg-password file absent and `SYNTHETIC_AUTH_HMAC_SECRET` unset (those 2 patterns inactive). Result: **HITS=23**, rc=1 (`qa-scan-handoffs.txt`). This matches QA's count in `2026-10-30-p2-108d/SUMMARY.md:138`.
- Reproduction: `triage-hits.py` applies the same patterns per line and gives 23 hits with file:line (`hits-masked.jsonl.txt`). `classify-values.py` (`values-masked.txt`) strips the key or prefix, and reports the value's shape and whether the exact value occurs in non-evidence source at `7129761`. Values are shown only as first 6 chars + length + sha256[:12].
- JWT check: **0 JWT hits** (the `jwt` pattern found 0 in handoffs), so nothing to decode or verify against `INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET` (`syntheticToken.ts:17-18`). No `pres_`, `/d/claim_` or acceptToken/claimToken key=value hits.

## Per-hit table

| # | file:line | pattern / type | masked value | classification | rec |
|---|---|---|---|---|---|
| 1 | TASK-P2-001.md:46 | bearer: seeded actor UUID (raw-id legacy bearer) | `333333…` len 36, sha e0849b69839d | (a) seeded ID, in `demoActors.ts`, `seedIds.ts`, `.env.example` | KEEP |
| 2 | TASK-P2-005.md:56 | bearer: same seeded actor UUID | `333333…` len 36, sha e0849b69839d | (a) | KEEP |
| 3 | TASK-P2-005.md:59 | bearer: seeded actor UUID (staff) | `333333…` len 36, sha cc17355f4c8e | (a) seeded ID, in `seedIds.ts`, `teacher-web/src/lib/actors.ts` | KEEP |
| 4 | TASK-P2-005.md:62 | claim-or-opaque-token-value: `opaqueToken` | `synth-…` len 33, sha 49e31ea0eec4 | (a) `synth-*-jordan` seeded QR fixture, in `cloud-api/src/db/ids.ts`, `seedQr.ts` | KEEP |
| 5 | TASK-P2-010.md:54 | claims-url-token | `synth-…` len 18 (`synth-claim-jordan` family), sha 3112fece8161 | (a) seeded claim fixture, in `delegate-web/src/api/seedIds.ts` | KEEP |
| 6 | TASK-P2-010.md:55 | claims-url-token | same | (a) | KEEP |
| 7 | TASK-P2-010.md:57 | claims-url-token | same | (a) | KEEP |
| 8 | TASK-P2-015.md:45 | bearer: seeded actor UUID | `333333…` len 36, sha 65422cb080d5 | (a) seeded ID, in `.env.example`, `parent-web/src/api/demoActors.ts` | KEEP |
| 9 | TASK-P2-020a.md:67 | claims-url-token | same as #5 | (a) | KEEP |
| 10 | TASK-P2-022-backend-seed-cli.md:50 | conn-with-password `rideguard:rideguard@127.0.0.1:5432` | pw `ridegu…` len 9 | (a) documented synthetic dev default (`.env.example`, compose, CI), loopback | KEEP |
| 11 | TASK-P2-022.md:31 | conn-with-password, same | same | (a) | KEEP |
| 12 | TASK-P2-022.md:32 | conn-with-password, same (edge DB) | same | (a) | KEEP |
| 13 | TASK-P2-022.md:71 | conn-with-password, same | same | (a) | KEEP |
| 14 | TASK-P2-032.md:30 | conn-with-password, same | same | (a) | KEEP |
| 15 | TASK-P2-049.md:15 | conn-with-password `<user>:<pw>@127.0.0.1:<non-5432 port>` | literal `<pw>` | (a) obvious template placeholder | KEEP |
| 16 | TASK-P2-072.md:27 | conn-with-password `rideguard:rideguard@` loopback | same as #10 | (a) | KEEP |
| 17 | TASK-P2-093s-evidence-secret-disposition.md:46 | conn-with-password `user:pass@` (heading text) | literal `pass` | (a) obvious dummy | KEEP |
| 18 | TASK-P2-093s-evidence-secret-disposition.md:58 | conn-with-password, `.env.example` dev default quoted | same as #10 | (a) | KEEP |
| 19 | TASK-P2-093s-evidence-secret-disposition.md:58 | password-assign `POSTGRES_PASSWORD` = dev default | `ridegu…` len 9 | (a) | KEEP |
| 20 | TASK-P2-093s-evidence-secret-disposition.md:84 | password-assign `PGPASSWORD` = dev default | `ridegu…` len 9 | (a) | KEEP |
| 21 | TASK-P2-093s-evidence-secret-disposition.md:84 | password-assign `password:` = dev default | `ridegu…` len 9 | (a) | KEEP |
| 22 | TASK-P2-097.md:617 | raw-claim-or-invite-token `claim_…` | `claim_…` len 46 (contains "synth" and "placeholder"), sha 3bdef3533b4f | (a) the contract fixture placeholder, identical to `packages/contracts/fixtures/responses/delegation.created.response.json` | KEEP |
| 23 | TASK-W1-019.md:30 | conn-with-password `rideguard:rideguard@localhost:5432` | same as #10 | (a) | KEEP |

Notes:
- The bearer values (#1-3, #8) are seeded synthetic actor UUIDs, not secrets. They come from the pre-P2-018 legacy-user-id bearer mode. Under the default `AUTH_MODE=signed-synthetic`, `resolveBearerSubject` (`syntheticToken.ts:145-160`) rejects a raw ID that is not a 3-segment JWT. They are not usable credentials on the current tip.
- `rideguard:rideguard` is the committed synthetic local credential already dispositioned in P2-093s (34 loopback occurrences, ACCEPT-SYNTHETIC). Every hit points at 127.0.0.1 or localhost.

## Counts
- Total 23: (a) 23, (b) 0, (c) 0.
- By pattern: bearer 4, claim-or-opaque-token-value 1, claims-url-token 4, conn-with-password 10, password-assign 3, raw-claim-or-invite-token 1, jwt 0.
- Recommendations: KEEP 23, REDACT-OPTIONAL 0, REDACT 0.

## Disposition
No redaction required, and no file needs edits by any owner. All 23 hits are documented synthetic seeds, fixtures or obvious placeholders. This is consistent with P2-093s (ACCEPT-SYNTHETIC). If QA wants a CLEAN whole-dir scan, that is a scanner allowlist choice for QA (for example the `synth-` prefix, the seeded actor UUIDs, `rideguard:rideguard@` on loopback, and `<pw>`/`user:pass`), not a redaction. Chandra or Coordinator decides; this triage proposes no policy. Handoff files are owned by other agents and were not edited.

Synthetic and local only. No production claims.
