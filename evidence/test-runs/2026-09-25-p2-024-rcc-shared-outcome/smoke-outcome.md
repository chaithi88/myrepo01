# P2-024 RCC shared outcome smoke

Against: http://127.0.0.1:4000
Time (box local): 2026-09-25T21:17:41.782Z
Result: PASS

- PASS map ready_for_pickup — broad=in-progress label="Pickup in progress" domain="Ready for pickup (staging only — not handoff)"
- PASS map release_authorized — broad=in-progress label="Pickup in progress" domain="Authorized release"
- PASS map handed_over — broad=completed label="Completed" domain="Physical handoff confirmed"
- PASS GET /health — {"ok":true,"service":"cloud-api","persistence":"sqljs"}
- PASS GET Enhanced snapshot — status=200 etag="s:bbbb2222-2222-4222-8222-222222222201:1|v:bbbb2222-2222-4222-8222-222222222211:1|d:bbbb2222-2222-4222-8222-222222222221:1" dismissals=1
- PASS Jordan Enhanced dismissal present — state=ready_for_pickup releaseCommitId=null v1
- PASS seed ready_for_pickup → Parent in-progress — broad=in-progress
- PASS POST handoff → release_authorized — status=200 state=release_authorized commit=d25af957-1df1-4327-b888-bdd8b7adad06
- PASS release_authorized → Pickup in progress — domain=Authorized release
- PASS POST confirm-physical → handed_over — status=200 state=handed_over
- PASS handed_over → Completed — domain=Physical handoff confirmed
- PASS final snapshot Jordan outcome — state=handed_over broad=completed label=Completed domain=Physical handoff confirmed

Non-claims: no Exceptions/Admin; does not close SEC-003; consume path not exercised here (handoff/physical only on seeded ready_for_pickup).
