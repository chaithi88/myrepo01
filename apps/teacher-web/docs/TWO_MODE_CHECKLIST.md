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
| Mandatory driver verification task | | | ✓ | **Implemented (simulated)** — Enhanced verifier panel when session mode is Enhanced |
| Delegation QR scanner / validation chips | | | ✓ | **Implemented (simulated)** — operator-assisted opaque token → same validate API; camera unavailable in headless |
| Chips: QR validated · driver verified · release pending · physical completed | shared labels where applicable | physical/release chips | QR + driver chips | **Implemented (simulated)** — Enhanced panel chips; classroom consequence-only |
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
| `33333333-3333-4333-8333-333333333305` | Oak Enhanced Verifier | `enhanced_verifier` |
| School | Oakridge | `22222222-2222-4222-8222-222222222201` |
| Enhanced fixtures | session / visit / delegation | `bbbb2222-…2201` / `bbbb2222-…2211` / `cccc3333-…3301` |
| QR token | not a teacher-web fixture | Operator types or scans the opaque token from the delegate's pass (ParentView / delegate mobile web). Never prefilled. Survives board reload; clears on a visit or school change |

**Dev-only demo helpers (OFF by default, P2-093c).** The "Fill demo token" button and the Jordan shared-outcome banner render only with `NODE_ENV=development` (`next dev`) **and** `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1`. The button's token comes from `NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN` in the operator's environment. Get the value from the pass or your local seed output (`qrOpaqueTokenJordan`); it is not written in these docs.


## Enhanced notes (P2-006)

- Validate ≠ consume; reserve → commit-consumption is the consume path; physical handoff is separate.
- QR validated ≠ durable permission (recheck at commit).
- Vehicle match ≠ driver identity.
- Roles ≠ modes: Enhanced is session-pinned; verifier controls for `pickup_staff` / `enhanced_verifier`.
- Offline: never queue release/consume for background replay.
- No optimistic success before authoritative server result. No bay UI. Readiness = **simulated**.
