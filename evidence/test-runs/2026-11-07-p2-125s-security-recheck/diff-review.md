# P2-125s diff review `501fe3e2..a2227ecb`

## Scope
Product delta is Backend P2-116b/123a/b/c/d + RCC P2-124 (+ contracts). Additive migration **0019**.

## New writers / guards
- `pickupPersonBinding.ts` — NF-14 canonical identity before verification insert; under party locks.
- `rf5Eligibility.ts` — by-id get/revoke + replay gates; no auto-void.
- `return-to-class` route — invalidates outstanding release permission; refuses `handed_over`; requires reason+staff.
- Idempotency `beforeReplay` hooks re-check eligibility / release usability (E10 fail-closed).
- Session start: partial unique index one operational `(school_id, school_date)`.
- No new writers found that bypass the above guards in the reviewed register.ts / service diffs.

## Lock ordering
Backend P2-123b uses sorted `lockVisitParty`; P2-123d uses `lockStudentRelease` + CAS. Focused pg races (handoff vs hold, return vs confirm, session start, NF-18 races) 0 fail / no 5xx in Security-run logs. No new deadlock observed.

## 5xx
E17 malformed UUID/school: opaque 404/403 (repro showed prior 500s on control-era pg casts). Security probe + Backend E17 green on pg.

## RCC
INVALID_STATE in NON_CONFLICT_409 (refusal). Copy has no ids. Hold/Retain independent of Advance gate (`showAdvance` only hides Advance).
