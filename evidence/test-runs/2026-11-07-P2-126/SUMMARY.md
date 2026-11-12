# P2-126 execution — partial verification, NOT full acceptance

Product: `a2227ecbba1d5aea01d3ef415f5814274649d19a`; local branch `task/P2-126-qa`. Product paths unchanged; QA-only changes. Contract tree `9f4f27f9` (integrated P2-120a/b); recorded decisions/specs are oracle input, not new approval. Execution school date2026-11-07 America/Chicago (CT); runtime clock, not frozen. Initial ETA/critical dependencies: PROGRESS.md.

## Outcome

- Independent HTTP/PG variants: **183 passed, 1 failed** (184). Primary matrix additionally contains eight passing Standard J6 steps, one known-open J4.19 skip and eleven blocked not-run variants: **191 passed /1 failed /1 skipped /11 not-run**.
- All21 groups enumerated below. This is not comprehensive sign-off: 177 further unexecuted RF5 candidate cross-products are explicitly listed separately, applicability unconfirmed; canonical p2-080 TCP regression not-run; Security NF14 closure absent.
- Independent failure **O2-expired**: takeover200, old reserve409 VISIT_MISMATCH, but refused reserve lazily changes delegation active→expired/version+1. Violates strict no-business-writes oracle. No authorization revival observed. Owner Architect+Backend; resolve contract conflict or fix. Repro: exact independent-http-official argv in commands.jsonl, filter `P2126_FILTER=^O2-expired$`; matrix carries before/after diff. Expired-variant downstream guardian completion stopped at failure; revoked variant completed.
- Supplemental: Backend focused108/108; NF18 backend23/23; invitation races11/11; canonical TCP rerun121/121; domain25/25; schema contracts253/253; RCC unit261/261; Teacher285/285; Parent79/79; delegate HTTP10/10. Baseline J2/J2S/J3/J4/J6 **66passed/0failed/1skipped**. J4.19 OPEN-RETAIN-HELD remains skipped.
- RCC real-API **80passed/7failed**: p2048c1, p2096 1, p2118r3, p2118r2 2. Old positive setup fails current committed-authorization/person prerequisites (six AUTHORIZATION_INVALID; one DRIVER_VERIFICATION_REQUIRED vs expected AUTHORIZATION_INVALID). Classified fixture/contract compatibility failures, not established product bypass; remain FAILED. Exact test names, failure traces, per-file commands, DB proof: rcc-realapi-official/ and supplemental-case-matrix.json. Owner RCC. Updated P2-124 real-API4 and pending6 pass.
- Historical QR suite6passed/4failed; guardian-reserve8passed/3failed; handoff R1/R2 2passed/5failed. Old session/verification fixtures are incompatible; do not claim those regressions green. QR suite setup failure makes its incidental passes unsuitable acceptance proof. Independent delegate QR/Standard controls are separate evidence.

## Coverage and evidence

Q3 second-party409; O2 explicit takeover, races/physical refusal and old-permission invalidation; Q5 acceptance-before-approval409/races; Standard eligibility/per-child holds/restrictions without mandatory ID/QR; RF5 all14 consumers including alternate/replay restriction/expired-link and narrower lifecycle controls; guardian versus actual-delegate binding; server-validated NF14 refusal controls; atomic school/date session start; reopen reasons/Other/report preservation/no replay; prephysical return reason/staff/invalidation/fresh guardian checks; closed accounting; static absent/dismissed-other car refusal without vehicle-release counting; NF18 duplicates; delegate QR and Standard regressions.

Commit-consumption/electronic authorization and physical handoff are distinct assertions. Takeover replay tests repeat a rejected old commit; they do NOT claim takeover after a still-live successful commit. Return-to-class replay does probe previously successful commit invalidation. NF18 second-visit scope-refusal probes are not misrepresented as ALREADY_CONSUMED guards; dedicated backend/closed-session/race cases provide those guards.

Real PostgreSQL18.4 TCP127.0.0.1:55480 only for PG claims. Actual migrate.mjs with0019; engine/address/index proof and independent closed-port failure/no fallback control in ENV matrices. Fresh npm ci + domain/api-client/device-adapters/ui/cloud-api builds passed. Explicit QA API URLs, signed-synthetic auth; inherited RG_QA_PG_* removed. Harnesses use separate roots. Exact commands/exits/CT times: commands.jsonl, setup-record.json. Each primary row includes commit, DB, command and evidence; supplemental rows preserve per-test outcomes. All initial failed attempts retained in attempts-matrix.json, INITIAL-FAILURES.md and raw logs, separate from official reruns.

Independent oracles derive from specs/decisions/contracts. Backend QA-path review is separate: QA-EDIT-REVIEW.md. 585d3e16 adds state-machine terminal checks without removing assertions; fdfb54fc uses actual delegation identity rather than arbitrary text, preserving assertions. QA-only old fixture repairs documented; negative controls remain independent. Security alone closes NF14; five QA controls passing is NOT Security PASS.

## Group counts

| Plan group | Passed | Failed | Skipped | Not-run |
|---|---:|---:|---:|---:|
| ENV | 3 | 0 | 0 | 2 |
| Q3 | 6 | 0 | 0 | 0 |
| O2-A | 6 | 1 | 0 | 0 |
| O2-B | 10 | 0 | 0 | 0 |
| Q5-A | 4 | 0 | 0 | 0 |
| Q5-B | 4 | 0 | 0 | 1 |
| C1-A | 2 | 0 | 0 | 0 |
| C1-B | 8 | 0 | 0 | 0 |
| RF5 | 77 | 0 | 0 | 0 |
| PF2-A | 2 | 0 | 0 | 1 |
| PF2-B | 10 | 0 | 0 | 1 |
| NF14 | 5 | 0 | 0 | 1 |
| SESSION | 3 | 0 | 0 | 0 |
| REOPEN | 11 | 0 | 0 | 0 |
| RTC-A | 6 | 0 | 0 | 1 |
| RTC-B | 6 | 0 | 0 | 1 |
| ACCOUNT | 1 | 0 | 0 | 0 |
| DISPOSITION | 4 | 0 | 0 | 2 |
| NF18 | 9 | 0 | 0 | 0 |
| REG-DELEGATE | 6 | 0 | 0 | 0 |
| REG-STANDARD | 8 | 0 | 1 | 1 |

Primary matrix counts case variants; 12-round races are one variant with round records. Supplemental suites are not added to these counts.

## Gaps / handoff

DEPENDENCIES.md and QUESTIONS.md are authoritative outstanding gaps; no peer messages sent. RF5-CROSSPRODUCT-GAPS.json is additional explicit unexecuted inventory, not inferred pass. No final Q-RF5-A/B/Q2/guardian-on-foot approval asserted. No audit purge, auto-retention, RG016 scope expansion, production/hardware/messages/push or browser automation.

Secret scan positive controls, actual-password scan, disk/index evidence manifest and cleanup/demo PID comparison are supplied separately. No push/merge/history rewrite. Local evidence commits may follow product commit; product SHA remains unchanged.

## P2-126b canonical reporting correction

QA-owned reporting defect: original matrix mixed initial115pass/6fail with complete rerun121pass/0fail without explicit attempt authority.121/0 refers ONLY to canonical-pg-rerun, exit0,16:54:20–16:54:33CT; all121 leaf results audited against raw output. Initial failures remain intact. Canonical provenance and fixture diff: ../2026-11-07-P2-126b/CANONICAL-RECONCILIATION.md. Runtime QA working-tree hash was not captured originally; committed follow-up rerun supplies stronger provenance.
