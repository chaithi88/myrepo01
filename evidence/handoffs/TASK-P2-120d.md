# TASK-P2-120d — QA P2-126 Architect rulings (docs only)

**Owner:** Architect. **Branch:** `task/P2-120d-qa-rulings` from main `880c6f1d` (docs/contracts atop tested product `a2227ecb`).
**Recorded:** 2026-11-07 ~5:03 PM CT. Local only; no push. Rulings/docs/handoff only — no Backend/QA/Security/RCC/Coordinator edits; no OpenAPI behaviour change; invitation-revoke HTTP not designed (Coordinator board proposal).

**Deliverable:** `docs/architecture/P2-120d_QA_P2-126_RULINGS.md`

**Contracts:** target **253 passed / 0 failed** (unchanged validators/schemas).

## Short verdicts

| # | Topic | Verdict |
|---|--------|---------|
| 1 | O2-expired lazy expiry on refused reserve | **Permitted** time-based bookkeeping (`lazyExpireDelegation` on load). Not a forbidden business write. **No Backend fix.** Item 16 history/no-revival intact. Overdue `active` must never be usable (already fail-closed in eligibility/QR replay/claim). |
| 2 | Fresh delegate after return-to-class | **Same-party re-auth** and **O2→guardian** supported via existing routes. **Different new delegate** while prior `visit_party` remains: **OPEN** (no route invented). |
| 3 | 177 RF-5 cross-product cells | **21 required**, **106 redundant**, **50 not applicable**, **0 pending-decision inside the 177** (sum 177). Pending Chandra flows (absent/dismissed_other, invitation-revoke HTTP, PF-2 on foot, Q-RF5-A/B) sit **outside** the JSON ledger. |

## Backend fix (ruling 1)

**None.** Optional non-blocking prose note on lazy-expire-on-read version bumps during 4xx loads — not required tonight.

## OPEN for Chandra / Coordinator

- Policy forbidding **all** writes on HTTP 4xx (would overturn lazy-expire-on-read) — not current contract.
- How to bind a **different** new delegate after return-to-class.
- Q-RF5-A/B, PF-2 guardian-on-foot, absent/dismissed_other depth, invitation-revoke HTTP (board proposal).

## Could not verify

- Product/QA suites not re-executed; Backend paths from read-only inspection of `a2227ecb`.
- Specs cited from Build Package tree (not in-repo `specs/` on this tip).
- Security NF-14 gate (QA Q4) — not Architect’s to close.

## Files

- `docs/architecture/P2-120d_QA_P2-126_RULINGS.md` (new)
- `evidence/handoffs/TASK-P2-120d.md` (this file)
