# P2-122a — AUD-R audit retention proposal

**Status:** PROPOSAL ONLY. Not accepted. **No retention job, no auto-deletion, and no purge of existing records** until Chandra approves duration, access, delete/archive behavior, and scope. **Preserving audit history is already approved.** Local synthetic build only.

**Source of truth:** *Chandra decision 3, 2026-11-07, as recorded by Coordinator* (`/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md`):

> AUD-R: preserving audit history APPROVED. NO retention/auto-deletion until a proposal (duration, access rules, delete/archive behavior, scope) is approved. Do NOT purge existing audit records.

**Base:** main `501fe3e2`. Branch `task/P2-122a-audr-retention`. Worktree `/workspace/rideguard-wt-architect-prop2`.

**Related (do not conflate):** older backlog label "AUD-R / Q-C" in `docs/delivery/OPEN_DECISIONS.md` (whether to write audit rows for *refused* reserve/commit/handoff) is a **different** question about what to *write*. This proposal is about how long to *keep*, who may *read/export*, and whether/how to *delete or archive*. Refusal-audit write policy is out of scope here unless Chandra asks to bundle it.

---

## 1. Inventory at `501fe3e2` (read-only)

### 1.1 Tables that look like audit / history / secrets-bearing operational stores

From `database/schema.sql` (line refs at `501fe3e2`):

| Table | Lines | Class (proposed) | Notes |
|---|---|---|---|
| `audit_event` | 601–618 | **Audit core** | actor, action, entity, reason, versions, request_id, outcome, before/after_state, session_id. Append-style application log. |
| `outbox_event` | 620–632 | **Event / integration history** | event payloads (JSONB); known envelope gap (P2-041d). Not a substitute for `audit_event`. |
| `inbox_receipt` | 634–638 | **Consumer cursor** | processed event ids. |
| `sync_checkpoint` | 640–646 | **Consumer cursor** | last sequence per consumer/school. |
| `idempotency_record` | 654–669 | **Secrets-adjacent operational** | stores `response_body` JSONB. **P2-105** stripped invitation `acceptToken` from new writes; legacy plaintext risk documented in `evidence/handoffs/TASK-P2-105.md`. Delegation `claimToken` still called out there as same-class issue. |
| `session_closure_report` | 531–543 | **Immutable operational report** | A2: must not rewrite/delete on reopen. |
| `exception_secondary_approval` | 545–565 | **Approval history** | B1; invalidation timestamps. |
| `exception_resolution_proposal` | 567–584 | **Proposal history** | supersede chain. |
| `visit_disassociation` | 586–599 | **Safety history** | blocks later vehicle ops. |
| `visit_party` | 324–343 | **Authorization-adjacent history** | who was recorded at visit; NF-1 binding. |
| `release_reservation` | 345–374 | **Authorization history** | reservation ≠ consumption; commit id when consumed. |
| `driver_verification` | 418–426 | **Enhanced verification history** | |
| `observation` | 428–450 | **Device observation history** | may hold evidence pointers / metadata. |
| `signal_command` / `signal_feedback` | 468–493 | **Actuation history** | |
| `guardian_invitation` | 95–124 | **Token-hash + workflow history** | stores `accept_token_hash`, not plaintext (post-fix). |
| `delegation` / `delegation_claim` / `qr_presentation` | 226–279 | **Grant history** | hash-stored secrets; presentation rotation. |
| `import_job` / `import_row` | 671– | **Import evidence** | `csv_text` retained on job — synthetic roster content. |
| `device_health` | 460–466 | **Telemetry** | short-lived by nature. |

Application writers: multiple services insert `audit_event` (e.g. exceptions, dismissals, sessions — ~40+ insert call sites under `services/cloud-api/src`). Idempotency writer: `services/cloud-api/src/services/idempotency.ts` (`response_body`). Outbox writers accompany state changes (session close/reopen, exceptions, etc.).

### 1.2 Volumes (synthetic, measurable read-only from seed — no live DB queried)

- Seed (`services/cloud-api/src/db/seed.ts`, 451 lines, ~45 `INSERT` statements): **2 schools** (Oakridge, Pinecrest), **~5 students**, staff/guardian users, memberships, sample dismissals/plans. **Seed does not insert `audit_event`, `outbox_event`, or `idempotency_record` rows.**
- Demo / test DBs accumulate audit and idempotency rows only as APIs are exercised; exact production-like volume is **not measured here** (no query of `rideguard_cloud` or backups). Expectation for synthetic pilot: low thousands of `audit_event` rows per full QA day, not millions.
- Backups under `/workspace/rideguard-backups/` may contain older plaintext tokens in idempotency bodies (P2-105 / decision 13); **protect backups**; do not purge them as part of retention work.

