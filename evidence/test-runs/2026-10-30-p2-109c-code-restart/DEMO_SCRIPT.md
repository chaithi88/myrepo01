# P2-109 / P2-109b / P2-109c demo script — for Chandra to perform on the live demo (product **e87e7be9**)

> ## ⚠️ STOP — NF-18 OPEN (High): do NOT open or start a dismissal session during the demo
>
> **Added P2-109d (Coordinator, 4:10 PM CT Oct 30).** NF-18 is open (High) from Security P2-114s, and the Backend fix **P2-115b is pending**.
> On e87e7be9, two ACTIVE sessions on the same school date let the same student be **released twice**, including to a different party.
> RCC's button doesn't check for an existing active session, and the API accepts any `schoolDate`. Oak RCC, Oak Admin and Pine RCC can all
> trigger it (rcc_operator / school_admin).
>
> - **Do NOT click RCC "Open / start session".** This is the exact label in `apps/rcc/src/App.tsx:53`. It calls `openAndStartSession`,
>   which runs `POST /v1/sessions` and then `POST /v1/sessions/:sessionId/start` (`apps/rcc/src/hooks/useLiveWorkspace.ts:455-472`).
> - **Do NOT create or start a session through the API** while the demo session **bbbb2222-2222-4222-8222-222222222201** (Oak,
>   ENHANCED_SECURITY, school date 2026-09-25) is active. The create route is **`POST /v1/sessions`** and the start route is
>   **`POST /v1/sessions/:sessionId/start`** (`services/cloud-api/src/routes/register.ts:157`, `:188`). Don't reopen a closed one either
>   (`POST /v1/sessions/:sessionId/reopen`, `:250`).
> - Every scripted step uses the existing session bbbb…201 only. None creates or starts a session (P2-109d audit).

