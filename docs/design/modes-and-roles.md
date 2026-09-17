# Modes vs roles

## Operating modes (exactly two)

| Mode | UI implication |
|------|----------------|
| **Standard Mode** | Vehicle ID / family association, queue, staging, batch, signals, pickup completion. **No** mandatory driver-verification task. |
| **Enhanced Security Mode** | Everything in Standard **plus** driver authorization/verification and delegated one-time QR validation. |

Mode is **server-pinned to the dismissal session** (specs/01, specs/08). Staff cannot switch school security mode from TeacherView. Changing a live session requires pause → reconcile → audit → explicit resume (never silent downgrade).

Mode chrome:

- Persistent header badge with **text** “Standard Mode” or “Enhanced Security Mode”.
- Use mode token pair + icon; color alone is insufficient (specs/07).

## Roles (not modes)

| Role | Workspace notes |
|------|-----------------|
| Classroom teacher | Staging acknowledgements / ready-held; assigned students only. |
| Pickup staff | Handoff confirmation; Enhanced verification controls when authorized. |
| RCC operator | Live queues/batches/signals. |
| Exception operator | Ambiguous cases; masked sensitive restriction detail when not needed. |
| School admin | Future-session mode config, roster, policies (Admin workspace). |

A person with both classroom and pickup roles may **switch workspace** with a clear label — that is not a mode change (specs/08).

## Per-student evaluation

Siblings and carpools: each student is evaluated independently. UI must not collapse multiple students into one success badge that hides a failed grant (specs/09).