### 1.3 Prior secrets finding (P2-105)

- `idempotency_record.response_body` held plaintext invitation `acceptToken` on create replay paths; fixed going forward; cleanup script exists but **must not auto-run**; decision 13 governs demo token cleanup separately.
- Retention policy must treat `idempotency_record` as **secrets-adjacent**: shorter retention and/or body redaction is appropriate even if audit_event is long-lived.
- Spec 04 / 12: do not store raw QR tokens/secrets in logs; deletion/retention must distinguish operational history, identifying fields, and legal holds.

---

## 2. Options and recommendation

### 2.1 Retention duration (per record class)

| Class | Option A (minimal synthetic) | Option B (school-pilot shaped) | Option C (keep forever until legal says otherwise) |
|---|---|---|---|
| Audit core (`audit_event`) | 90 days | **2 years** rolling | Indefinite |
| Closure / exception / disassociation / visit_party / release_reservation | 90 days | **2 years** (aligned with audit) | Indefinite |
| Outbox / inbox / sync checkpoints | 30 days after publish/consume | **90 days** | 1 year |
| Idempotency records | **7–30 days** (replay window only) | 30 days | 90 days |
| Import job CSV bodies | 30 days after commit | **90 days** | 1 year |
| Device health / raw observation blobs | 7–30 days | 30–90 days | 1 year |

**Recommendation: Option B for audit/authorization history (2 years); short window for idempotency (30 days) and device health (30 days); 90 days for outbox/import CSV.** Rationale: decision 3 already approved *preserving* history — a 2-year floor matches school-year + dispute window without claiming FERPA certification (spec 12). Idempotency is not an audit ledger and is the plaintext-token risk surface.

**Explicit:** even under B, **no job runs until approved**; **no purge of existing rows** as part of adopting the policy.

### 2.2 Access rules (who reads / exports)

| Actor | Audit read (in-app) | Export | Notes |
|---|---|---|---|
| `school_admin` | Yes, own school | Yes, own school, audited export action | Primary privacy owner contact |
| `exception_operator` | Yes, cases they can see | No bulk export | |
| `rcc_operator` | Limited to session-operational actions they already see in UI | No | Not a privacy export role |
| `pickup_staff` / `classroom_staff` / verifier | No raw audit table | No | |
| `guardian` / delegate / display | No | No | |
| Support / engineer | Time-limited break-glass only (not built); never silent impersonation (spec 18) | N/A for synthetic | |
| District admin | Out of synthetic scope | — | |

**Recommendation:** school_admin-only bulk export; all exports emit an `audit_event` (`audit_export`); exports exclude secret fields (`acceptToken`, `claimToken`, `opaqueToken`, raw CSV if not required). Application-level append-only is **not** tamper-proof against DBAs (spec 12) — record that residual risk; independent audit sink is a later production control, not this synthetic slice.

### 2.3 Delete vs archive (legal hold, tamper-evidence, backups)

| Option | Behavior |
|---|---|
| **D1 — Delete in place** | Hard DELETE after retention. |
| **D2 — Archive then delete** | Move to cold archive (separate schema/DB or object storage), then delete hot rows; archive inherits access rules. |
| **D3 — Soft-retain forever + redact** | Never delete audit rows; redact identifying fields after N years. |
| **D4 — No deletion in synthetic** | Keep everything; document intended production policy only. |

**Legal hold:** any approved deletion/archive **skips** rows under hold (hold table or flag — not built). Holds set only by school_admin (+ future counsel role).

**Tamper-evidence:** prefer archive copies with checksum manifest; never "fix up" pickup history during recovery (spec 12 incident process). Reopen/close already forbids rewriting closure reports.

**Backups:** retention of DB backups is **orthogonal** and longer; deleting hot rows does not erase backup history until backup expiry. Decision 13 backups that may contain old plaintext tokens must stay protected and are **not** mass-purged by AUD-R.

**Recommendation for synthetic now: D4 (no deletion)** plus document **intended production = D2 with legal hold**, durations per §2.1 Option B. When a deletion wave is ever approved, it must be: dry-run → reviewed counts → checksummed archive → delete hot → verify audit_export of the deletion itself. **Do not purge existing records as part of accepting this proposal.**

### 2.4 Scope — what counts as "audit" for AUD-R

| Include in AUD-R scope? | Tables |
|---|---|
| **Yes — audit ledger** | `audit_event` |
| **Yes — authorization / safety history** (same duration as audit unless noted) | `session_closure_report`, `visit_disassociation`, `visit_party`, `release_reservation`, `exception_secondary_approval`, `exception_resolution_proposal`, `driver_verification` |
| **Yes — operational event bus (shorter)** | `outbox_event`, `inbox_receipt`, `sync_checkpoint` |
| **Yes — secrets-adjacent (short + redaction)** | `idempotency_record` |
| **Separate / config later** | `import_job.csv_text`, `observation` evidence blobs, `device_health`, media (none in schema yet) |
| **Out of AUD-R** (live operational state, not retention ledger) | `student_dismissal` current state, `dismissal_session`, `batch`, `membership`, etc. — these follow product lifecycle, not audit deletion |

