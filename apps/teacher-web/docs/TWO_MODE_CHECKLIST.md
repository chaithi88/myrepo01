# TeacherView two-mode comparison checklist (M1)

Mode is **server-pinned** on the dismissal session. Staff cannot toggle school security mode from TeacherView. Classroom teacher vs pickup staff are **role workspaces**, not modes.

| Control / surface | Shared (both modes) | Standard-only | Enhanced-only | M1 status |
|-------------------|---------------------|---------------|---------------|-----------|
| Header mode badge text (“Standard Mode” / “Enhanced Security Mode”) | ✓ | | | **Implemented** |
| Brand logo + navy/teal/accent tokens | ✓ | | | **Implemented** (W1-018) |
| Actor / school sign-in (synthetic) | ✓ | | | **Implemented** |
| Workspace switch (classroom ↔ pickup) when both roles | ✓ | | | **Implemented** (seed users are single-workspace; dual-role switch ready) |
| Session picker (active dismissal session) | ✓ | | | **Implemented** |
| Connection / offline banner | ✓ | | | **Implemented** |
| Never auto-queue release mutations offline | ✓ | | | **Implemented** |
| Idempotency-Key on mutations + unknown-outcome recovery by key | ✓ | | | **Implemented** |
| Classroom: acknowledge staging | ✓ | | | **Implemented** |
| Classroom: mark ready | ✓ | | | **Implemented** |
| Classroom: mark held + reason | ✓ | | | **Implemented** — `POST /v1/dismissals/:id/hold` (W1-012/W1-018); await server; no optimistic success |
| Classroom / pickup: retain supervised leftover | ✓ | | | **Implemented** — `POST …/retain` → `dismissed_other_method` / disposition retained; never labeled collected |
| Classroom staging ≠ collected | ✓ | | | **Implemented** (copy + separate pickup flow; held/retained chrome) |
| Pickup: ready list / visit-linked handoff | ✓ | | | **Implemented** |
| Pickup: short confirmation dialog before physical handoff | ✓ | | | **Implemented** |
| Pickup: authorize release then confirm-physical-handoff | ✓ | | | **Implemented** |
| No bay assignment UI | ✓ | | | **Implemented** (none present) |
| Mandatory driver verification task | | | ✓ | **Stubbed/disabled for M2** — banner when session mode is Enhanced |
| Delegation QR scanner / validation chips | | | ✓ | **Stubbed for M2** |
| Chips: QR validated · driver verified · release pending · physical completed | shared labels where applicable | physical/release chips | QR + driver chips | Partial — physical/release shown; QR/driver deferred |
| Backend Enhanced denial without verification | server | | ✓ | Relies on cloud-api (not bypassed by UI) |

## Product distinctions (must remain true)

- Staging ≠ handoff
- Ready ≠ collected
- Hold ≠ collected
- Retain ≠ collected (`dismissed_other_method` only)
- Vehicle match ≠ driver identity
- QR validated ≠ release consumption
- Roles ≠ modes

## Seed actors (Oakridge)

| ID | Name | Roles |
|----|------|-------|
| `33333333-3333-4333-8333-333333333302` | Oak Classroom Staff | `classroom_staff` |
| `33333333-3333-4333-8333-333333333301` | Oak RCC Operator | `rcc_operator`, `pickup_staff` |
| School | Oakridge | `22222222-2222-4222-8222-222222222201` |
