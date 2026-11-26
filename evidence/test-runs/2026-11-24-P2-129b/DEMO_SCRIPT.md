# DEMO_SCRIPT — product c8e0662e (runtime a6827d11) + 0019 — LIVE

**Status (Wed Nov 25, 2026, 7:29 PM CST):** the local synthetic demo is serving **c8e0662e** with migration 0019 applied, from `/workspace/rideguard-wt-devops-p2129b-serve`, on 127.0.0.1 standard ports. Live cutover was authorized by Chandra's own yes at 7:24 PM CT. **Jordan's guardian journey (and the rest of Arrangement A) is reserved for Chandra.** Arrangement A was verified on an **identical post-0019 copy** on Tue Nov 24, 2026, not live (`127.0.0.1:55432` / cloud-api `:4900`; evidence in this directory). Live read-only checks on Nov 25 confirmed Jordan …221 is still `ready_for_pickup` v1 on visit …11.


Serves: RCC http://127.0.0.1:5173, Teacher http://127.0.0.1:3002 (`/pickup`), Parent http://127.0.0.1:3003, delegate-web http://127.0.0.1:3004, cloud-api http://127.0.0.1:4000, edge http://127.0.0.1:4100. Loopback only; use the box desktop browser.

## Do not open or start a second dismissal session

The live / demo session **bbbb2222-2222-4222-8222-222222222201** (Oak, ENHANCED_SECURITY, school date **2026-09-25**) already exists and is active. **Do not** click RCC "Open / start session". **Do not** `POST /v1/sessions`, `/start`, or `/reopen`. A second same-date session is still creatable at the API (policy pending), but a second release for the same student is refused with **`409 ALREADY_CONSUMED`** ("This student already has a release on this school date"). In ENHANCED_SECURITY, a handoff in a second session can stop earlier at `403 AUTHORIZATION_INVALID` if that session has no commit. RCC surfaces `ALREADY_CONSUMED` by name. This is a refusal, not a version conflict: no override.

P2-129b did **not** create a second session on the rehearsal copy (s2 SKIP).

## NF-14 pickup-person binding (change vs P2-109f)

`POST /v1/visits/:visitId/driver-verifications` requires `driverPersonId` to be the **recorded pickup person** on that visit (`422 DRIVER_PERSON_MISMATCH` otherwise). The P2-109 placeholders are rejected on c8e0662e / a6827d11:

- Guardian path on visit …11: send Avery's user id `33333333-3333-4333-8333-333333333306`. Do **not** send `guardian-avery-synthetic`.
- Delegate path after QR validate: send the **delegation id** returned by create-delegation (the recorded grant). Do **not** send `delegate-pat-synthetic`.

Rehearsal on the copy (6:25–6:26 AM CST Nov 24): placeholders 422; bound ids 201.

## Fixtures (all lower-case)

- School Oakridge `22222222-2222-4222-8222-222222222201`
- Session `bbbb2222-2222-4222-8222-222222222201` (schoolDate **2026-09-25**)
- Visit …11 `bbbb2222-2222-4222-8222-222222222211` — Jordan only. Do not validate a delegate on …11.
- Jordan `44444444-4444-4444-8444-444444444404` — dismissal `bbbb2222-2222-4222-8222-222222222221` is `ready_for_pickup` v1 on the **live** inventory (the copy now has `release_authorized` after rehearsal; live was not written).
- Riley `44444444-4444-4444-8444-444444444405` — create a **new** visit in the existing session (step v). Do not use visit …11.
- Avery `33333333-3333-4333-8333-333333333306`, verifier `…305`, staff `…3a6`, RCC `…301`
- Quinn vehicle `66666666-6666-4666-8666-666666666601`

Use unique idempotency keys. Do not concurrently double-submit `POST /v1/invitations` or `POST /v1/visits`.

## API helper

Mints the signed-synthetic bearer in-process and redacts tokens. After live cutover:

```bash
cd /workspace/rideguard-wt-devops-p2129b/evidence/test-runs/2026-11-24-P2-129b/journeys
export W=/workspace/rideguard-wt-devops-p2129b-serve API=http://127.0.0.1:4000
export SCHOOL=22222222-2222-4222-8222-222222222201
export SEC=/workspace/rideguard-backups/2026-11-24-p2-129b/secrets
export PROBES=$PWD/probes
install -d -m 700 "$SEC"; mkdir -p "$PROBES"
R() { node scripts/rgreq.mjs "$@"; }   # R <label> <actorUserId|public> <METHOD> <path> [json|-] [idempotencyKey|-] [expect]
```

On the rehearsal copy the API was `http://127.0.0.1:4900`.

## Arrangement A — guardian path (visit …11 / Jordan)

1. Confirm Jordan …221 is `ready_for_pickup` v1 on visit …11 (live inventory; do not start a session).
2. Parent today as Avery: `GET /v1/parent/today?schoolDate=2026-09-25`.
3. Optional smoke: bus change-request for a future weekday + cancel + same-key replay (expect 201 then 200/200).
4. Staff: `GET /v1/visits/…11/students/Jordan/guardians`; `POST .../guardian-arrival` with Avery — expect 200 `created:false` (already recorded).
5. Teacher / verifier: `POST /v1/visits/…11/driver-verifications` with `"driverPersonId":"33333333-3333-4333-8333-333333333306"`, `approvedMethod` `staff_visual_id_check`, `authorizationRevision` 1. Expect 201.
6. Staff: `POST /v1/visits/…11/students/Jordan/reserve-release` with session …201, then immediately `POST /v1/release-reservations/:id/commit-consumption` (reservation TTL is short). Expect 200, `partyType=guardian`.
7. Staff: `POST /v1/dismissals/…221/handoff` with `expectedVersion` and visit …11. Expect 200 `state=release_authorized`. This is the headline guardian journey.

## Delegate QR + teacher verify (new Riley visit; never …11)

8. RCC (existing session only): `POST /v1/visits` with session …201, lane `L1`, Quinn vehicle, `studentIds:[Riley]`, `queueImmediately:true`. Expect 201. Record the new `visitId`.
9. Avery: `POST /v1/delegations` for Riley, `schoolDate=2026-09-25`, a short window, consent acknowledged. Expect 201, state `active`, revision 1. The claim token is returned **once** — keep it in `$SEC` (mode 700), never paste it into evidence or chat.
10. Public claim: GET claim, POST approve-access, POST presentations (re-mint immediately before validate; TTL ~60s).
11. Verifier: `POST /v1/qr-presentations/validate` with the opaque token and **Riley's visitId**, never …11. Expect 200 `valid:true` `consumed:false`. Visit …11's party must stay Avery.
12. Verifier: `POST /v1/visits/<RileyVisit>/driver-verifications` with `"driverPersonId"` set to the **delegation id** from step 9. Expect 201.

**The delegate journey ends here.** Do not reserve, commit, or hand off for Riley on the live demo: Riley has no `authorized_driver` row (that table is seed-only; there is no API). Enhanced handoff is expected **`403 AUTHORIZATION_INVALID`**. Committing would also consume the grant.

## RCC (read only)

Open the existing session workspace. Confirm Jordan after a live handoff shows `release_authorized`. Do not click Open / start session.

## After a successful live guardian handoff

Jordan already has a release on 2026-09-25. A later reserve/commit or handoff for Jordan on that date returns **`409 ALREADY_CONSUMED`**. Do not try to "undo" it with a second session.