**Recommendation:** adopt the Yes rows above as the AUD-R scope statement; keep live aggregates out of auto-deletion scope forever.

---

## 3. Acceptance criteria (for a future implementation task — not now)

1. Written policy lists duration per class, access/export roles, delete-vs-archive, and scope table — matching Chandra's approved choices.
2. **No** retention cron, migration DELETE, or cleanup job ships enabled.
3. Existing `audit_event` (and other in-scope) row counts do not decrease because of AUD-R work.
4. Idempotency policy documents P2-105 plaintext history and forbids retaining new secrets in `response_body`.
5. Export (if built) is school-scoped, role-gated, and itself audited.
6. Legal-hold skip is specified before any delete path is coded.
7. Spec 12 residual risk (app-level append-only ≠ tamper-proof) remains documented.
8. QA/Security verify: no purge; dry-run tooling if any is default-off; backups untouched.

---

## 4. Dependencies

- Chandra approval of §2 options (questions below).
- Decision 13 demo token cleanup remains a **separate** authorized path (backup + dry-run); not folded into AUD-R deletion.
- P2-105b / delegation claimToken strip (Backend follow-up noted in P2-105) before long idempotency retention would be unsafe.
- Production FERPA/COPPA/etc. remain **uncertified** (spec 12); school counsel owns legal duration (D10 open).
- Independent immutable audit sink = production hardening, not synthetic M3 requirement.

---

## 5. Estimates (after approval only)

| Owner | Effort |
|---|---|
| Architect | 0.5 d to freeze ADR from approved answers |
| Backend | 1 d policy config surface + export stub (if asked); **0** for deletion until explicitly approved |
| DevOps | 0.5 d backup retention notes; no purge scripts enabled |
| RCC Admin UX | 0.5–1 d retention display / export button (if approved) |
| QA | 0.5 d (policy tests: no auto-delete; export scope) |
| Security | 1 d (secrets in idempotency; export PII; backup handling) |

If Chandra picks D4-only (document, no features): Architect ADR ~0.25 d; others idle.

---

## 6. Exact questions for Chandra

**Q-R1 — Duration for `audit_event` + authorization/safety history**  
A) 90 days  B) 2 years rolling (**recommended**)  C) Indefinite until counsel sets a number  
Blocks: ADR numbers; any future job config.

**Q-R2 — Idempotency_record**  
A) 30 days then delete bodies or rows (**recommended**)  B) 90 days  C) Same as audit_event  
Blocks: cleanup design; interaction with P2-105 legacy rows (still: no purge until approved).

**Q-R3 — Delete vs archive for synthetic → intended production**  
A) D4 now + D2 intended later (**recommended**)  B) Start D2 archive tooling now (still no delete of existing without dry-run approval)  C) D3 redact-in-place  
Blocks: whether Backend builds archive storage in this wave.

**Q-R4 — Who may export audit**  
A) `school_admin` only (**recommended**)  B) `school_admin` + `exception_operator`  C) defer export entirely  
Blocks: RCC Admin export UX.

**Q-R5 — Scope confirmation**  
Approve scope table in §2.4 as-is? Any table to add/remove?  
**Recommendation:** approve as-is.  
Blocks: ADR scope section.

**Q-R6 — Legal hold**  
A) Require hold flag design before any delete path (**recommended**)  B) Defer hold until first production school  
Blocks: delete implementation sequencing.

---

## 7. Conflicts with 2026-11-07 decisions?

| Decision | Conflict? |
|---|---|
| Item 3 preserving history; no retention/auto-deletion until proposal approved; do not purge | **No** — this *is* the proposal; it forbids purge and auto-deletion until further approval. |
| Item 13 demo token cleanup | **No** — kept separate; backups protected. |
| Item 9 / 15 RG-016 | **No** overlap requiring stall. |
| Item 11 reopen preserves original closure report | **Reinforced** — closure reports in AUD-R authorization/safety class; never rewritten. |

**Clarification only (does not stall):** confirm that backlog "AUD-R / Q-C" (audit *refusals*) stays a separate write-policy decision and is not silently answered by this retention proposal.

---

## 8. Non-goals

- No purge, no DELETE migration, no enabled cron.
- No claim of FERPA/COPPA compliance.
- No change to what events are written (refusal-audit Q-C).
- No implementation in P2-122a beyond this document + handoff.