> **Rev P2-109c (Oct 30, after the 3:58 PM CT GO):** the demo runs **e87e7be9** from the detached worktree `/workspace/rideguard-wt-devops-p2109c-serve`.
> This was a code-only restart over P2-109b's efce4fd: no migration, no database/ or seed change, schema unchanged and 0 row deltas.
> The product delta from efce4fd is P2-112b/c/t: cloud-api validate binding and visitId format, plus the Teacher WRONG_SCOPE copy.
>
> **Wrong-visit scans are red (NF-17 fixed; the P2-109b "still shows green" caveat is removed).** QR validate returns
> `200 valid:false WRONG_SCOPE` for each of these cases, and the Teacher EnhancedVerifierPanel shows
> **"Not valid for this visit — not verified, nothing recorded"** (the exact string in `apps/teacher-web/src/lib/enhanced-verification.ts`,
> `WRONG_SCOPE_COPY`; it matches the requested wording):
> - a **wrong-day** scan (delegation school_date ≠ the visit's session school_date);
> - a **disassociated** visit;
> - a pass whose student's dismissal is **bound to another visit** ("bound elsewhere");
> - a pass whose student is **not on this visit** (P2-111).
>
> No visit_party or audit row is written and nothing is consumed. The route still stores one `idempotency_record` row per 200 response.
> The server's own message is the neutral "Visit not found in school scope"; the UI never shows it.
>
> **Upper-case visitId → 422.** Validate accepts only the canonical lower-case UUID. Upper- or mixed-case input returns
> `422 VALIDATION "visitId must be a uuid"`, with no write and no idempotency record. In the UI, paste or select the visit id exactly as listed
> (the ids are lower-case).

The live cutover writes **no journey data**. Steps k\*, v, g–j and x are refused on :5432/:4000 by `cutover.sh`
guards. They ran only by `cv` on an identical post-0018 copy (:55432/:4910); those results are labelled
"verified on an identical post-migration copy, not live". You perform the journeys below yourself. Note that cv ran on **66775d3**
(P2-109, branch task/P2-109-cutover-prep, evidence `/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/`).
Neither P2-109b nor P2-109c re-ran the copy journeys on efce4fd or e87e7be9. The validate changes are covered by the P2-111 and
P2-112 suites and by QA P2-108e/P2-108f. The valid-pass path is unchanged.

**Access.** Everything binds 127.0.0.1 on the RideGuard box, so use the **box desktop browser**. RCC http://127.0.0.1:5173,
Teacher http://127.0.0.1:3002 (pickup page `/pickup`), Parent http://127.0.0.1:3003 and delegate-web http://127.0.0.1:3004.
From your own device it works only with a tunnel (for example `ssh -L`), and none is set up.

**Fixtures.** School Oakridge 22222222-…201, session bbbb2222-…201 (ENHANCED_SECURITY), visit **…11** = bbbb2222-2222-4222-8222-222222222211,
Jordan 44444444-…404 (dismissal …221 is `ready_for_pickup` v1 after cutover, checked by `probe`), Riley 44444444-…405.
**schoolDate is 2026-09-25**: the demo session is dated 2026-09-25 (Coordinator decision 2, 2:30 PM CT Oct 30), so today's date is not used.

**API helper (for the steps the UI does not offer).** It mints the synthetic bearer in-process and redacts tokens:
```bash
cd /workspace/rideguard-wt-devops-p2109c/evidence/test-runs/2026-10-30-p2-109c-code-restart
export W=/workspace/rideguard-wt-devops-p2109c-serve API=http://127.0.0.1:4000 SEC=/workspace/rideguard-rehearsal/p2109-secrets-demo PROBES=$PWD/demo-run/probes
mkdir -p "$PROBES"; install -d -m 700 "$SEC"
R() { node scripts/rgreq.mjs "$@"; }   # R <label> <actorUserId> <METHOD> <path> [json|-] [idempotencyKey|-] [expect]
```

## A. Guardian journey on …11 (Jordan, guardian Avery)
1. **Arrival.** Teacher :3002 → actor picker → *Oak RCC Operator / Pickup Staff* → `/pickup`, visit …11 →
   *Guardian pickup (no delegation)* panel → student Jordan → confirm Avery → **1. Guardian arrival**.
   (API equivalent: `POST /v1/visits/…11/guardian-arrival {"studentId":Jordan,"guardianUserId":Avery}`, without an Idempotency-Key.)
2. **Driver verification: API only today.** The Teacher *EnhancedVerifierPanel* "Record driver verification" button is
   enabled only after a valid **QR validate** (`disabled={… || !validateResult?.valid || …}`), and it sends the delegate
   constant `driverPersonId: 'delegate-pat-synthetic'`. The guardian path has no QR, so no UI offers this step. Run it in the box terminal as the Enhanced Verifier (3305):
   ```bash
   R demo-dv-guardian 33333333-3333-4333-8333-333333333305 POST /v1/visits/bbbb2222-2222-4222-8222-222222222211/driver-verifications \
     '{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2109-demo-guardian"}' demo-dv-$(date +%s) 201
   ```
   **NF-14:** `guardian-avery-synthetic` is a placeholder driverPersonId. The cutover used it **only on the copy** (k-dv in cv).
   Running it live is your call. Without a fresh verification the handoff is 403 DRIVER_VERIFICATION_REQUIRED, because the seeded
   verification eeee5555-…01 (2026-09-25) predates Avery's party row (2026-10-16).
3. **Enhanced reserve and commit.** In the same panel click **2. Reserve release** and then, straight away, **3. Commit consumption**
   (the reservation TTL is short, and partyType shows `guardian`).
4. **Handoff.** **4. Authorize release** (Jordan → `release_authorized` v2), then optionally **5. Confirm physical handoff**.
   (On the copy, cv covered up to authorize, which is k-handoff.)

## B. RCC create-visit for Riley, then the delegate journey
Option v is approved: RG Coordinator, 2:32 PM CT Oct 30 2026, under Chandra's mandate to verify the principal journeys.
1. **Create the visit (API).** The RCC UI's "queue synthetic visit" button always queues **Alice** (`studentIds: [OAKRIDGE.studentAlice]`),
   so Riley's visit goes through the normal RCC route as the RCC operator (3301):
   ```bash
   R demo-visit-riley 33333333-3333-4333-8333-333333333301 POST /v1/visits \
     '{"sessionId":"bbbb2222-2222-4222-8222-222222222201","laneId":"L1","vehicleId":"66666666-6666-4666-8666-666666666601","studentIds":["44444444-4444-4444-8444-444444444405"],"queueImmediately":true}' demo-visit-$(date +%s) 201
   ```
   Note the new visitId (lower-case) and validate Riley's pass **on that visit**. A Riley pass validated on …11 (Jordan-only) is refused with
   200 valid:false **WRONG_SCOPE**, and the panel shows "Not valid for this visit — not verified, nothing recorded". Avery's …11 party row is
   **not** replaced; before P2-111 it was, via Q3 `qr_validate_replace`. Any of the wrong-visit cases above (wrong-day, disassociated, bound
   elsewhere, student not on visit) is an honest red case. Each one stores one `idempotency_record` row. An upper-case visitId gives 422.
2. **Delegation.** Parent :3003 (Avery) → Delegation panel → create a delegation for **Riley** → copy the claim link.
3. **Delegate.** Open the link on delegate-web :3004 → approve access → generate the pass/presentation token.
   **The token lives 60 s**, so generate it just before step 4.
4. **Validate.** Teacher :3002 → *Oak Enhanced Verifier* → `/pickup`, the **new Riley visit** → EnhancedVerifierPanel → paste the token →
   **Validate QR (does not consume)**. The result should be valid:true (Riley is on this visit, so it passes the P2-111 check).
5. **Driver verification.** Click **Record driver verification** (the panel's constant `delegate-pat-synthetic`, NF-14 / decision 12).
6. **The delegate path ends here.** Riley has **no authorized_driver** row (only Alice …401 and Jordan …404 do, and only `db/seed.ts` writes
   that table: PF-2 / decision 5). Reserve and commit would succeed, but the handoff returns **403 AUTHORIZATION_INVALID**. Stop after driver
   verification. On the copy, j passed and x (403) is not part of the run.

## What changes in the live DBs when you do this
The rows written by A+B match the cv allow-list `/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/l-expected-deltas.txt` (measured on the 66775d3 copy). Each run is a one-shot:
Jordan can't be re-released on …11 without a demo refresh (§7b of infra/DEMO_REFRESH_RUNBOOK.md).
