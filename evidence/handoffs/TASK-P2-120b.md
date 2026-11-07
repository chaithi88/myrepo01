# TASK-P2-120b — Reopen Other explanation trimmed length ≥ 10

**Owner:** Architect. **Branch:** `task/P2-120b-reopen-explanation-length` from P2-120a tip `7c2faf78`. Local only; contracts/docs/handoffs only. Technical tightening of Chandra decision 11 / P2-120a item 11 (Coordinator, 2026-11-07 3:02 PM CT).

## Rule
When `POST /sessions/{sessionId}/reopen` has `reason: Other`, `reasonExplanation` must:
- after **trim**, have length **≥ 10**;
- never be whitespace-only.

Refusal: **422 `REASON_EXPLANATION_REQUIRED`** ("Other requires a meaningful explanation"). Nothing written; **no idempotency record**.

## OpenAPI (as far as JSON Schema allows)
```yaml
reasonExplanation:
  type: string
  minLength: 10
  maxLength: 500
  pattern: '^\s*\S(.*\S)?\s*$'
```
- `minLength: 10` counts **raw** characters.
- `pattern` requires at least one non-whitespace (rejects whitespace-only).
- Does **not** fully express trimmed length ≥ 10: e.g. `"   ab      "` can pass schema but must fail on the server.
- **Server trim ≥ 10 is authoritative.**

## Backend delta (P2-123d)
Enforce on `reopenSession` (`sessionService.ts` reopen path, base behaviour at `501fe3e2` / P2-120a tip):
1. After role / school scope and any **stored idempotent 200 replay**.
2. After body object / custody-effect rejection / `expectedVersion` / `reason` presence and enum.
3. When `reason === 'Other'`: if `reasonExplanation` missing or `trim(reasonExplanation).length < 10` → **422 `REASON_EXPLANATION_REQUIRED`** before any session read/write.
4. Nothing written; no idempotency record on this 422.
5. RCC should align client validation (`apps/rcc` `REOPEN_REASONS` / reopen plan) to the same trim ≥ 10 rule (Architect does not edit RCC files).

## Fixtures
| File | Expect |
|------|--------|
| `reopen-session-request.other.valid.json` | schema pass (long) |
| `reopen-session-request.other-exact-10.valid.json` | schema pass (exactly 10) |
| `reopen-session-request.other-9chars.invalid.json` | schema fail (minLength) |
| `reopen-session-request.other-whitespace.invalid.json` | schema fail (pattern) |
| `reopen-session-request.other-blank.invalid.json` | schema fail (`ab`) |
| `reopen-session-request.other-padded-short.invalid.json` | schema **pass**, server must **refuse** |

## ADR
ADR-013 item 11 row updated to cite P2-120b.
